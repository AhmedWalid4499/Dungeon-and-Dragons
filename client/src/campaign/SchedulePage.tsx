import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { CalendarCheck, CalendarDays, CalendarPlus, Check, Clock, Crown, HelpCircle, Plus, Send, Trash2, X } from 'lucide-react';
import type { RsvpAnswer, ScheduleOption } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys, useSchedule } from '../lib/queries';
import { Avatar, Badge, Button, Empty, Input, PageHeader, Select, confirmDialog, cx } from '../components/ui';
import { useCampaignCtx } from './context';

const scheduleKey = keys.schedule;

/** "2026-12-05T19:00" in the browser's time zone (the format the campaign's next-session field uses). */
export const toLocalInput = (ms: number) => {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};

const fmtDay = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
function fromNow(ms: number) {
  const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  if (ms < Date.now()) return ms > Date.now() - 6 * 3_600_000 ? 'happening now' : 'past';
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days < 7) return `in ${days} days`;
  return `in ${Math.round(days / 7)} week${days >= 11 ? 's' : ''}`;
}

const ANSWERS: { v: RsvpAnswer; label: string; icon: typeof Check; cls: string }[] = [
  { v: 'yes', label: 'Going', icon: Check, cls: 'border-ok/50 bg-ok/15 text-ok' },
  { v: 'maybe', label: 'Maybe', icon: HelpCircle, cls: 'border-warn/50 bg-warn/15 text-warn' },
  { v: 'no', label: "Can't", icon: X, cls: 'border-bad/50 bg-bad/15 text-bad' },
];

export default function SchedulePage() {
  const { campaign, isDm } = useCampaignCtx();
  const { data, isLoading } = useSchedule(campaign.id);
  const list = data ?? [];
  const upcoming = list.filter((o) => o.status === 'confirmed' && o.startsAt > Date.now() - 6 * 3_600_000);
  const poll = list.filter((o) => o.status === 'proposed' && o.startsAt > Date.now());
  const past = list.filter((o) => o.status !== 'proposed' && o.startsAt <= Date.now() - 6 * 3_600_000).reverse();
  const cancelled = list.filter((o) => o.status === 'cancelled' && o.startsAt > Date.now());

  return (
    <div className="space-y-6">
      <PageHeader icon={<CalendarDays className="h-7 w-7" />} title="Schedule"
        subtitle={isDm ? 'Propose a few dates, let everyone vote, then confirm one. Players get a calendar invite and a reminder email the day before.' : 'Tell your DM which dates work. Confirmed sessions can go straight into your calendar.'} />

      {isDm && <ProposeForm upcoming={upcoming} />}

      {isLoading ? null : list.length === 0 && !isDm ? (
        <Empty icon={<CalendarDays className="h-6 w-6" />} title="Nothing scheduled yet" body="When your DM proposes dates, you can vote on them here." />
      ) : null}

      {upcoming.length > 0 && (
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted"><CalendarCheck className="h-4 w-4 text-gold" />Up next</h2>
          <div className="space-y-3">{upcoming.map((o, i) => <ConfirmedCard key={o.id} o={o} featured={i === 0} upcoming={upcoming} />)}</div>
        </section>
      )}

      {poll.length > 0 && <PollSection poll={poll} upcoming={upcoming} />}

      {cancelled.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted">Cancelled</h2>
          <div className="space-y-1.5">{cancelled.map((o) => <PastRow key={o.id} o={o} />)}</div>
        </section>
      )}

      {past.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted">Recent sessions</h2>
          <div className="space-y-1.5">{past.map((o) => <PastRow key={o.id} o={o} />)}</div>
        </section>
      )}
    </div>
  );
}

function useScheduleMutation() {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (f: () => Promise<ScheduleOption[]>) => f(),
    onSuccess: (list) => qc.setQueryData(scheduleKey(campaign.id), list),
    onError: (e) => toast.error(errMsg(e)),
  });
}

