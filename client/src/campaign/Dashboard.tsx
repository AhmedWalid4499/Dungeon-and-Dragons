import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import {
  BookOpen, CalendarClock, ClipboardList, Coins, Copy, Crown, Lock, MapPin, ScrollText, Shield, Spline, Star, Swords, TrendingUp, UserRound, Users,
} from 'lucide-react';
import { useCombat, useRecords } from '../lib/queries';
import { formatDate, formatDateTime, relativeDay } from '../lib/format';
import { Badge, Button, HpBar, ProgressBar, SectionTitle, Token, cx, toneBg, toneFor, toneText, type Tone } from '../components/ui';
import { ATTITUDES, QUEST_STATUS } from './recordConfigs';
import { useCampaignCtx } from './context';
import type { CampaignRecord } from '@shared/types';

export function useCampaignStats() {
  const { campaign } = useCampaignCtx();
  const { data: records = [] } = useRecords(campaign.id);
  return useMemo(() => {
    const of = (k: string) => records.filter((r) => r.kind === k);
    const sessions = of('session').sort((a, b) => (Number(b.data.number) || 0) - (Number(a.data.number) || 0));
    const quests = of('quest');
    const npcs = of('npc');
    const locations = of('location');
    const loot = of('loot');
    const threads = of('thread');
    const players = campaign.members.filter((m) => m.role === 'player');
    const activeHeroes = players.filter((m) => m.character && (m.dmNotes?.status ?? 'Active') === 'Active');
    const held = loot.filter((r) => (r.data.status ?? 'Held') === 'Held');
    const gold = held.filter((r) => r.data.type === 'Gold').reduce((s, r) => s + (Number(r.data.value) || 0), 0);
    const itemValue = held.filter((r) => r.data.type !== 'Gold').reduce((s, r) => s + (Number(r.data.value) || 0), 0);
    const countBy = (rs: CampaignRecord[], key: string, val: string) => rs.filter((r) => (r.data[key] ?? '') === val).length;
    const questsCounted = quests.length - countBy(quests, 'status', 'Abandoned');
    const threadsCounted = threads.length - countBy(threads, 'status', 'Dropped');
    return {
      sessions, quests, npcs, locations, loot, threads, players, activeHeroes,
      latest: sessions[0] as CampaignRecord | undefined,
      avgLevel: activeHeroes.length ? activeHeroes.reduce((s, m) => s + (m.character?.level ?? 0), 0) / activeHeroes.length : 0,
      activeQuests: quests.filter((q) => q.data.status === 'Active'),
      completedQuests: countBy(quests, 'status', 'Completed'),
      questsCounted,
      gold, itemValue,
      hostileAlive: npcs.filter((n) => n.data.attitude === 'Hostile' && (n.data.status ?? 'Alive') === 'Alive').length,
      openThreads: countBy(threads, 'status', 'Open') + countBy(threads, 'status', 'Developing'),
      resolvedThreads: countBy(threads, 'status', 'Resolved'),
      threadsCounted,
      visited: countBy(locations, 'visited', 'Yes'),
    };
  }, [records, campaign.members]);
}

