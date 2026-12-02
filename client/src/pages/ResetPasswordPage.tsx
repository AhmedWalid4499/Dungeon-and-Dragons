import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { api, errMsg } from '../lib/api';
import { keys } from '../lib/queries';
import { resetSocket } from '../lib/socket';
import { Button, Field, Input, Spinner } from '../components/ui';
import { AuthShell } from './AuthPage';
import type { User } from '@shared/types';

export default function ResetPasswordPage() {
  const { token = '' } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const check = useQuery({
    queryKey: ['reset', token],
    queryFn: () => api.get<{ username: string; displayName: string }>(`/auth/reset/${token}`),
    retry: false,
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (password !== confirm) return setError("The two passwords don't match.");
    setLoading(true);
    try {
      const r = await api.post<{ user: User }>('/auth/reset', { token, password });
      resetSocket();
      qc.clear();
      qc.setQueryData(keys.me, r.user);
      toast.success('Password changed. Welcome back!');
      navigate('/', { replace: true });
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell>
      {check.isLoading ? (
        <div className="grid place-items-center py-20"><Spinner className="h-6 w-6" /></div>
      ) : check.isError ? (
        <div>
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-warn/15 text-warn"><TriangleAlert className="h-6 w-6" /></div>
          <h2 className="mt-4 text-2xl font-bold">Link expired</h2>
          <p className="mt-2 text-sm text-muted">{errMsg(check.error)}</p>
          <Link to="/login"><Button className="mt-6 w-full justify-center" variant="primary">Back to sign in</Button></Link>
        </div>
      ) : (
        <>
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gold/15 text-gold"><KeyRound className="h-6 w-6" /></div>
          <h2 className="mt-4 text-2xl font-bold">Choose a new password</h2>
          <p className="mt-1 text-sm text-muted">
            For <b className="text-ink">{check.data!.displayName}</b> (@{check.data!.username}). You'll be signed out on every other device.
          </p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <input type="text" autoComplete="username" value={check.data!.username} readOnly hidden />
            <Field label="New password">
              <Input autoFocus type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" />
            </Field>
            <Field label="Type it again">
              <Input type="password" autoComplete="new-password" minLength={8} required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
            {error && <p className="rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
            <Button type="submit" variant="primary" size="lg" className="w-full justify-center" loading={loading}>Save new password</Button>
          </form>
        </>
      )}
    </AuthShell>
  );
}
