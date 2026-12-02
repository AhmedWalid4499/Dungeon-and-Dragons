import { Navigate, Route, Routes, useLocation, Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut, Swords, Users, ScrollText } from 'lucide-react';
import { useMe, keys } from './lib/queries';
import { api } from './lib/api';
import { resetSocket } from './lib/socket';
import { Avatar, Button, PageLoader, cx } from './components/ui';
import { Logo } from './components/Logo';
import AuthPage from './pages/AuthPage';
import HomePage from './pages/HomePage';
import CharacterWizard from './pages/CharacterWizard';
import CharacterPage from './pages/CharacterPage';
import JoinPage from './pages/JoinPage';
import CampaignShell from './campaign/CampaignShell';

export default function App() {
  const { data: user, isLoading } = useMe();
  const location = useLocation();

  if (isLoading) return <PageLoader />;

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<AuthPage />} />
        <Route path="*" element={<Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<Navigate to={new URLSearchParams(location.search).get('next') || '/'} replace />} />
      <Route path="/c/:id/*" element={<CampaignShell />} />
      <Route element={<MainLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/characters" element={<HomePage tab="characters" />} />
        <Route path="/characters/new" element={<CharacterWizard />} />
        <Route path="/characters/:id" element={<CharacterPage />} />
        <Route path="/join/:code" element={<JoinPage />} />
        <Route path="/join" element={<JoinPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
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
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <Logo size={30} />
            <span className="heading hidden text-lg font-bold sm:block"><span className="gold-text">Questkeeper</span></span>
          </Link>
          <nav className="ml-2 flex items-center gap-1">
            <NavLink to="/" end className={navItem}><Swords className="h-4 w-4" /><span className="hidden sm:inline">Campaigns</span></NavLink>
            <NavLink to="/characters" className={navItem}><Users className="h-4 w-4" /><span className="hidden sm:inline">Characters</span></NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => navigate('/join')} className="hidden sm:inline-flex"><ScrollText className="h-4 w-4" />Join with code</Button>
            <div className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3">
              <Avatar name={user!.displayName} size={28} />
              <span className="max-w-[120px] truncate text-sm font-medium">{user!.displayName}</span>
            </div>
            <Button variant="ghost" size="icon-sm" onClick={logout} title="Sign out" aria-label="Sign out"><LogOut className="h-4 w-4" /></Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
