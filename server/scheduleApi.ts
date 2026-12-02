import { Router } from 'express';
import { all, newId, one, parseJson, run, tx } from './db';
import { emitTo, rooms } from './realtime';
import { addFeed, fail, h, requireDm, requireMember, siteUrl, str } from './http';
import { brandedEmail, esc, mailConfigured, sendMail } from './mail';
import { pushTo } from './push';
import type { RsvpAnswer, ScheduleOption } from '../shared/types';

/**
 * Session scheduling: the DM proposes dates, everyone answers yes / maybe / no,
 * the DM confirms one. Confirmed sessions get a calendar invite by email and a
 * reminder the day before.
 */
export const schedule = Router();

const HOUR = 3_600_000;
const MAX_OPEN = 20;

async function loadOptions(campaignId: string): Promise<ScheduleOption[]> {
  const cutoff = Date.now() - 6 * HOUR;
  const all_ = await all(
    `SELECT * FROM schedule_options WHERE campaign_id = ? AND (starts_at > ? OR status = 'confirmed') ORDER BY starts_at`,
    campaignId, cutoff,
  );
  // Upcoming dates plus the last few sessions that happened.
  const rows = [...all_.filter((r) => r.starts_at <= cutoff).slice(-3), ...all_.filter((r) => r.starts_at > cutoff)];
  const ids = rows.map((r) => r.id);
  const votes = ids.length ? await all('SELECT option_id, user_id, answer FROM rsvps WHERE option_id = ANY(?)', ids) : [];
  return rows
    .map((r) => ({
      id: r.id,
      startsAt: Number(r.starts_at),
      durationMin: r.duration_min,
      note: r.note,
      status: r.status,
      rsvps: votes.filter((v) => v.option_id === r.id).map((v) => ({ userId: v.user_id, answer: v.answer as RsvpAnswer })),
    }));
}

function changed(campaignId: string, what: string) {
  emitTo(rooms.all(campaignId), 'schedule:changed', { campaignId, what });
}

// ---------- formatting helpers ----------

export function fmtWhen(ms: number, tz?: string | null) {
  const zone = tz || 'UTC';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: zone, timeZoneName: 'short',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toUTCString();
  }
}

const icsDate = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Fold long lines at 75 octets as RFC 5545 asks. */
function fold(line: string) {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest) > 74) {
    let cut = 74;
    while (Buffer.byteLength(rest.slice(0, cut)) > 74) cut--;
    out.push(rest.slice(0, cut));
    rest = ' ' + rest.slice(cut);
  }
  out.push(rest);
  return out.join('\r\n');
}

