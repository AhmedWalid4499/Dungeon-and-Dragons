import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import {
  ArrowLeft, BookOpen, CalendarDays, FileText, Megaphone, Coins, Copy, Crown, Dices, LayoutDashboard, Map, Menu, PanelRightClose, PanelRightOpen, ScrollText, Settings,
  Shield, Skull, Spline, Swords, UserRound, Users, Wifi, WifiOff, X, Scale, Sparkles, Grid3x3, WandSparkles, FlaskConical,
  BookOpenText, NotebookPen, Palette, Mic, ClipboardList, Drama, Gift,
} from 'lucide-react';
import { useCampaign, useCombat, useMe } from '../lib/queries';
import { useCampaignLive } from '../lib/live';
import { useConnected } from '../lib/socket';
import { RollProvider } from '../components/dice';
import { AmbiencePill, MoodPicker, useAmbienceSync } from '../components/AmbienceControls';
import { Avatar, Button, PageLoader, Token, cx } from '../components/ui';
import { Logo } from '../components/Logo';
import { SpellBook } from '../components/spells';
import { RecordingBadge } from './RecordingBadge';
const BattleMapPage = lazy(() => import('./BattleMapPage'));
const EncountersPage = lazy(() => import('./EncountersPage'));
const SchedulePage = lazy(() => import('./SchedulePage'));
import HandoutsPage, { HandoutWatcher } from './HandoutsPage';
const RumoursPage = lazy(() => import('./RumoursPage'));
const AiPage = lazy(() => import('./AiPage'));
import { CampaignCtx, useCampaignCtx } from './context';
const RecordsPage = lazy(() => import('./RecordsPage'));
import Dashboard from './Dashboard';
import PlayerOverview from './PlayerOverview';
const PartyPage = lazy(() => import('./PartyPage'));
import CombatPage, { CombatWatcher } from './CombatPage';
const RulesPage = lazy(() => import('./RulesPage'));
const HomebrewPage = lazy(() => import('../pages/HomebrewPage'));
const SettingsPage = lazy(() => import('./SettingsPage'));
const NotebookPage = lazy(() => import('./NotebookPage'));
const StorybookPage = lazy(() => import('./StorybookPage'));
const ArtPage = lazy(() => import('./ArtPage'));
const RecorderPage = lazy(() => import('./RecorderPage'));
const PrepPage = lazy(() => import('./PrepPage'));
const ScenesPage = lazy(() => import('./ScenesPage'));
const WrappedPage = lazy(() => import('./WrappedPage'));
import TablePanel from './TablePanel';
import ChooseCharacter from './ChooseCharacter';
import { CharacterSheet } from '../components/CharacterSheet';
import { campaignHue } from '../pages/HomePage';

export default function CampaignShell() {
  const { id = '' } = useParams();
  const { data: me } = useMe();
  const { data: campaign, isLoading, error } = useCampaign(id);
  const online = useCampaignLive(id, me?.id);

  if (isLoading) return <PageLoader />;
  if (error || !campaign || !me) {
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div>
          <h1 className="heading text-2xl font-bold">Campaign not found</h1>
          <p className="mt-2 text-muted">It may have been deleted, or you are not a member.</p>
          <Link to="/"><Button variant="primary" className="mt-6">Back to campaigns</Button></Link>
        </div>
      </div>
    );
  }

  const isDm = campaign.role === 'dm';
  const mine = campaign.members.find((m) => m.userId === me.id);
  return (
    <CampaignCtx.Provider value={{ campaign, me, isDm, online, base: `/c/${id}` }}>
      <RollProvider campaignId={id} characterName={isDm ? 'DM' : mine?.character?.name} role={campaign.role}>
        <Layout />
        <CombatWatcher />
        {!isDm && <MapWatcher />}
        {!isDm && <HandoutWatcher />}
        {!isDm && !mine?.character && <ChooseCharacter />}
      </RollProvider>
    </CampaignCtx.Provider>
  );
}

