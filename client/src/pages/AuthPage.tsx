import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, BookOpen, Crown, Dices, Map, MailCheck, Swords, Users } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { keys } from '../lib/queries';
import { resetSocket } from '../lib/socket';
import { Button, Field, Input, Segmented } from '../components/ui';
import { Brand, Logo } from '../components/Logo';
import type { User } from '@shared/types';

type Mode = 'login' | 'register' | 'forgot';

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 min-h-dvh lg:grid-cols-2">
      <div className="relative hidden overflow-hidden border-r border-line lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(800px_500px_at_30%_20%,rgba(233,180,76,0.18),transparent_60%),radial-gradient(600px_400px_at_80%_90%,rgba(232,93,63,0.14),transparent_60%)]" />
        <div className="relative flex h-full flex-col justify-between p-12">
          <div className="flex items-center gap-3">
            <Logo size={40} />
            <Brand size="lg" />
          </div>
          <div>
            <h1 className="heading text-5xl font-bold leading-tight">
              Perfect lawns.<br />Perfect lies.<br /><span className="gold-text">Natural 20s.</span>
            </h1>
            <p className="mt-4 max-w-md text-lg text-muted">
              Run campaigns, build heroes and roll dice together in real time. Everything a Dungeon Master tracks, in one place.
            </p>
            <div className="mt-10 grid max-w-md gap-4">
              {[
                [Crown, 'DM command centre', 'Sessions, quests, NPCs, loot, plot threads and secrets.'],
                [Users, 'Characters that think for you', 'Guided builder with modifiers, saves and spell slots done for you.'],
                [BookOpen, 'The full SRD spell list', 'Search 339 spells and add them to your sheet in one tap.'],
                [Map, 'Battle maps with fog of war', 'Tokens, rulers and pings that everyone sees live.'],
                [Swords, 'Live initiative and combat', 'Everyone sees whose turn it is the moment it changes.'],
                [Dices, 'Fair, shared dice', 'Rolled on the server, visible to the whole party.'],
              ].map(([Icon, t, d]: any, i) => (
                <motion.div key={t} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.07 }} className="flex gap-4">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gold/10 text-gold"><Icon className="h-5 w-5" /></div>
                  <div>
                    <div className="font-semibold">{t}</div>
                    <div className="text-sm text-muted">{d}</div>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
          <p className="text-xs text-faint">Gather your party before venturing forth.</p>
        </div>
      </div>

      <div className="flex items-center justify-center p-6">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Logo size={36} />
            <Brand />
          </div>
          {children}
        </motion.div>
      </div>
    </div>
  );
}

export default function AuthPage() {
  const [mode, setMode] = useState<Mode>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [forgotDone, setForgotDone] = useState<null | { emailEnabled: boolean }>(null);
  const qc = useQueryClient();

  function go(m: Mode) {
    setMode(m);
    setError('');
    setForgotDone(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'forgot') {
        setForgotDone(await api.post<{ emailEnabled: boolean }>('/auth/forgot', { identifier: username }));
        return;
      }
      const body = mode === 'login' ? { username, password } : { username, password, displayName, email };
      const r = await api.post<{ user: User }>(`/auth/${mode}`, body);
      resetSocket();
      qc.setQueryData(keys.me, r.user);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }

  const title = { login: 'Welcome back, adventurer', register: 'Create your account', forgot: 'Forgot your password?' }[mode];
  const sub = {
    login: 'Sign in to return to your table.',
    register: 'One account for DMing and playing.',
    forgot: "Enter your username or email and we'll help you get back in.",
  }[mode];

  return (
    <AuthShell>
      {mode === 'forgot' && (
        <button type="button" onClick={() => go('login')} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
          <ArrowLeft className="h-4 w-4" /> Back to sign in
        </button>
      )}
      <h2 className="text-2xl font-bold">{title}</h2>
      <p className="mt-1 text-sm text-muted">{sub}</p>
      {mode !== 'forgot' && (
        <div className="mt-6">
          <Segmented value={mode} onChange={go} options={[{ value: 'login', label: 'Sign in' }, { value: 'register', label: 'Create account' }]} />
        </div>
      )}

      <AnimatePresence mode="wait">
        {forgotDone ? (
          <motion.div key="done" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-6 rounded-2xl border border-line bg-surface p-5">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-ok/15 text-ok"><MailCheck className="h-5 w-5" /></div>
              <div className="font-semibold">{forgotDone.emailEnabled ? 'Check your inbox' : 'Ask your site admin'}</div>
            </div>
            <p className="mt-3 text-sm text-muted">
              {forgotDone.emailEnabled ? (
                <>If an account with that name or email exists and has an email address saved, we've sent a reset link. It works for 1 hour. Check your spam folder too.</>
              ) : (
                <>Email isn't set up on this site yet. Ask whoever runs it (the admin) to open <b className="text-ink">Account → Players & admin</b> and create a reset link for you.</>
              )}
            </p>
            <Button className="mt-4 w-full justify-center" onClick={() => go('login')}>Back to sign in</Button>
          </motion.div>
        ) : (
          <motion.form key={mode} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} onSubmit={submit} className="mt-6 space-y-4">
            <Field label={mode === 'register' ? 'Username' : 'Username or email'}>
              <Input
                autoFocus
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={mode === 'register' ? 'e.g. yuki' : 'e.g. yuki or you@example.com'}
                required
              />
            </Field>
            {mode === 'register' && (
              <>
                <Field label="Display name" hint="What your party sees. You can use spaces.">
                  <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="e.g. Ahmed" />
                </Field>
                <Field label="Email" hint="Optional, but you'll need it to reset a forgotten password.">
                  <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
                </Field>
              </>
            )}
            {mode !== 'forgot' && (
              <Field label="Password">
                <Input
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
                  minLength={mode === 'register' ? 8 : undefined}
                  required
                />
              </Field>
            )}
            {mode === 'login' && (
              <div className="-mt-1 text-right">
                <button type="button" onClick={() => go('forgot')} className="text-sm font-medium text-gold hover:underline">Forgot password?</button>
              </div>
            )}
            {error && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">{error}</motion.p>}
            <Button type="submit" variant="primary" size="lg" className="w-full justify-center" loading={loading}>
              {{ login: 'Sign in', register: 'Create account', forgot: 'Send reset link' }[mode]}
            </Button>
          </motion.form>
        )}
      </AnimatePresence>
    </AuthShell>
  );
}