export function buildIcs(o: { id: string; startsAt: number; durationMin: number; note: string; status: string }, campaignName: string, url: string) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Desperate Housewives DnD//Session//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${o.status === 'cancelled' ? 'CANCEL' : 'PUBLISH'}`,
    'BEGIN:VEVENT',
    `UID:${o.id}@desperate-housewives-dnd`,
    `DTSTAMP:${icsDate(Date.now())}`,
    `DTSTART:${icsDate(o.startsAt)}`,
    `DTEND:${icsDate(o.startsAt + o.durationMin * 60_000)}`,
    `SUMMARY:${icsText(`${campaignName} — D&D session`)}`,
    `DESCRIPTION:${icsText([o.note, `Campaign page: ${url}`].filter(Boolean).join('\n\n'))}`,
    `URL:${url}`,
    `STATUS:${o.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:D&D session soon',
    'TRIGGER:-PT1H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

interface Recipient { id: string; display_name: string; email: string | null; tz: string | null; role: string }

async function recipients(campaignId: string, optionId?: string, skipNo = true): Promise<Recipient[]> {
  const rows = await all<Recipient & { answer: string | null }>(
    `SELECT u.id, u.display_name, u.email, u.tz, m.role, r.answer
       FROM members m JOIN users u ON u.id = m.user_id
       LEFT JOIN rsvps r ON r.user_id = u.id AND r.option_id = ?
      WHERE m.campaign_id = ?`,
    optionId ?? '', campaignId,
  );
  return rows.filter((r) => !(skipNo && r.answer === 'no'));
}

/** Send in the background; a slow mail server must not hold up the request. */
function sendAll(mails: ReturnType<typeof brandedEmail>[]) {
  if (!mailConfigured() || !mails.length) return;
  void Promise.allSettled(mails.map((m) => sendMail(m)));
}

// ---------- routes ----------

schedule.get(
  '/campaigns/:id/schedule',
  h(async (req) => {
    const m = await requireMember(req);
    siteUrl(req);
    return loadOptions(m.campaign_id);
  }),
);

// DM proposes one or more dates.
schedule.post(
  '/campaigns/:id/schedule',
  h(async (req) => {
    const m = await requireDm(req);
    const base = siteUrl(req);
    const times: number[] = (Array.isArray(req.body?.startsAt) ? req.body.startsAt : [req.body?.startsAt])
      .map((v: unknown) => Number(v))
      .filter((v: number) => Number.isFinite(v) && v > Date.now() - HOUR && v < Date.now() + 2 * 365 * 24 * HOUR);
    if (!times.length) fail(400, 'Pick a date and time in the future.');
    const duration = Math.max(30, Math.min(24 * 60, Math.round(Number(req.body?.durationMin) || 240)));
    const note = str(req.body?.note, 500);
    const confirm = !!req.body?.confirm;
    const open = await one(`SELECT COUNT(*)::int AS n FROM schedule_options WHERE campaign_id = ? AND starts_at > ?`, m.campaign_id, Date.now());
    if (open.n + times.length > MAX_OPEN) fail(400, `Up to ${MAX_OPEN} upcoming dates at a time. Remove some old ones first.`);
    const ids: string[] = [];
    for (const t of [...new Set(times)].slice(0, 10)) {
      const id = newId();
      ids.push(id);
      await run(
        'INSERT INTO schedule_options (id, campaign_id, starts_at, duration_min, note, status, reminder_sent) VALUES (?, ?, ?, ?, ?, ?, ?)',
        id, m.campaign_id, t, duration, note, confirm ? 'confirmed' : 'proposed', confirm && t - Date.now() < 24 * HOUR,
      );
      // The DM is presumably coming.
      await run(`INSERT INTO rsvps (option_id, user_id, answer) VALUES (?, ?, 'yes')`, id, m.user_id);
    }
    const camp = await one('SELECT name FROM campaigns WHERE id = ?', m.campaign_id);
    const dm = await one('SELECT display_name FROM users WHERE id = ?', m.user_id);
    const url = `${base}/c/${m.campaign_id}/schedule`;
    const people = (await recipients(m.campaign_id)).filter((r) => r.id !== m.user_id);
    if (confirm) {
      for (const id of ids) await announceConfirmed(m.campaign_id, id, m.user_id, base);
    } else {
      await addFeed(m.campaign_id, m.user_id, 'system', { text: `📅 ${dm.display_name} proposed ${ids.length === 1 ? 'a date' : `${ids.length} dates`} for the next session. Vote on the Schedule page!` });
      sendAll(people.filter((p) => p.email).map((p) => brandedEmail(p.email!, `When can you play ${camp.name}?`, {
        greeting: `Hi ${p.display_name},`,
        paragraphs: [
          `${esc(dm.display_name)} proposed ${ids.length === 1 ? 'a date' : 'some dates'} for the next <b>${esc(camp.name)}</b> session:`,
          times.slice(0, 10).map((t) => `• ${esc(fmtWhen(t, p.tz))}`).join('<br>'),
          note ? `<i>${esc(note)}</i>` : '',
          'Let the table know which ones work for you.',
        ].filter(Boolean),
        button: { label: 'Answer yes / maybe / no', url },
      })));
      await pushTo(people.map((p) => p.id), { title: camp.name, body: `${dm.display_name} proposed new session dates. Can you make it?`, url: `/c/${m.campaign_id}/schedule`, tag: `schedule-${m.campaign_id}` });
    }
    changed(m.campaign_id, confirm ? 'confirmed' : 'proposed');
    return loadOptions(m.campaign_id);
  }),
);

async function announceConfirmed(campaignId: string, optionId: string, dmId: string, base: string) {
  const o = await one('SELECT * FROM schedule_options WHERE id = ?', optionId);
  const camp = await one('SELECT name FROM campaigns WHERE id = ?', campaignId);
  const url = `${base}/c/${campaignId}/schedule`;
  const ics = buildIcs({ id: o.id, startsAt: Number(o.starts_at), durationMin: o.duration_min, note: o.note, status: 'confirmed' }, camp.name, `${base}/c/${campaignId}`);
  await addFeed(campaignId, dmId, 'system', { text: `📅 Next session is confirmed! See the Schedule page and add it to your calendar.` });
  const people = await recipients(campaignId, optionId);
  sendAll(people.filter((p) => p.email && p.id !== dmId).map((p) => brandedEmail(p.email!, `Next ${camp.name} session: ${fmtWhen(Number(o.starts_at), p.tz)}`, {
    greeting: `Hi ${p.display_name},`,
    paragraphs: [
      `The next <b>${esc(camp.name)}</b> session is confirmed for <b>${esc(fmtWhen(Number(o.starts_at), p.tz))}</b>.`,
      o.note ? `<i>${esc(o.note)}</i>` : '',
      'The calendar invite is attached. Open it to add the session to your calendar.',
    ].filter(Boolean),
    button: { label: 'Open the schedule', url },
    attachments: [{ filename: 'session.ics', content: ics, contentType: 'text/calendar; charset=utf-8; method=PUBLISH' }],
  })));
  await pushTo(people.filter((p) => p.id !== dmId).map((p) => p.id), { title: camp.name, body: 'The next session is confirmed. Tap to add it to your calendar.', url: `/c/${campaignId}/schedule`, tag: `schedule-${campaignId}` });
}

schedule.patch(
  '/campaigns/:id/schedule/:oid',
  h(async (req) => {
    const m = await requireDm(req);
    const base = siteUrl(req);
    const o = await one('SELECT * FROM schedule_options WHERE id = ? AND campaign_id = ?', String(req.params.oid), m.campaign_id);
    if (!o) fail(404, 'That date no longer exists.');
    const status = (['proposed', 'confirmed', 'cancelled'] as const).find((s) => s === req.body?.status) ?? o.status;
    const note = req.body?.note !== undefined ? str(req.body.note, 500) : o.note;
    await tx(async () => {
      await run('UPDATE schedule_options SET status = ?, note = ?, reminder_sent = reminder_sent OR ? WHERE id = ?',
        status, note, status === 'confirmed' && Number(o.starts_at) - Date.now() < 24 * HOUR, o.id);
      if (status === 'confirmed' && o.status !== 'confirmed' && req.body?.closePoll !== false) {
        // Confirming one date closes the poll: the other proposals go away.
        await run(`DELETE FROM schedule_options WHERE campaign_id = ? AND status = 'proposed' AND id <> ?`, m.campaign_id, o.id);
      }
      // Keep the campaign's "next session" in sync (the browser sends its local time string).
      if (typeof req.body?.nextSession === 'string') {
        const c = await one('SELECT details FROM campaigns WHERE id = ? FOR UPDATE', m.campaign_id);
        const details = { ...parseJson<Record<string, unknown>>(c.details, {}), nextSession: str(req.body.nextSession, 30) || undefined };
        await run('UPDATE campaigns SET details = ? WHERE id = ?', JSON.stringify(details), m.campaign_id);
      }
    });
    if (typeof req.body?.nextSession === 'string') emitTo(rooms.all(m.campaign_id), 'campaign:changed', { campaignId: m.campaign_id });
    if (status === 'confirmed' && o.status !== 'confirmed') await announceConfirmed(m.campaign_id, o.id, m.user_id, base);
    if (status === 'cancelled' && o.status === 'confirmed') {
      const camp = await one('SELECT name FROM campaigns WHERE id = ?', m.campaign_id);
      await addFeed(m.campaign_id, m.user_id, 'system', { text: `🚫 The session on ${fmtWhen(Number(o.starts_at))} was cancelled.` });
      const people = (await recipients(m.campaign_id, o.id)).filter((p) => p.id !== m.user_id);
      const ics = buildIcs({ id: o.id, startsAt: Number(o.starts_at), durationMin: o.duration_min, note, status: 'cancelled' }, camp.name, `${base}/c/${m.campaign_id}`);
      sendAll(people.filter((p) => p.email).map((p) => brandedEmail(p.email!, `Cancelled: ${camp.name} on ${fmtWhen(Number(o.starts_at), p.tz)}`, {
        greeting: `Hi ${p.display_name},`,
        paragraphs: [`The <b>${esc(camp.name)}</b> session on <b>${esc(fmtWhen(Number(o.starts_at), p.tz))}</b> has been cancelled.`, note ? `<i>${esc(note)}</i>` : ''].filter(Boolean),
        button: { label: 'See the schedule', url: `${base}/c/${m.campaign_id}/schedule` },
        attachments: [{ filename: 'cancelled.ics', content: ics, contentType: 'text/calendar; charset=utf-8; method=CANCEL' }],
      })));
      await pushTo(people.map((p) => p.id), { title: camp.name, body: 'A session was cancelled.', url: `/c/${m.campaign_id}/schedule`, tag: `schedule-${m.campaign_id}` });
    }
    changed(m.campaign_id, status);
    return loadOptions(m.campaign_id);
  }),
);

schedule.delete(
  '/campaigns/:id/schedule/:oid',
  h(async (req) => {
    const m = await requireDm(req);
    await run('DELETE FROM schedule_options WHERE id = ? AND campaign_id = ?', String(req.params.oid), m.campaign_id);
    changed(m.campaign_id, 'deleted');
    return loadOptions(m.campaign_id);
  }),
);

schedule.put(
  '/campaigns/:id/schedule/:oid/rsvp',
  h(async (req) => {
    const m = await requireMember(req);
    const answer = (['yes', 'no', 'maybe'] as const).find((a) => a === req.body?.answer);
    const o = await one('SELECT id, status FROM schedule_options WHERE id = ? AND campaign_id = ?', String(req.params.oid), m.campaign_id);
    if (!o) fail(404, 'That date no longer exists.');
    if (o.status === 'cancelled') fail(400, 'That session was cancelled.');
    if (answer) {
      await run(
        `INSERT INTO rsvps (option_id, user_id, answer) VALUES (?, ?, ?)
         ON CONFLICT (option_id, user_id) DO UPDATE SET answer = EXCLUDED.answer, updated_at = EXCLUDED.updated_at`,
        o.id, m.user_id, answer,
      );
    } else await run('DELETE FROM rsvps WHERE option_id = ? AND user_id = ?', o.id, m.user_id);
    changed(m.campaign_id, 'rsvp');
    return loadOptions(m.campaign_id);
  }),
);

// Calendar file for a session (opens in Google Calendar, Outlook, Apple Calendar…).
schedule.get(
  '/campaigns/:id/schedule/:oid/ics',
  h(async (req, res) => {
    const m = await requireMember(req);
    const o = await one('SELECT * FROM schedule_options WHERE id = ? AND campaign_id = ?', String(req.params.oid), m.campaign_id);
    if (!o) fail(404, 'That date no longer exists.');
    const camp = await one('SELECT name FROM campaigns WHERE id = ?', m.campaign_id);
    const ics = buildIcs({ id: o.id, startsAt: Number(o.starts_at), durationMin: o.duration_min, note: o.note, status: o.status }, camp.name, `${siteUrl(req)}/c/${m.campaign_id}`);
    const file = `${camp.name.replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'session'}.ics`;
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file}"`);
    res.send(ics);
  }),
);

