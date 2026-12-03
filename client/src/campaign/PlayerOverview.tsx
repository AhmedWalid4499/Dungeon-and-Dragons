import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { BookOpen, CalendarClock, Crown, MapPin, ScrollText, Shield, Swords, Users } from 'lucide-react';
import { useCombat, useRecords } from '../lib/queries';
import { formatDate, formatDateTime, relativeDay } from '../lib/format';
import { Badge, Button, HpBar, SectionTitle, Token, cx } from '../components/ui';
import { useCampaignCtx } from './context';

export default function PlayerOverview() {
  const { campaign, me, base, online } = useCampaignCtx();
  const { data: records = [] } = useRecords(campaign.id);
  const { data: combat } = useCombat(campaign.id);
  const mine = campaign.members.find((m) => m.userId === me.id)?.character;
  const sessions = records.filter((r) => r.kind === 'session').sort((a, b) => (Number(b.data.number) || 0) - (Number(a.data.number) || 0));
  const latest = sessions[0];
  const quests = records.filter((r) => r.kind === 'quest' && r.data.status === 'Active');
  const party = campaign.members.filter((m) => m.role === 'player');
  const d = campaign.details;
  const next = d.nextSession ? relativeDay(d.nextSession) : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="heading text-3xl font-bold sm:text-4xl"><span className="gold-text">{campaign.name}</span></h1>
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
          <span className="flex items-center gap-1.5"><Crown className="h-3.5 w-3.5 text-gold" />DM: {campaign.dmName}</span>
          {d.setting && <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{d.setting}</span>}
        </p>
        {d.description && <p className="mt-4 max-w-3xl whitespace-pre-wrap leading-relaxed text-ink/90">{d.description}</p>}
      </div>

      {combat?.active && (
        <Link to={`${base}/combat`} className="flex animate-pulse-gold items-center gap-3 rounded-2xl border border-bad/50 bg-bad/10 px-4 py-3 text-sm transition hover:bg-bad/15">
          <Swords className="h-5 w-5 text-bad" />
          <span className="font-semibold">Combat! Round {combat.round}</span>
          <span className="ml-auto text-bad">Join the fight →</span>
        </Link>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* My character */}
        <div className="card p-5">
          <SectionTitle icon={<Shield className="h-4 w-4" />}>Your hero</SectionTitle>
          {mine ? (
            <Link to={`${base}/me`} className="group block">
              <div className="flex items-center gap-4">
                <Token color={mine.color} icon={mine.icon} portrait={mine.portrait} size={60} />
                <div className="min-w-0">
                  <div className="truncate text-lg font-semibold group-hover:text-gold-soft">{mine.name}</div>
                  <div className="text-sm text-muted">Level {mine.level} {mine.species} {mine.className}</div>
                </div>
              </div>
              <HpBar hp={mine.hp} max={mine.maxHp} temp={mine.tempHp} className="mt-4" />
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <Mini label="AC" value={mine.ac} />
                <Mini label="Passive" value={mine.passivePerception} />
                <Mini label="Spell DC" value={mine.spellSaveDc ?? '—'} />
              </div>
              <Button variant="primary" className="mt-4 w-full justify-center">Open character sheet</Button>
            </Link>
          ) : (
            <p className="text-sm text-muted">Pick a character to join the adventure.</p>
          )}
        </div>

        {/* Story so far */}
        <div className="card relative overflow-hidden p-5 lg:col-span-2">
          <div className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-arcane/10 blur-3xl" />
          <SectionTitle icon={<ScrollText className="h-4 w-4" />} action={<Link to={`${base}/sessions`} className="-my-2 inline-block py-2 text-xs text-gold hover:underline">Full journal →</Link>}>Previously…</SectionTitle>
          {latest ? (
            <div className="relative">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <span className="heading text-xl font-bold">{latest.data.title}</span>
                <span className="text-sm text-muted">Session {latest.data.number}{latest.data.date && ` · ${formatDate(latest.data.date)}`}</span>
              </div>
              {latest.data.location && <p className="mt-2 flex items-center gap-2 text-sm"><MapPin className="h-4 w-4 text-gold" />{latest.data.location}</p>}
              {latest.data.summary && <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-ink/90">{latest.data.summary}</p>}
              {latest.data.cliffhanger && <div className="mt-3 rounded-xl border-l-2 border-gold/60 bg-gold/[0.06] px-3 py-2 text-sm italic text-gold-soft">“{latest.data.cliffhanger}”</div>}
            </div>
          ) : (
            <p className="text-sm text-muted">Your story hasn't begun yet. Your DM's session notes will appear here.</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className={cx('card p-5', next?.soon && 'border-gold/40 bg-gold/[0.05]')}>
          <SectionTitle icon={<CalendarClock className="h-4 w-4" />} action={<Link to={`${base}/schedule`} className="-my-2 inline-block py-2 text-xs text-gold hover:underline">RSVP →</Link>}>Next session</SectionTitle>
          {next ? (
            <>
              <div className={cx('text-2xl font-bold', next.soon && 'text-gold')}>{next.past ? 'To be announced' : next.label}</div>
              {!next.past && <div className="mt-1 text-sm text-muted">{formatDateTime(d.nextSession)}</div>}
            </>
          ) : <p className="text-sm text-muted">Not scheduled yet.</p>}
          {d.usualTime && <div className="mt-2 text-xs text-faint">Usually {d.usualTime}</div>}
        </div>
        <div className="card p-5">
          <SectionTitle icon={<BookOpen className="h-4 w-4" />} action={<Link to={`${base}/quests`} className="-my-2 inline-block py-2 text-xs text-gold hover:underline">All →</Link>}>Active quests</SectionTitle>
          {quests.length ? (
            <ul className="space-y-2">
              {quests.slice(0, 5).map((q) => (
                <li key={q.id} className="flex items-center gap-2 text-sm"><span className="h-1.5 w-1.5 shrink-0 rounded-full bg-info" /><span className="flex-1 truncate">{q.data.title}</span>{q.data.type && <Badge>{q.data.type}</Badge>}</li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">No active quests.</p>}
        </div>
        <div className="card p-5">
          <SectionTitle icon={<Users className="h-4 w-4" />} action={<Link to={`${base}/party`} className="-my-2 inline-block py-2 text-xs text-gold hover:underline">Party →</Link>}>Your party</SectionTitle>
          <div className="space-y-2">
            {party.map((m, i) => (
              <motion.div key={m.userId} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }} className="flex items-center gap-3">
                {m.character ? <Token color={m.character.color} icon={m.character.icon} portrait={m.character.portrait} size={32} /> : <div className="h-8 w-8 rounded-full border border-dashed border-line-strong" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{m.character?.name ?? m.displayName}</div>
                  <div className="truncate text-xs text-muted">{m.character ? `${m.character.className} ${m.character.level} · ${m.displayName}` : 'Choosing a hero…'}</div>
                </div>
                <span className={cx('h-2 w-2 rounded-full', online.includes(m.userId) ? 'bg-ok' : 'bg-faint')} />
              </motion.div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl bg-surface-2 py-2">
      <div className="text-lg font-bold">{value}</div>
      <div className="text-[10px] uppercase tracking-wider text-muted">{label}</div>
    </div>
  );
}
