import { Suspense, lazy, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, FlaskConical, LogOut, Swords, Users, ScrollText } from 'lucide-react';
import { useMe, keys } from './lib/queries';
import { api } from './lib/api';
import { resetSocket } from './lib/socket';
import { Avatar, Button, PageLoader, cx } from './components/ui';
import { Brand, Logo } from './components/Logo';
import StorageBanner from './components/StorageBanner';
import { useHomebrewLive, useHomebrewRules } from './lib/homebrew';
import AuthPage from './pages/AuthPage';
import HomePage from './pages/HomePage';
const CharacterWizard = lazy(() => import('./pages/CharacterWizard'));
const CharacterPage = lazy(() => import('./pages/CharacterPage'));
import JoinPage from './pages/JoinPage';
const CampaignShell = lazy(() => import('./campaign/CampaignShell'));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));
const SpellsPage = lazy(() => import('./pages/SpellsPage'));
const PrintCharacter = lazy(() => import('./pages/PrintCharacter'));
const HomebrewPage = lazy(() => import('./pages/HomebrewPage'));

export default function App() {
  return (
    <>
      <StorageBanner />
      <AppRoutes />
    </>
  );
}

function AppRoutes() {
  const { data: user, isLoading } = useMe();
  const location = useLocation();
  // Homebrew classes, species and backgrounds join the character rules everywhere.
  useHomebrewRules();
  useHomebrewLive();
  // Let the server know our time zone so session emails show local times.
  useEffect(() => {
    if (!user) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && user.tz !== tz) api.post('/auth/tz', { tz }).catch(() => {});
  }, [user?.id, user?.tz]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <PageLoader />;

  if (!user) {
    return (
      <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/login" element={<AuthPage />} />
        <Route path="/reset/:token" element={<ResetPasswordPage />} />
        <Route path="*" element={<Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />} />
      </Routes>
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<PageLoader />}>
    <Routes>
      <Route path="/login" element={<Navigate to={new URLSearchParams(location.search).get('next') || '/'} replace />} />
      <Route path="/reset/:token" element={<ResetPasswordPage />} />
      <Route path="/c/:id/*" element={<CampaignShell />} />
      <Route path="/print/character/:id" element={<PrintCharacter />} />
      <Route element={<MainLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/characters" element={<HomePage tab="characters" />} />
        <Route path="/characters/new" element={<CharacterWizard />} />
        <Route path="/characters/:id" element={<CharacterPage />} />
        <Route path="/join/:code" element={<JoinPage />} />
        <Route path="/join" element={<JoinPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/spells" element={<SpellsPage />} />
        <Route path="/homebrew" element={<HomebrewPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
    </Suspense>
  );
}

export function useLogout() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await api.post('/auth/logout').catch(() => {});
    resetSocket();
    qc.clear();
    qc.setQueryData(keys.me, null);
    navigate('/login');
  };
}

const MAIN_TABS = [
  { to: '/', end: true, icon: Swords, label: 'Campaigns' },
  { to: '/characters', icon: Users, label: 'Characters' },
  { to: '/spells', icon: BookOpen, label: 'Spells' },
  { to: '/homebrew', icon: FlaskConical, label: 'Homebrew' },
] as const;

function MainLayout() {
  const { data: user } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const navItem = ({ isActive }: { isActive: boolean }) =>
    cx('flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition', isActive ? 'bg-white/[0.07] text-ink' : 'text-muted hover:text-ink');
  const tabItem = ({ isActive }: { isActive: boolean }) =>
    cx('flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition', isActive ? 'text-gold' : 'text-muted active:text-ink');
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-bg/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
          <Link to="/" className="flex shrink-0 items-center gap-2.5">
            <Logo size={30} />
            <span className="heading flex flex-col leading-tight sm:hidden">
              <span className="gold-text text-[13px] font-bold">Desperate Housewives</span>
              <span className="text-[10px] font-bold tracking-[0.3em] text-ember">D&amp;D</span>
            </span>
            <Brand className="hidden whitespace-nowrap xl:block" />
          </Link>
          <nav className="hidden items-center gap-1 sm:ml-2 sm:flex">
            {MAIN_TABS.map(({ to, icon: Icon, label, ...rest }) => (
              <NavLink key={to} to={to} end={'end' in rest} className={navItem}><Icon className="h-4 w-4" /><span className="hidden md:inline">{label}</span></NavLink>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => navigate('/join')} className="hidden sm:inline-flex" title="Join with code"><ScrollText className="h-4 w-4" /><span className="hidden lg:inline">Join with code</span></Button>
            <Link to="/account" title="Your account" aria-label="Your account" className="flex items-center gap-2 rounded-full border border-line bg-surface p-1 transition hover:border-line-strong lg:pr-3">
              <Avatar name={user!.displayName} size={30} />
              <span className="hidden max-w-[120px] truncate text-sm font-medium lg:block">{user!.displayName}</span>
            </Link>
            <Button variant="ghost" size="icon" onClick={logout} title="Sign out" aria-label="Sign out" className="sm:h-8 sm:w-8"><LogOut className="h-4 w-4" /></Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6 sm:py-8">
        <Suspense fallback={<PageLoader />}><Outlet /></Suspense>
      </main>
      {/* Phones: the main sections sit under your thumb. */}
      <nav aria-label="Main" className="no-print pb-safe fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-bg/90 px-1 pt-1 backdrop-blur-xl sm:hidden">
        {MAIN_TABS.map(({ to, icon: Icon, label, ...rest }) => (
          <NavLink key={to} to={to} end={'end' in rest} className={tabItem}><Icon className="h-5 w-5" />{label}</NavLink>
        ))}
        <NavLink to="/join" className={tabItem}><ScrollText className="h-5 w-5" />Join</NavLink>
      </nav>
    </div>
  );
}