// ---------- day-before reminders ----------

export async function sendDueReminders() {
  const t = Date.now();
  const due = await all(
    `SELECT o.*, c.name AS campaign_name, c.dm_id FROM schedule_options o JOIN campaigns c ON c.id = o.campaign_id
      WHERE o.status = 'confirmed' AND o.reminder_sent = false AND o.starts_at > ? AND o.starts_at <= ?`,
    t, t + 24 * HOUR,
  );
  let sent = 0;
  for (const o of due) {
    // Claim the reminder atomically so two servers never both send it.
    const claimed = await run('UPDATE schedule_options SET reminder_sent = true WHERE id = ? AND reminder_sent = false', o.id);
    if (!claimed) continue;
    const base = siteUrl();
    const people = await recipients(o.campaign_id, o.id);
    await addFeed(o.campaign_id, o.dm_id, 'system', { text: `⏰ Reminder: the next session starts ${fmtWhen(Number(o.starts_at))}. See you there!` });
    sendAll(people.filter((p) => p.email).map((p) => brandedEmail(p.email!, `Reminder: ${o.campaign_name} ${relDay(Number(o.starts_at), p.tz)}`, {
      greeting: `Hi ${p.display_name},`,
      paragraphs: [
        `Just a reminder: the next <b>${esc(o.campaign_name)}</b> session is <b>${esc(fmtWhen(Number(o.starts_at), p.tz))}</b>.`,
        o.note ? `<i>${esc(o.note)}</i>` : '',
        'Bring your dice, snacks and your best bad decisions. 🎲',
      ].filter(Boolean),
      button: { label: 'Open the campaign', url: `${base}/c/${o.campaign_id}` },
    })));
    await pushTo(people.map((p) => p.id), { title: `${o.campaign_name} ${relDay(Number(o.starts_at), null)}`, body: `Session reminder: ${fmtWhen(Number(o.starts_at), null)}`, url: `/c/${o.campaign_id}/schedule`, tag: `schedule-${o.campaign_id}` });
    sent++;
  }
  return sent;
}

function relDay(ms: number, tz: string | null) {
  const day = (d: number) => new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC' }).format(new Date(d));
  if (day(ms) === day(Date.now())) return 'is today';
  return 'is tomorrow';
}

let timer: NodeJS.Timeout | null = null;
export function startReminders() {
  if (timer) return;
  const tick = () => sendDueReminders().catch((e) => console.error('Reminder sweep failed:', e?.message || e));
  setTimeout(tick, 20_000).unref();
  timer = setInterval(tick, 10 * 60_000);
  timer.unref();
}
