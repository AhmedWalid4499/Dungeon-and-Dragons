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

function MainLayout() {
  const { data: user } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const navItem = ({ isActive }: { isActive: boolean }) =>
    cx('flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition', isActive ? 'bg-white/[0.07] text-ink' : 'text-muted hover:text-ink');
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-bg/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <Logo size={30} />
            <Brand className="hidden md:block" />
          </Link>
          <nav className="flex items-center gap-0.5 sm:ml-2 sm:gap-1">
            <NavLink to="/" end className={navItem}><Swords className="h-4 w-4" /><span className="hidden sm:inline">Campaigns</span></NavLink>
            <NavLink to="/characters" className={navItem}><Users className="h-4 w-4" /><span className="hidden sm:inline">Characters</span></NavLink>
            <NavLink to="/spells" className={navItem}><BookOpen className="h-4 w-4" /><span className="hidden sm:inline">Spells</span></NavLink>
            <NavLink to="/homebrew" className={navItem}><FlaskConical className="h-4 w-4" /><span className="hidden sm:inline">Homebrew</span></NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => navigate('/join')} className="hidden sm:inline-flex"><ScrollText className="h-4 w-4" />Join with code</Button>
            <Link to="/account" title="Your account" className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-1 transition hover:border-line-strong sm:pr-3">
              <Avatar name={user!.displayName} size={28} />
              <span className="hidden max-w-[120px] truncate text-sm font-medium sm:block">{user!.displayName}</span>
            </Link>
            <Button variant="ghost" size="icon-sm" onClick={logout} title="Sign out" aria-label="Sign out"><LogOut className="h-4 w-4" /></Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <Suspense fallback={<PageLoader />}><Outlet /></Suspense>
      </main>
    </div>
  );
}