function useNav() {
  const { isDm } = useCampaignCtx();
  return isDm
    ? [
        { to: '', label: 'Dashboard', icon: LayoutDashboard, end: true },
        { section: 'Play', to: 'prep', label: 'Prep next session', icon: ClipboardList },
        { to: 'combat', label: 'Combat', icon: Swords },
        { to: 'map', label: 'Battle maps', icon: Grid3x3 },
        { to: 'monsters', label: 'Monsters', icon: Skull },
        { to: 'recorder', label: 'Record session', icon: Mic },
        { to: 'schedule', label: 'Schedule', icon: CalendarDays },
        { section: 'Story', to: 'sessions', label: 'Session log', icon: ScrollText },
        { to: 'storybook', label: 'Storybook', icon: BookOpenText },
        { to: 'notebook', label: 'Notebook', icon: NotebookPen },
        { to: 'scenes', label: 'Between sessions', icon: Drama },
        { to: 'art', label: 'Art gallery', icon: Palette },
        { to: 'wrapped', label: 'Wrapped', icon: Gift },
        { to: 'handouts', label: 'Handouts', icon: FileText },
        { to: 'rumours', label: 'Rumours', icon: Megaphone },
        { to: 'party', label: 'Party', icon: Users },
        { to: 'quests', label: 'Quests', icon: BookOpen },
        { to: 'npcs', label: 'NPCs', icon: UserRound },
        { to: 'locations', label: 'Locations', icon: Map },
        { to: 'loot', label: 'Loot & gold', icon: Coins },
        { to: 'threads', label: 'Plot threads', icon: Spline },
        { to: 'ai', label: 'AI helpers', icon: Sparkles },
        { section: 'Reference', to: 'spells', label: 'Spells', icon: WandSparkles },
        { to: 'homebrew', label: 'Homebrew', icon: FlaskConical },
        { to: 'rules', label: 'Quick rules', icon: Scale },
        { section: '', to: 'settings', label: 'Settings', icon: Settings },
      ]
    : [
        { to: '', label: 'Overview', icon: LayoutDashboard, end: true },
        { to: 'me', label: 'My character', icon: Shield },
        { section: 'Play', to: 'combat', label: 'Combat', icon: Swords },
        { to: 'map', label: 'Battle map', icon: Grid3x3 },
        { to: 'schedule', label: 'Schedule', icon: CalendarDays },
        { section: 'Story', to: 'sessions', label: 'Journal', icon: ScrollText },
        { to: 'storybook', label: 'Storybook', icon: BookOpenText },
        { to: 'notebook', label: 'Notebook & diary', icon: NotebookPen },
        { to: 'scenes', label: 'Between sessions', icon: Drama },
        { to: 'art', label: 'Art gallery', icon: Palette },
        { to: 'wrapped', label: 'Wrapped', icon: Gift },
        { to: 'handouts', label: 'Handouts', icon: FileText },
        { to: 'rumours', label: 'Rumours', icon: Megaphone },
        { to: 'party', label: 'Party', icon: Users },
        { to: 'quests', label: 'Quests', icon: BookOpen },
        { to: 'npcs', label: 'People', icon: UserRound },
        { to: 'locations', label: 'Places', icon: Map },
        { to: 'loot', label: 'Loot', icon: Coins },
        { section: 'Reference', to: 'spells', label: 'Spells', icon: WandSparkles },
        { to: 'homebrew', label: 'Homebrew', icon: FlaskConical },
        { to: 'rules', label: 'Quick rules', icon: Scale },
        { section: '', to: 'settings', label: 'Settings', icon: Settings },
      ];
}

