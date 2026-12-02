import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, ChevronDown, Copy, KeyRound, Link2, LogOut, Mail, Search, Shield, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { api, errMsg } from '../lib/api';
import { keys, useMe } from '../lib/queries';
import { timeAgo } from '../lib/format';
import { Avatar, Badge, Button, Field, Input, Modal, PageHeader, SectionTitle, Spinner, confirmDialog } from '../components/ui';
import type { User } from '@shared/types';
import { AppSettingsCard } from '../components/AppSettings';

export default function AccountPage() {
  const { data: me } = useMe();
  if (!me) return null;
  return (
    <div className="space-y-8">
      <PageHeader icon={<UserRound className="h-6 w-6" />} title="Your account" subtitle={`Signed in as @${me.username}`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <ProfileCard me={me} />
        <PasswordCard />
        <AppSettingsCard />
      </div>
      {me.isAdmin && <AdminCard me={me} />}
      {me.isAdmin && <ErrorsCard />}
    </div>
  );
}

function ProfileCard({ me }: { me: User }) {
  const qc = useQueryClient();
  const [displayName, setDisplayName] = useState(me.displayName);
  const [email, setEmail] = useState(me.email ?? '');
  useEffect(() => {
    setDisplayName(me.displayName);
    setEmail(me.email ?? '');
  }, [me.displayName, me.email]);
  const save = useMutation({
    mutationFn: () => api.patch<{ user: User }>('/auth/me', { displayName, email }),
    onSuccess: (r) => {
      qc.setQueryData(keys.me, r.user);
      qc.invalidateQueries({ queryKey: ['campaign'] });
      toast.success('Profile saved');
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const dirty = displayName !== me.displayName || email !== (me.email ?? '');
  return (
    <form
      className="card p-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <SectionTitle icon={<UserRound className="h-4 w-4" />}>Profile</SectionTitle>
      <div className="mt-4 flex items-center gap-4">
        <Avatar name={displayName || me.username} size={56} />
        <div className="min-w-0">
          <div className="truncate text-lg font-semibold">{displayName || me.username}</div>
          <div className="text-sm text-muted">@{me.username}{me.isAdmin && <Badge tone="gold" className="ml-2">Site admin</Badge>}</div>
        </div>
      </div>
      <div className="mt-6 space-y-4">
        <Field label="Display name" hint="What your party sees.">
          <Input value={displayName} maxLength={40} onChange={(e) => setDisplayName(e.target.value)} required />
        </Field>
        <Field
          label="Email"
          hint={me.email ? 'Used only for password reset links.' : <span className="text-warn">Add an email so you can reset your password if you forget it.</span>}
        >
          <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        </Field>
      </div>
      <div className="mt-6 flex justify-end">
        <Button type="submit" variant="primary" disabled={!dirty} loading={save.isPending}><Check className="h-4 w-4" />Save profile</Button>
      </div>
    </form>
  );
}

function PasswordCard() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const change = useMutation({
    mutationFn: () => api.post('/auth/password', { current, next }),
    onSuccess: () => {
      toast.success('Password changed. Other devices have been signed out.');
      setCurrent('');
      setNext('');
      setConfirm('');
    },
    onError: (e) => setError(errMsg(e)),
  });
  const everywhere = useMutation({
    mutationFn: () => api.post('/auth/signout-everywhere'),
    onSuccess: () => toast.success('Signed out of every other device.'),
    onError: (e) => toast.error(errMsg(e)),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (next !== confirm) return setError("The new passwords don't match.");
    change.mutate();
  }
  return (
    <div className="card p-6">
      <SectionTitle icon={<KeyRound className="h-4 w-4" />}>Password & security</SectionTitle>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <Field label="Current password">
          <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="New password">
            <Input type="password" autoComplete="new-password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} placeholder="8+ characters" required />
          </Field>
          <Field label="Confirm new password">
            <Input type="password" autoComplete="new-password" minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </Field>
        </div>
        {error && <p className="rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={everywhere.isPending}
            onClick={async () => {
              if (await confirmDialog({ title: 'Sign out everywhere else?', body: 'Every other phone, tablet or computer will need to sign in again.', confirmLabel: 'Sign them out' }))
                everywhere.mutate();
            }}
          >
            <LogOut className="h-4 w-4" />Sign out other devices
          </Button>
          <Button type="submit" variant="primary" loading={change.isPending}>Change password</Button>
        </div>
      </form>
    </div>
  );
}

interface AdminUser {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  isAdmin: boolean;
  createdAt: string;
  campaigns: number;
  characters: number;
}

function AdminCard({ me }: { me: User }) {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [link, setLink] = useState<{ user: AdminUser; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const users = useQuery({ queryKey: ['admin-users'], queryFn: () => api.get<AdminUser[]>('/admin/users') });
  const config = useQuery({ queryKey: ['auth-config'], queryFn: () => api.get<{ emailEnabled: boolean }>('/auth/config') });
  const makeLink = useMutation({
    mutationFn: (u: AdminUser) => api.post<{ url: string }>(`/admin/users/${u.id}/reset-link`).then((r) => ({ user: u, url: r.url })),
    onSuccess: (r) => {
      setCopied(false);
      setLink(r);
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const setAdmin = useMutation({
    mutationFn: (v: { id: string; isAdmin: boolean }) => api.patch(`/admin/users/${v.id}`, { isAdmin: v.isAdmin }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-users'] }),
    onError: (e) => toast.error(errMsg(e)),
  });
  const list = (users.data ?? []).filter((u) => `${u.username} ${u.displayName} ${u.email ?? ''}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="card p-6">
      <SectionTitle
        icon={<Shield className="h-4 w-4" />}
        action={<Badge tone={config.data?.emailEnabled ? 'ok' : 'warn'} dot>{config.data?.emailEnabled ? 'Reset emails on' : 'Reset emails off'}</Badge>}
      >
        Players & admin
      </SectionTitle>
      <p className="mt-2 text-sm text-muted">
        Everyone with an account on this site. If someone forgets their password
        {config.data?.emailEnabled ? ' and has no email saved' : ''}, create a reset link and send it to them privately (it works once, for 1 hour).
      </p>
      <div className="relative mt-4 max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
        <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players" />
      </div>
      {users.isLoading ? (
        <div className="grid place-items-center py-10"><Spinner /></div>
      ) : (
        <div className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line">
          {list.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center gap-3 bg-surface px-4 py-3">
              <Avatar name={u.displayName} size={36} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{u.displayName}</span>
                  <span className="text-sm text-faint">@{u.username}</span>
                  {u.isAdmin && <Badge tone="gold">Admin</Badge>}
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
                  <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" />{u.email || 'no email'}</span>
                  <span>{u.campaigns} campaign{u.campaigns === 1 ? '' : 's'}</span>
                  <span>{u.characters} character{u.characters === 1 ? '' : 's'}</span>
                  <span>joined {timeAgo(u.createdAt)}</span>
                </div>
              </div>
              <div className="flex gap-2">
                {u.id !== me.id && (
                  <Button
                    size="sm"
                    variant="ghost"
                    title={u.isAdmin ? 'Remove admin' : 'Make admin'}
                    onClick={async () => {
                      const ok = await confirmDialog({
                        title: u.isAdmin ? `Remove ${u.displayName} as admin?` : `Make ${u.displayName} an admin?`,
                        body: u.isAdmin ? undefined : 'Admins can see every account and create password reset links.',
                        confirmLabel: u.isAdmin ? 'Remove admin' : 'Make admin',
                      });
                      if (ok) setAdmin.mutate({ id: u.id, isAdmin: !u.isAdmin });
                    }}
                  >
                    <ShieldCheck className="h-4 w-4" />
                  </Button>
                )}
                <Button size="sm" loading={makeLink.isPending && makeLink.variables?.id === u.id} onClick={() => makeLink.mutate(u)}>
                  <Link2 className="h-4 w-4" />Reset link
                </Button>
              </div>
            </div>
          ))}
          {!list.length && <div className="px-4 py-6 text-center text-sm text-muted">No players match.</div>}
        </div>
      )}

      <Modal open={!!link} onClose={() => setLink(null)} title={`Reset link for ${link?.user.displayName ?? ''}`}>
        <p className="text-sm text-muted">Send this to <b className="text-ink">{link?.user.displayName}</b> in a private message. It works once and expires in 1 hour.</p>
        <div className="mt-4 flex gap-2">
          <Input readOnly value={link?.url ?? ''} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
          <Button
            variant="primary"
            onClick={async () => {
              await navigator.clipboard?.writeText(link!.url).catch(() => {});
              setCopied(true);
              toast.success('Link copied');
            }}
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

interface SiteError { id: string; source: 'server' | 'client'; message: string; stack: string; path: string; count: number; firstSeen: number; lastSeen: number }

function ErrorsCard() {
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const errors = useQuery({ queryKey: ['admin-errors'], queryFn: () => api.get<SiteError[]>('/admin/errors'), refetchInterval: 60_000 });
  const clear = useMutation({
    mutationFn: (id?: string) => api.del(`/admin/errors${id ? `?id=${encodeURIComponent(id)}` : ''}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-errors'] }),
    onError: (e) => toast.error(errMsg(e)),
  });
  const list = errors.data ?? [];
  return (
    <div id="errors" className="card scroll-mt-24 p-5">
      <div className="mb-3 flex items-center gap-2">
        <SectionTitle><span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-warn" />Site errors</span></SectionTitle>
        {list.length > 0 && <Button size="sm" variant="ghost" className="ml-auto" onClick={() => clear.mutate(undefined)}><Trash2 className="h-4 w-4" />Clear all</Button>}
      </div>
      <p className="mb-3 text-sm text-muted">Crashes on the server or in players' browsers land here, and admins with an email address get an alert (at most one per error every 6 hours).</p>
      {errors.isLoading ? <Spinner /> : list.length === 0 ? (
        <p className="rounded-xl border border-ok/25 bg-ok/[0.06] p-3 text-sm text-ok">All quiet. No errors recorded. ✨</p>
      ) : (
        <div className="space-y-2">
          {list.map((e) => (
            <div key={e.id} className="rounded-xl border border-line bg-surface-2/60">
              <button className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id}>
                <Badge tone={e.source === 'server' ? 'bad' : 'warn'}>{e.source}</Badge>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{e.message}</span>
                  <span className="block truncate text-xs text-faint">{e.path || 'unknown page'} · {e.count}× · last {timeAgo(new Date(e.lastSeen).toISOString())}</span>
                </span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-faint transition ${open === e.id ? 'rotate-180' : ''}`} />
              </button>
              {open === e.id && (
                <div className="border-t border-line p-3">
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-[11px] text-muted">{e.stack || 'No stack trace.'}</pre>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-xs text-faint">First seen {timeAgo(new Date(e.firstSeen).toISOString())}</span>
                    <Button size="sm" variant="ghost" className="ml-auto" onClick={() => clear.mutate(e.id)}><Check className="h-4 w-4" />Mark fixed</Button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