export default function Dashboard() {
  const { campaign, base, online } = useCampaignCtx();
  const s = useCampaignStats();
  const { data: combat } = useCombat(campaign.id);
  const d = campaign.details;
  const next = d.nextSession ? relativeDay(d.nextSession) : null;

  const tiles: { label: string; value: ReactNode; sub: string; icon: ReactNode; to: string; tone: Tone }[] = [
    { label: 'Sessions played', value: s.sessions.length, sub: s.latest ? `Latest: #${s.latest.data.number}` : 'Latest: —', icon: <ScrollText />, to: 'sessions', tone: 'gold' },
    { label: 'Average party level', value: s.avgLevel ? s.avgLevel.toFixed(1).replace('.0', '') : '0', sub: `${s.activeHeroes.length} active heroes`, icon: <TrendingUp />, to: 'party', tone: 'info' },
    { label: 'Active quests', value: s.activeQuests.length, sub: `${s.completedQuests} completed`, icon: <BookOpen />, to: 'quests', tone: 'info' },
    { label: 'Party gold', value: s.gold.toLocaleString(), sub: `+ ${s.itemValue.toLocaleString()} gp in items`, icon: <Coins />, to: 'loot', tone: 'gold' },
    { label: 'NPCs met', value: s.npcs.length, sub: `${s.hostileAlive} hostile still alive`, icon: <UserRound />, to: 'npcs', tone: s.hostileAlive ? 'bad' : 'ok' },
    { label: 'Open plot threads', value: s.openThreads, sub: `${s.visited} places visited`, icon: <Spline />, to: 'threads', tone: 'warn' },
  ];

  return (
    <div className="space-y-6">
      {/* Hero */}
      <div>
        <h1 className="heading text-3xl font-bold sm:text-4xl"><span className="gold-text">{campaign.name}</span></h1>
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
          <span className="flex items-center gap-1.5"><Crown className="h-3.5 w-3.5 text-gold" />DM: {campaign.dmName}</span>
          {d.setting && <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{d.setting}</span>}
          {d.adventure && <span className="flex items-center gap-1.5"><BookOpen className="h-3.5 w-3.5" />{d.adventure}</span>}
          <span className="flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5" />Next session: {d.nextSession ? formatDateTime(d.nextSession) : 'not set'}</span>
        </p>
        <Link to={`${base}/prep`} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-gradient-to-b from-gold-soft to-gold px-4 text-sm font-semibold text-[#1b1305] shadow-[0_8px_24px_-10px_rgba(233,180,76,0.7)] transition hover:brightness-110">
          <ClipboardList className="h-4 w-4" />Prep my next session
        </Link>
      </div>

      {combat?.active && (
        <Link to={`${base}/combat`} className="flex items-center gap-3 rounded-2xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm transition hover:bg-bad/15">
          <Swords className="h-5 w-5 text-bad" />
          <span className="font-semibold">Combat in progress, round {combat.round}</span>
          <span className="ml-auto text-bad">Open tracker →</span>
        </Link>
      )}

      {s.players.length === 0 && <InviteCallout />}

      {/* Stat tiles */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {tiles.map((t, i) => (
          <motion.div key={t.label} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
            <Link to={`${base}/${t.to}`} className="card card-hover block h-full p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">{t.label}</span>
                <span className={cx('[&>svg]:h-4 [&>svg]:w-4', toneText[t.tone])}>{t.icon}</span>
              </div>
              <div className="mt-2 text-3xl font-bold tabular-nums">{t.value}</div>
              <div className="mt-1 truncate text-xs text-muted">{t.sub}</div>
            </Link>
          </motion.div>
        ))}
      </div>

      {/* Where we are now + next session + progress */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="card relative overflow-hidden p-5 lg:col-span-2">
          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-gold/10 blur-3xl" />
          <SectionTitle icon={<MapPin className="h-4 w-4" />} action={<Link to={`${base}/sessions`} className="-my-2 inline-block py-2 text-xs text-gold hover:underline">Session log →</Link>}>Where we are now</SectionTitle>
          {s.latest ? (
            <div className="relative space-y-3">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <span className="heading text-xl font-bold">{s.latest.data.title || `Session ${s.latest.data.number}`}</span>
                <span className="text-sm text-muted">#{s.latest.data.number}{s.latest.data.date && ` · ${formatDate(s.latest.data.date)}`}</span>
              </div>
              {s.latest.data.location && <p className="flex items-center gap-2 text-sm"><MapPin className="h-4 w-4 text-gold" />{s.latest.data.location}</p>}
              {s.latest.data.cliffhanger && <div className="rounded-xl border-l-2 border-gold/60 bg-gold/[0.06] px-3 py-2 text-sm italic text-gold-soft">“{s.latest.data.cliffhanger}”</div>}
              {s.latest.data.dmNotes && (
                <div className="rounded-xl bg-surface-2 p-3 text-sm">
                  <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted"><Lock className="h-3 w-3" />Prep for next time</div>
                  {s.latest.data.dmNotes}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted">No sessions logged yet. <Link to={`${base}/sessions`} className="text-gold hover:underline">Log your first session</Link>.</p>
          )}
        </div>
        <div className="space-y-4">
          <div className={cx('card p-5', next?.soon && 'border-gold/40 bg-gold/[0.05]')}>
            <SectionTitle icon={<CalendarClock className="h-4 w-4" />} action={<Link to={`${base}/schedule`} className="-my-2 inline-block py-2 text-xs text-gold hover:underline">Schedule →</Link>}>Next session</SectionTitle>
            {next ? (
              <>
                <div className={cx('text-2xl font-bold', next.past ? 'text-warn' : next.soon ? 'text-gold' : '')}>{next.label}</div>
                <div className="mt-1 text-sm text-muted">{next.past ? <Link to={`${base}/schedule`} className="text-gold hover:underline">Plan the next one →</Link> : formatDateTime(d.nextSession)}</div>
              </>
            ) : (
              <Link to={`${base}/schedule`} className="text-sm text-gold hover:underline">Propose some dates →</Link>
            )}
            {d.usualTime && <div className="mt-2 text-xs text-faint">Usually {d.usualTime}</div>}
          </div>
          <div className="card space-y-4 p-5">
            <SectionTitle icon={<Star className="h-4 w-4" />} className="mb-0">Campaign progress</SectionTitle>
            <Progress label="Quests completed" done={s.completedQuests} total={s.questsCounted} tone="ok" />
            <Progress label="Plot threads resolved" done={s.resolvedThreads} total={s.threadsCounted} tone="info" />
          </div>
        </div>
      </div>

      {/* Party + quests */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <SectionTitle icon={<Shield className="h-4 w-4" />} action={<Link to={`${base}/party`} className="-my-2 inline-block py-2 text-xs text-gold hover:underline">Party →</Link>}>Party roster</SectionTitle>
          {s.players.length === 0 ? (
            <p className="text-sm text-muted">No players yet. Share your invite code.</p>
          ) : (
            <div className="space-y-2">
              {s.players.map((m) => (
                <Link key={m.userId} to={m.character ? `${base}/character/${m.character.id}` : `${base}/party`} className="flex items-center gap-3 rounded-xl p-2 transition hover:bg-white/[0.03]">
                  {m.character ? <Token color={m.character.color} icon={m.character.icon} portrait={m.character.portrait} size={38} /> : <div className="grid h-[38px] w-[38px] place-items-center rounded-full border border-dashed border-line-strong text-faint">?</div>}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold">{m.character?.name ?? 'No character yet'}</span>
                      <span className="truncate text-xs text-muted">({m.displayName})</span>
                      {online.includes(m.userId) && <span className="h-1.5 w-1.5 rounded-full bg-ok" />}
                    </div>
                    {m.character && <div className="text-xs text-muted">{m.character.className} {m.character.level} · AC {m.character.ac} · PP {m.character.passivePerception}</div>}
                  </div>
                  {m.character && <div className="w-24 shrink-0"><HpBar hp={m.character.hp} max={m.character.maxHp} temp={m.character.tempHp} size="sm" /></div>}
                  <Badge dot>{m.dmNotes?.status ?? 'Active'}</Badge>
                </Link>
              ))}
            </div>
          )}
        </div>
        <div className="card p-5">
          <SectionTitle icon={<BookOpen className="h-4 w-4" />} action={<Link to={`${base}/quests`} className="-my-2 inline-block py-2 text-xs text-gold hover:underline">All quests →</Link>}>Active quests</SectionTitle>
          {s.activeQuests.length === 0 ? (
            <p className="text-sm text-muted">No active quests.</p>
          ) : (
            <div className="space-y-2">
              {s.activeQuests.slice(0, 6).map((q) => (
                <div key={q.id} className="flex items-center gap-3 rounded-xl bg-surface-2/50 px-3 py-2.5">
                  <span className={cx('h-2 w-2 shrink-0 rounded-full', toneBg[toneFor(q.data.type)])} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{q.data.title}</div>
                    <div className="truncate text-xs text-muted">{[q.data.location, q.data.reward && `Reward: ${q.data.reward}`].filter(Boolean).join(' · ')}</div>
                  </div>
                  {q.data.type && <Badge>{q.data.type}</Badge>}
                  {q.data.revealed === false && <Badge tone="idle">Hidden</Badge>}
                </div>
              ))}
              {s.activeQuests.length > 6 && <p className="pt-1 text-xs text-muted">+ {s.activeQuests.length - 6} more on the Quests page</p>}
            </div>
          )}
        </div>
      </div>

      {/* Charts + recent sessions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="card p-5">
          <SectionTitle icon={<BookOpen className="h-4 w-4" />}>Quest status</SectionTitle>
          <Bars data={QUEST_STATUS.map((k) => ({ label: k, value: s.quests.filter((q) => (q.data.status || 'Not started') === k).length }))} />
        </div>
        <div className="card p-5">
          <SectionTitle icon={<Users className="h-4 w-4" />}>NPC attitudes</SectionTitle>
          <Bars data={ATTITUDES.map((k) => ({ label: k, value: s.npcs.filter((n) => (n.data.attitude || 'Unknown') === k).length }))} />
        </div>
        <div className="card p-5">
          <SectionTitle icon={<ScrollText className="h-4 w-4" />}>Recent sessions</SectionTitle>
          {s.sessions.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : (
            <ol className="space-y-2">
              {s.sessions.slice(0, 5).map((r, i) => (
                <li key={r.id} className="flex items-start gap-3">
                  <span className={cx('grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-bold', i === 0 ? 'bg-gold text-[#1b1305]' : 'bg-surface-3 text-muted')}>{r.data.number}</span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{r.data.title}</div>
                    <div className="truncate text-xs text-muted">{[r.data.date && formatDate(r.data.date), r.data.location].filter(Boolean).join(' · ')}</div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}

function Progress({ label, done, total, tone }: { label: string; done: number; total: number; tone: Tone }) {
  const pct = total > 0 ? done / total : 0;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm"><span className="truncate text-muted">{label}</span><span className="shrink-0 font-semibold tabular-nums">{done}/{total} <span className="text-xs text-faint">{Math.round(pct * 100)}%</span></span></div>
      <ProgressBar value={pct} tone={tone} />
    </div>
  );
}

function Bars({ data }: { data: { label: string; value: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="space-y-2.5">
      {data.map((d, i) => (
        <div key={d.label} className="grid grid-cols-[90px_1fr_24px] items-center gap-2 text-xs">
          <span className="truncate text-muted">{d.label}</span>
          <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.05]">
            <motion.div className={cx('h-full rounded-full', toneBg[toneFor(d.label)])} initial={{ width: 0 }} animate={{ width: `${(d.value / max) * 100}%` }} transition={{ delay: i * 0.05, duration: 0.6, ease: [0.22, 1, 0.36, 1] }} />
          </div>
          <span className="text-right font-semibold tabular-nums">{d.value}</span>
        </div>
      ))}
    </div>
  );
}

function InviteCallout() {
  const { campaign } = useCampaignCtx();
  const link = `${window.location.origin}/join/${campaign.code}`;
  return (
    <div className="card relative overflow-hidden border-gold/30 p-6">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(500px_200px_at_0%_0%,rgba(233,180,76,0.15),transparent)]" />
      <div className="relative flex flex-wrap items-center gap-6">
        <div className="flex-1">
          <h3 className="text-lg font-semibold">Gather your party</h3>
          <p className="mt-1 text-sm text-muted">Players sign up, click "Join with code" and enter this code. Or send them the invite link.</p>
        </div>
        <div className="font-mono text-4xl font-bold tracking-[0.25em] text-gold-soft">{campaign.code.slice(0, 3)}-{campaign.code.slice(3)}</div>
        <Button variant="primary" onClick={() => navigator.clipboard?.writeText(link).then(() => toast.success('Invite link copied!'))}><Copy className="h-4 w-4" />Copy invite link</Button>
      </div>
    </div>
  );
}