function Layout() {
  const { campaign, isDm, me } = useCampaignCtx();
  const [panel, setPanel] = useState(() => localStorage.getItem('qk.panel') !== 'closed');
  const [mobileNav, setMobileNav] = useState(false);
  const [mobileTable, setMobileTable] = useState(false);
  const location = useLocation();
  useEffect(() => { setMobileNav(false); }, [location.pathname]);
  useEffect(() => { try { localStorage.setItem('qk.panel', panel ? 'open' : 'closed'); } catch { /* ignore */ } }, [panel]);
  const mine = campaign.members.find((m) => m.userId === me.id);
  const fullBleed = /\/map\/?$/.test(location.pathname);
  // Pages with their own message box at the bottom (a scene) don't get the floating dice button.
  const ownComposer = /\/scenes\/[^/]+\/?$/.test(location.pathname);
  const [moodPicker, setMoodPicker] = useState(false);
  useAmbienceSync(campaign.ambience);

  return (
    <div className="flex h-dvh overflow-hidden">
      {/* Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-surface/50 lg:flex">
        <Sidebar />
      </aside>
      <AnimatePresence>
        {mobileNav && (
          <motion.div className="fixed inset-0 z-40 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/60" onClick={() => setMobileNav(false)} />
            <motion.aside initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} transition={{ type: 'spring', stiffness: 400, damping: 40 }}
              className="absolute inset-y-0 left-0 flex w-72 flex-col border-r border-line bg-surface">
              <Sidebar />
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-bg/70 px-4 backdrop-blur-xl lg:hidden">
          <Button variant="ghost" size="icon-sm" onClick={() => setMobileNav(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></Button>
          <span className="heading min-w-0 flex-1 truncate font-bold">{campaign.name}</span>
          <RecordingBadge className="shrink-0" />
        </header>
        <div className={cx('relative flex-1', fullBleed ? 'overflow-hidden' : 'overflow-y-auto')}>
          <div className={cx('absolute right-4 top-4 z-10 hidden', !fullBleed && 'xl:block')}>
            <Button variant="ghost" size="icon-sm" onClick={() => setPanel((p) => !p)} title={panel ? 'Hide the table' : 'Show dice & chat'}>
              {panel ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
            </Button>
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={location.pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
              className={fullBleed ? 'h-full' : 'mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6 lg:pt-8 xl:pb-8'}>
              <Suspense fallback={<PageLoader />}>
              <Routes location={location}>
                <Route index element={isDm ? <Dashboard /> : <PlayerOverview />} />
                <Route path="sessions" element={<RecordsPage kind="session" />} />
                <Route path="quests" element={<RecordsPage kind="quest" />} />
                <Route path="npcs" element={<RecordsPage kind="npc" />} />
                <Route path="locations" element={<RecordsPage kind="location" />} />
                <Route path="loot" element={<RecordsPage kind="loot" />} />
                {isDm && <Route path="threads" element={<RecordsPage kind="thread" />} />}
                <Route path="party" element={<PartyPage />} />
                <Route path="combat" element={<CombatPage />} />
                <Route path="rules" element={<RulesPage />} />
                <Route path="homebrew" element={<HomebrewPage />} />
                <Route path="spells" element={<SpellBook />} />
                {isDm && <Route path="monsters" element={<EncountersPage />} />}
                {isDm && <Route path="ai" element={<AiPage />} />}
                <Route path="schedule" element={<SchedulePage />} />
                <Route path="handouts" element={<HandoutsPage />} />
                <Route path="rumours" element={<RumoursPage />} />
                <Route path="map" element={<BattleMapPage panelOpen={panel} onTogglePanel={() => setPanel((p) => !p)} onOpenTable={() => setMobileTable(true)} />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="notebook" element={<NotebookPage />} />
                <Route path="storybook" element={<StorybookPage />} />
                <Route path="art" element={<ArtPage />} />
                <Route path="scenes" element={<ScenesPage />} />
                <Route path="scenes/:sceneId" element={<ScenesPage />} />
                <Route path="wrapped" element={<WrappedPage />} />
                {isDm && <Route path="recorder" element={<RecorderPage />} />}
                {isDm && <Route path="prep" element={<PrepPage />} />}
                <Route path="me" element={mine?.character ? <CharacterSheet characterId={mine.character.id} /> : <p className="text-muted">Choose a character first.</p>} />
                <Route path="character/:cid" element={<MemberSheet />} />
                <Route path="*" element={<p className="text-muted">Page not found.</p>} />
              </Routes>
              </Suspense>
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {/* Table panel (desktop) */}
      <AnimatePresence initial={false}>
        {panel && (
          <motion.aside initial={{ width: 0, opacity: 0 }} animate={{ width: 360, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 400, damping: 40 }}
            className="hidden shrink-0 overflow-hidden border-l border-line bg-surface/50 xl:block">
            <div className="h-full w-[360px]"><TablePanel /></div>
          </motion.aside>
        )}
      </AnimatePresence>
      {/* Table panel (mobile) */}
      <AnimatePresence>
        {mobileTable && (
          <motion.div className="fixed inset-0 z-40 xl:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/60" onClick={() => setMobileTable(false)} />
            <motion.div initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 400, damping: 40 }}
              className="pb-safe absolute inset-x-0 bottom-0 h-[85dvh] overflow-hidden rounded-t-3xl border-t border-line-strong bg-surface">
              <button onClick={() => setMobileTable(false)} className="absolute right-2 top-2 z-10 grid h-11 w-11 cursor-pointer place-items-center rounded-full text-muted hover:text-ink" aria-label="Close"><X className="h-5 w-5" /></button>
              <TablePanel />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <AmbiencePill campaign={campaign} isDm={isDm} onPick={() => setMoodPicker(true)} />
      {isDm && <MoodPicker campaign={campaign} open={moodPicker} onClose={() => setMoodPicker(false)} />}
      {!mobileTable && !fullBleed && !ownComposer && (
        <button onClick={() => setMobileTable(true)} aria-label="Dice and chat"
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-5 z-30 grid h-14 w-14 cursor-pointer place-items-center rounded-full bg-gradient-to-b from-gold-soft to-gold text-[#1b1305] shadow-[0_10px_30px_-8px_rgba(233,180,76,0.7)] transition hover:scale-105 xl:hidden">
          <Dices className="h-6 w-6" />
        </button>
      )}
    </div>
  );
}

function Sidebar() {
  const { campaign, isDm, online, me } = useCampaignCtx();
  const nav = useNav();
  const { data: combat } = useCombat(campaign.id);
  const connected = useConnected();
  const hue = campaignHue(campaign.id);
  const inviteLink = `${window.location.origin}/join/${campaign.code}`;
  const copy = (text: string, what: string) => navigator.clipboard?.writeText(text).then(() => toast.success(`${what} copied!`), () => toast.error('Could not copy.'));
  const mine = campaign.members.find((m) => m.userId === me.id);

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line p-4">
        <Link to="/" className="mb-4 flex items-center gap-2 text-xs text-muted hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" />All campaigns
        </Link>
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: `linear-gradient(135deg, hsl(${hue} 45% 30%), hsl(${(hue + 50) % 360} 40% 16%))` }}>
            <Logo size={22} />
          </div>
          <div className="min-w-0">
            <div className="heading truncate font-bold leading-tight">{campaign.name}</div>
            <div className="flex items-center gap-1 truncate text-xs text-muted">
              {isDm ? <><Crown className="h-3 w-3 text-gold" />You are the DM</> : <>DM: {campaign.dmName}</>}
            </div>
          </div>
        </div>
        <RecordingBadge className="mt-3" />
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
        {nav.map((n: { to: string; label: string; icon: typeof Swords; end?: boolean; section?: string }) => (
          <div key={n.to} className="contents">
          {n.section !== undefined && <div className={cx('px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-faint', !n.section && 'pt-2')}>{n.section || <span className="block h-px bg-line" />}</div>}
          <NavLink to={n.to ? `/c/${campaign.id}/${n.to}` : `/c/${campaign.id}`} end={n.end}
            className={({ isActive }) => cx('relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition', isActive ? 'text-ink' : 'text-muted hover:bg-white/[0.03] hover:text-ink')}>
            {({ isActive }) => (
              <>
                {isActive && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-xl border border-line-strong bg-white/[0.06]" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                <n.icon className={cx('relative h-4 w-4', isActive && 'text-gold')} />
                <span className="relative">{n.label}</span>
                {n.to === 'map' && campaign.activeMapId && !(combat?.active) && (
                  <span className="relative ml-auto rounded-md bg-gold/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-gold">{isDm ? 'Shown' : 'Open'}</span>
                )}
                {n.to === 'combat' && combat?.active && (
                  <span className="relative ml-auto flex items-center gap-1.5 text-[10px] font-semibold uppercase text-bad">
                    <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-bad opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-bad" /></span>
                    Live
                  </span>
                )}
              </>
            )}
          </NavLink>
          </div>
        ))}
      </nav>

      <div className="space-y-3 border-t border-line p-4">
        {isDm && (
          <div className="rounded-2xl border border-gold/25 bg-gold/[0.06] p-3">
            <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-gold/80">
              Invite code <Sparkles className="h-3 w-3" />
            </div>
            <button onClick={() => copy(campaign.code, 'Code')} className="w-full cursor-pointer text-left font-mono text-2xl font-bold tracking-[0.2em] text-gold-soft hover:text-gold" title="Copy code">
              {campaign.code.slice(0, 3)}-{campaign.code.slice(3)}
            </button>
            <Button size="sm" variant="ghost" className="mt-1 -ml-2 text-xs" onClick={() => copy(inviteLink, 'Invite link')}><Copy className="h-3.5 w-3.5" />Copy invite link</Button>
          </div>
        )}
        {!isDm && mine?.character && (
          <Link to={`/c/${campaign.id}/me`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2/60 p-2.5 transition hover:border-line-strong">
            <Token color={mine.character.color} icon={mine.character.icon} portrait={mine.character.portrait} size={36} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{mine.character.name}</div>
              <div className="text-xs text-muted">{mine.character.hp}/{mine.character.maxHp} HP · AC {mine.character.ac}</div>
            </div>
          </Link>
        )}
        <div>
          <div className="mb-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted">
            <span>At the table ({online.length}/{campaign.members.length})</span>
            <span title={connected ? 'Live' : 'Reconnecting…'}>{connected ? <Wifi className="h-3.5 w-3.5 text-ok" /> : <WifiOff className="h-3.5 w-3.5 animate-pulse text-warn" />}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {campaign.members.map((m) => (
              <div key={m.userId} title={`${m.displayName}${m.role === 'dm' ? ' (DM)' : m.character ? ` as ${m.character.name}` : ''}${online.includes(m.userId) ? ' · online' : ''}`}>
                <Avatar name={m.displayName} size={30} online={online.includes(m.userId)} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Let players know when the DM puts a map on the table. */
function MapWatcher() {
  const { campaign } = useCampaignCtx();
  const navigate = useNavigate();
  const location = useLocation();
  const prev = useRef(campaign.activeMapId);
  useEffect(() => {
    const was = prev.current;
    prev.current = campaign.activeMapId;
    if (campaign.activeMapId && campaign.activeMapId !== was && !/\/map\/?$/.test(location.pathname)) {
      toast('The DM put a battle map on the table', { action: { label: 'Open map', onClick: () => navigate(`/c/${campaign.id}/map`) }, duration: 8000 });
    }
  }, [campaign.activeMapId]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function MemberSheet() {
  const { cid = '' } = useParams();
  const navigate = useNavigate();
  return (
    <CharacterSheet
      characterId={cid}
      header={<button onClick={() => navigate(-1)} className="flex cursor-pointer items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" />Back</button>}
    />
  );
}