function ProposeForm({ upcoming }: { upcoming: ScheduleOption[] }) {
  const { campaign } = useCampaignCtx();
  const mut = useScheduleMutation();
  const qc = useQueryClient();
  const defaultTime = () => {
    const d = new Date();
    d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7));
    const [h, m] = (campaign.details.usualTime?.match(/(\d{1,2}):(\d{2})/)?.slice(1) ?? ['19', '00']).map(Number);
    d.setHours(h, m, 0, 0);
    return toLocalInput(d.getTime());
  };
  const [dates, setDates] = useState<string[]>(() => [defaultTime()]);
  const [duration, setDuration] = useState('240');
  const [note, setNote] = useState('');

  function submit(confirm: boolean) {
    const times = dates.map((d) => new Date(d).getTime()).filter((t) => Number.isFinite(t));
    if (!times.length) return toast.error('Pick at least one date.');
    if (times.some((t) => t < Date.now())) return toast.error('All dates need to be in the future.');
    mut.mutate(async () => {
      const list = await api.post<ScheduleOption[]>(`/campaigns/${campaign.id}/schedule`, { startsAt: times, durationMin: Number(duration), note, confirm });
      if (confirm) {
        const first = Math.min(...[...upcoming.map((o) => o.startsAt), ...times]);
        await api.patch(`/campaigns/${campaign.id}`, { details: { nextSession: toLocalInput(first) } }).catch(() => {});
        qc.invalidateQueries({ queryKey: ['campaign', campaign.id] });
      }
      toast.success(confirm ? 'Session confirmed. Invites are on their way.' : `Asked the table about ${times.length} date${times.length === 1 ? '' : 's'}.`);
      setNote('');
      setDates([defaultTime()]);
      return list;
    });
  }

  return (
    <div className="card p-4 sm:p-5">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted"><CalendarPlus className="h-4 w-4 text-gold" />Propose dates</h3>
      <div className="space-y-2">
        <AnimatePresence initial={false}>
          {dates.map((d, i) => (
            <motion.div key={i} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="flex items-center gap-2">
              <Input type="datetime-local" value={d} onChange={(e) => setDates(dates.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Date option ${i + 1}`} className="max-w-xs" />
              {dates.length > 1 && <Button size="icon-sm" variant="ghost" onClick={() => setDates(dates.filter((_, j) => j !== i))} aria-label="Remove this date"><X className="h-4 w-4" /></Button>}
              {d && <span className="hidden text-xs text-muted sm:inline">{fmtDay(new Date(d).getTime())}</span>}
            </motion.div>
          ))}
        </AnimatePresence>
        {dates.length < 6 && (
          <button className="-my-1 flex cursor-pointer items-center gap-1 py-2 text-sm text-gold hover:underline" onClick={() => {
            const last = new Date(dates[dates.length - 1] || defaultTime());
            last.setDate(last.getDate() + 1);
            setDates([...dates, toLocalInput(last.getTime())]);
          }}><Plus className="h-4 w-4" />Add another option</button>
        )}
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[160px_1fr]">
        <Select value={duration} onChange={(e) => setDuration(e.target.value)} aria-label="Session length">
          {[2, 3, 4, 5, 6, 8].map((h) => <option key={h} value={h * 60}>{h} hours</option>)}
        </Select>
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional): where, what to bring, pizza order…" aria-label="Note" />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" loading={mut.isPending} onClick={() => submit(false)}><Send className="h-4 w-4" />Ask the table</Button>
        <Button loading={mut.isPending} onClick={() => submit(true)}><CalendarCheck className="h-4 w-4" />Confirm{dates.length > 1 ? ' all' : ''} directly</Button>
      </div>
    </div>
  );
}

function RsvpButtons({ o, compact }: { o: ScheduleOption; compact?: boolean }) {
  const { campaign, me } = useCampaignCtx();
  const mut = useScheduleMutation();
  const qc = useQueryClient();
  const mine = o.rsvps.find((r) => r.userId === me.id)?.answer;
  function answer(v: RsvpAnswer) {
    const next = mine === v ? null : v;
    // Optimistic update.
    qc.setQueryData<ScheduleOption[]>(scheduleKey(campaign.id), (old) => old?.map((x) => (x.id !== o.id ? x : { ...x, rsvps: [...x.rsvps.filter((r) => r.userId !== me.id), ...(next ? [{ userId: me.id, answer: next }] : [])] })));
    mut.mutate(() => api.put<ScheduleOption[]>(`/campaigns/${campaign.id}/schedule/${o.id}/rsvp`, { answer: next }));
  }
  return (
    <div className="flex gap-1.5" role="group" aria-label="Your answer">
      {ANSWERS.map((a) => (
        <button key={a.v} onClick={() => answer(a.v)} aria-pressed={mine === a.v}
          className={cx('flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs touch:py-1.5 font-semibold transition', mine === a.v ? a.cls : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink')}>
          <a.icon className="h-3.5 w-3.5" />{compact ? null : a.label}{compact && <span className="sr-only">{a.label}</span>}
        </button>
      ))}
    </div>
  );
}

function Attendees({ o }: { o: ScheduleOption }) {
  const { campaign } = useCampaignCtx();
  const groups = ANSWERS.map((a) => ({ ...a, people: o.rsvps.filter((r) => r.answer === a.v).map((r) => campaign.members.find((m) => m.userId === r.userId)).filter(Boolean) }));
  const waiting = campaign.members.filter((m) => !o.rsvps.some((r) => r.userId === m.userId));
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
      {groups.map((g) => g.people.length > 0 && (
        <div key={g.v} className="flex items-center gap-1.5">
          <span className={cx('font-semibold', g.cls.split(' ').find((c) => c.startsWith('text-')))}>{g.label} {g.people.length}</span>
          <div className="flex -space-x-1.5">{g.people.map((m) => <span key={m!.userId} title={m!.displayName}><Avatar name={m!.displayName} size={22} /></span>)}</div>
        </div>
      ))}
      {waiting.length > 0 && <span className="text-faint" title={waiting.map((m) => m.displayName).join(', ')}>Waiting on {waiting.map((m) => m.displayName).join(', ')}</span>}
    </div>
  );
}

function calendarLinks(o: ScheduleOption, campaignName: string, campaignId: string) {
  const fmt = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const title = `${campaignName} — D&D session`;
  const details = [o.note, `${window.location.origin}/c/${campaignId}`].filter(Boolean).join('\n\n');
  const google = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${fmt(o.startsAt)}/${fmt(o.startsAt + o.durationMin * 60_000)}&details=${encodeURIComponent(details)}`;
  const ics = `/api/campaigns/${campaignId}/schedule/${o.id}/ics`;
  return { google, ics };
}

function ConfirmedCard({ o, featured, upcoming }: { o: ScheduleOption; featured: boolean; upcoming: ScheduleOption[] }) {
  const { campaign, isDm } = useCampaignCtx();
  const mut = useScheduleMutation();
  const links = calendarLinks(o, campaign.name, campaign.id);
  async function cancel() {
    const ok = await confirmDialog({ title: 'Cancel this session?', body: 'Everyone who was coming gets an email and a cancellation for their calendar.', confirmLabel: 'Cancel session', danger: true });
    if (!ok) return;
    const rest = upcoming.filter((x) => x.id !== o.id).map((x) => x.startsAt);
    mut.mutate(() => api.patch<ScheduleOption[]>(`/campaigns/${campaign.id}/schedule/${o.id}`, { status: 'cancelled', nextSession: rest.length ? toLocalInput(Math.min(...rest)) : '' }));
  }
  return (
    <motion.div layout className={cx('card overflow-hidden p-4 sm:p-5', featured && 'border-gold/40 bg-gradient-to-br from-gold/[0.08] to-transparent')}>
      <div className="flex flex-wrap items-start gap-4">
        <div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl border border-gold/30 bg-gold/10 text-center">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-gold">{new Date(o.startsAt).toLocaleDateString(undefined, { month: 'short' })}</div>
            <div className="text-2xl font-bold leading-none text-gold-soft">{new Date(o.startsAt).getDate()}</div>
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="heading text-lg font-bold">{fmtDay(o.startsAt)}</span>
            <Badge tone="gold">{fromNow(o.startsAt)}</Badge>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-sm text-muted"><Clock className="h-3.5 w-3.5" />{fmtTime(o.startsAt)} – {fmtTime(o.startsAt + o.durationMin * 60_000)}</div>
          {o.note && <p className="mt-2 text-sm text-ink/90">{o.note}</p>}
        </div>
        <RsvpButtons o={o} />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <Attendees o={o} />
        <div className="flex flex-wrap gap-2">
          <a href={links.google} target="_blank" rel="noreferrer"><Button size="sm" variant="subtle"><CalendarPlus className="h-4 w-4" />Google Calendar</Button></a>
          <a href={links.ics} download><Button size="sm" variant="ghost" className="border border-line">Apple / Outlook (.ics)</Button></a>
          {isDm && <Button size="sm" variant="ghost" className="hover:text-bad" onClick={cancel}>Cancel session</Button>}
        </div>
      </div>
    </motion.div>
  );
}

function PollSection({ poll, upcoming }: { poll: ScheduleOption[]; upcoming: ScheduleOption[] }) {
  const { campaign, isDm } = useCampaignCtx();
  const mut = useScheduleMutation();
  const score = (o: ScheduleOption) => o.rsvps.reduce((s, r) => s + (r.answer === 'yes' ? 2 : r.answer === 'maybe' ? 1 : -3), 0);
  const best = useMemo(() => {
    const voted = poll.filter((o) => o.rsvps.length > 1);
    return voted.length ? voted.reduce((a, b) => (score(b) > score(a) ? b : a)).id : null;
  }, [poll]);

  async function confirm(o: ScheduleOption) {
    const others = poll.length - 1;
    const ok = await confirmDialog({ title: `Confirm ${fmtDay(o.startsAt)}?`, body: `Everyone gets a calendar invite by email${others ? `, and the other ${others} proposed date${others === 1 ? ' is' : 's are'} removed` : ''}.`, confirmLabel: 'Confirm date' });
    if (!ok) return;
    const first = Math.min(o.startsAt, ...upcoming.map((x) => x.startsAt));
    mut.mutate(async () => {
      const list = await api.patch<ScheduleOption[]>(`/campaigns/${campaign.id}/schedule/${o.id}`, { status: 'confirmed', nextSession: toLocalInput(first) });
      toast.success('Session confirmed. Invites are on their way.');
      return list;
    });
  }

  return (
    <section>
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted"><HelpCircle className="h-4 w-4 text-gold" />Which dates work?</h2>
      <div className="space-y-2">
        {poll.map((o) => (
          <motion.div layout key={o.id} className={cx('card p-3 sm:p-4', best === o.id && 'border-ok/40')}>
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{fmtDay(o.startsAt)}</span>
                  <span className="text-sm text-muted">{fmtTime(o.startsAt)}</span>
                  <span className="text-xs text-faint">{fromNow(o.startsAt)}</span>
                  {best === o.id && <Badge tone="ok"><Crown className="h-3 w-3" />Most popular</Badge>}
                </div>
                {o.note && <p className="mt-0.5 text-xs text-muted">{o.note}</p>}
              </div>
              <RsvpButtons o={o} />
              {isDm && (
                <div className="flex gap-1">
                  <Button size="sm" variant="primary" onClick={() => confirm(o)}><CalendarCheck className="h-4 w-4" />Confirm</Button>
                  <Button size="icon-sm" variant="ghost" className="hover:text-bad" aria-label="Remove this date"
                    onClick={() => mut.mutate(() => api.del<ScheduleOption[]>(`/campaigns/${campaign.id}/schedule/${o.id}`))}><Trash2 className="h-4 w-4" /></Button>
                </div>
              )}
            </div>
            <div className="mt-2"><Attendees o={o} /></div>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

function PastRow({ o }: { o: ScheduleOption }) {
  const { campaign, isDm } = useCampaignCtx();
  const mut = useScheduleMutation();
  const going = o.rsvps.filter((r) => r.answer === 'yes').length;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface/60 px-3 py-2 text-sm">
      <span className={cx('flex-1', o.status === 'cancelled' && 'text-faint line-through')}>{fmtDay(o.startsAt)} · {fmtTime(o.startsAt)}</span>
      {o.status === 'cancelled' ? <Badge tone="bad">Cancelled</Badge> : <span className="text-xs text-muted">{going} going</span>}
      {isDm && <Button size="icon-sm" variant="ghost" className="hover:text-bad" aria-label="Delete" onClick={() => mut.mutate(() => api.del<ScheduleOption[]>(`/campaigns/${campaign.id}/schedule/${o.id}`))}><Trash2 className="h-4 w-4" /></Button>}
    </div>
  );
}
