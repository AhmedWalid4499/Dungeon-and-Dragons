import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { Crown, Dices, Swords, Users } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { keys } from '../lib/queries';
import { resetSocket } from '../lib/socket';
import { Button, Field, Input, Segmented } from '../components/ui';
import { Logo } from '../components/Logo';
import type { User } from '@shared/types';

export default function AuthPage() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const qc = useQueryClient();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const r = await api.post<{ user: User }>(`/auth/${mode}`, { username, password, displayName });
      resetSocket();
      qc.setQueryData(keys.me, r.user);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="relative hidden overflow-hidden border-r border-line lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(800px_500px_at_30%_20%,rgba(233,180,76,0.18),transparent_60%),radial-gradient(600px_400px_at_80%_90%,rgba(139,124,246,0.15),transparent_60%)]" />
        <div className="relative flex h-full flex-col justify-between p-12">
          <div className="flex items-center gap-3">
            <Logo size={40} />
            <span className="heading text-2xl font-bold"><span className="gold-text">Questkeeper</span></span>
          </div>
          <div>
            <h1 className="heading text-5xl font-bold leading-tight">
              Your table,<br /><span className="gold-text">everywhere.</span>
            </h1>
            <p className="mt-4 max-w-md text-lg text-muted">
              Run campaigns, build heroes and roll dice together in real time. Everything a Dungeon Master tracks, in one place.
            </p>
            <div className="mt-10 grid max-w-md gap-4">
              {[
                [Crown, 'DM command centre', 'Sessions, quests, NPCs, loot, plot threads and secrets.'],
                [Users, 'Characters that think for you', 'Guided builder with modifiers, saves and spell slots done for you.'],
                [Swords, 'Live initiative and combat', 'Everyone sees whose turn it is the moment it changes.'],
                [Dices, 'Fair, shared dice', 'Rolled on the server, visible to the whole party.'],
              ].map(([Icon, t, d]: any, i) => (
                <motion.div key={t} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.08 }} className="flex gap-4">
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
            <span className="heading text-2xl font-bold"><span className="gold-text">Questkeeper</span></span>
          </div>
          <h2 className="text-2xl font-bold">{mode === 'login' ? 'Welcome back, adventurer' : 'Create your account'}</h2>
          <p className="mt-1 text-sm text-muted">{mode === 'login' ? 'Sign in to return to your table.' : 'One account for DMing and playing.'}</p>
          <div className="mt-6">
            <Segmented value={mode} onChange={(m) => { setMode(m); setError(''); }} options={[{ value: 'login', label: 'Sign in' }, { value: 'register', label: 'Create account' }]} />
          </div>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <Field label="Username">
              <Input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. yuki" required />
            </Field>
            {mode === 'register' && (
              <Field label="Display name" hint="What your party sees. You can use spaces.">
                <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="e.g. Ahmed" />
              </Field>
            )}
            <Field label="Password">
              <Input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" required />
            </Field>
            {error && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">{error}</motion.p>}
            <Button type="submit" variant="primary" size="lg" className="w-full justify-center" loading={loading}>
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </Button>
          </form>
        </motion.div>
      </div>
    </div>
  );
}
