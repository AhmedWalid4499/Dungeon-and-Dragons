import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BookHeart, Lock, NotebookPen, Plus, Share2, Trash2, Users } from 'lucide-react';
import type { JournalEntry, JournalKind } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys, useRecordsOf } from '../lib/queries';
import { formatDate, timeAgo } from '../lib/format';
import { Badge, Button, Drawer, Empty, Field, Input, PageHeader, Segmented, Select, Spinner, Textarea, Toggle, confirmDialog } from '../components/ui';
import { useCampaignCtx } from './context';

type Tab = 'note' | 'diary' | 'table';

export function useJournal(campaignId: string) {
  return useQuery({ queryKey: keys.journal(campaignId), queryFn: () => api.get<{ mine: JournalEntry[]; shared: JournalEntry[] }>(`/campaigns/${campaignId}/journal`) });
}

/** Private notes, an in-character diary, and the diaries others have shared. */
export default function NotebookPage() {
  const { campaign } = useCampaignCtx();
  const [tab, setTab] = useState<Tab>('note');
  const [editing, setEditing] = useState<JournalEntry | { kind: JournalKind } | null>(null);
  const q = useJournal(campaign.id);
  const sessions = useRecordsOf(campaign.id, 'session').data ?? [];
  const sessionName = useMemo(() => {
    const m = new Map(sessions.map((s) => [s.id, [s.data.number && `Session ${s.data.number}`, s.data.title].filter(Boolean).join(': ') || 'Session']));
    return (id: string | null) => (id ? m.get(id) : undefined);
  }, [sessions]);

  const list = tab === 'table' ? q.data?.shared ?? [] : (q.data?.mine ?? []).filter((e) => e.kind === tab);
  const counts = { note: q.data?.mine.filter((e) => e.kind === 'note').length ?? 0, diary: q.data?.mine.filter((e) => e.kind === 'diary').length ?? 0, table: q.data?.shared.length ?? 0 };

  return (
    <div>
      <PageHeader icon={<NotebookPen className="h-7 w-7" />} title="Notebook"
        subtitle="Your own notes, which nobody else can read (not even the DM), and an in-character diary you can choose to share with the table."
        actions={tab !== 'table' && <Button variant="primary" onClick={() => setEditing({ kind: tab })}><Plus className="h-4 w-4" />{tab === 'note' ? 'New note' : 'New diary entry'}</Button>} />

      <div className="no-scrollbar mb-5 overflow-x-auto">
        <Segmented value={tab} onChange={setTab} options={[
          { value: 'note', label: <span className="flex items-center gap-1.5 whitespace-nowrap"><Lock className="h-3.5 w-3.5" />My notes · {counts.note}</span> },
          { value: 'diary', label: <span className="flex items-center gap-1.5 whitespace-nowrap"><BookHeart className="h-3.5 w-3.5" />My diary · {counts.diary}</span> },
          { value: 'table', label: <span className="flex items-center gap-1.5 whitespace-nowrap"><Users className="h-3.5 w-3.5" />Table diaries · {counts.table}</span> },
        ]} />
      </div>

      {q.isLoading ? (
        <div className="grid place-items-center py-16"><Spinner /></div>
      ) : !list.length ? (
        <Empty icon={tab === 'note' ? <Lock className="h-6 w-6" /> : tab === 'diary' ? <BookHeart className="h-6 w-6" /> : <Users className="h-6 w-6" />}
          title={tab === 'note' ? 'No notes yet' : tab === 'diary' ? 'Your diary is empty' : 'Nobody has shared a diary entry yet'}
          body={tab === 'note' ? 'Clues, suspicions, names you keep forgetting, shopping lists for the next town… only you can see these.'
            : tab === 'diary' ? 'Write what happened from your character’s point of view. Share an entry and the Storybook can weave it into the chapter for that session.'
              : 'When someone shares a diary entry, it shows up here.'}
          action={tab !== 'table' && <Button variant="primary" onClick={() => setEditing({ kind: tab })}><Plus className="h-4 w-4" />Write the first one</Button>} />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {list.map((e) => (
            <button key={e.id} onClick={() => (tab === 'table' ? setEditing(e) : setEditing(e))} className="card card-hover flex cursor-pointer flex-col p-4 text-left">
              <div className="flex items-start gap-2">
                <h3 className="min-w-0 flex-1 truncate font-semibold">{e.title || (e.kind === 'diary' ? 'Diary entry' : 'Untitled note')}</h3>
                {e.kind === 'diary' && (e.shared ? <Badge tone="arcane"><Share2 className="h-3 w-3" />Shared</Badge> : tab === 'diary' && <Badge tone="idle"><Lock className="h-3 w-3" />Private</Badge>)}
              </div>
              <p className="mt-0.5 text-xs text-faint">
                {tab === 'table' && <>{e.characterName || e.userName} · </>}
                {sessionName(e.sessionId) ? <>{sessionName(e.sessionId)} · </> : null}
                {timeAgo(e.updatedAt)}
              </p>
              <p className="mt-2 line-clamp-4 whitespace-pre-line text-sm text-muted">{e.body}</p>
            </button>
          ))}
        </div>
      )}

      {editing && (
        'id' in editing && tab === 'table'
          ? <ReadEntry entry={editing} session={sessionName(editing.sessionId)} onClose={() => setEditing(null)} />
          : <EntryEditor key={'id' in editing ? editing.id : 'new'} entry={editing} sessions={sessions.map((s) => ({ id: s.id, name: sessionName(s.id)! }))} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function ReadEntry({ entry, session, onClose }: { entry: JournalEntry; session?: string; onClose: () => void }) {
  return (
    <Drawer open onClose={onClose} title={entry.title || 'Diary entry'}>
      <p className="mb-4 text-xs text-faint">By {entry.characterName ? `${entry.characterName} (${entry.userName})` : entry.userName}{session ? ` · ${session}` : ''} · {formatDate(entry.createdAt)}</p>
      <div className="whitespace-pre-line font-serif text-[15px] leading-relaxed">{entry.body}</div>
    </Drawer>
  );
}

function EntryEditor({ entry, sessions, onClose }: { entry: JournalEntry | { kind: JournalKind }; sessions: { id: string; name: string }[]; onClose: () => void }) {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  const existing = 'id' in entry ? entry : null;
  const kind = entry.kind;
  const [title, setTitle] = useState(existing?.title ?? '');
  const [body, setBody] = useState(existing?.body ?? '');
  const [shared, setShared] = useState(existing?.shared ?? false);
  const [sessionId, setSessionId] = useState(existing?.sessionId ?? sessions[0]?.id ?? '');
  const done = () => { qc.invalidateQueries({ queryKey: keys.journal(campaign.id) }); onClose(); };

  const save = useMutation({
    mutationFn: () => {
      const payload = { kind, title, body, shared, sessionId: sessionId || null };
      return existing ? api.put(`/campaigns/${campaign.id}/journal/${existing.id}`, payload) : api.post(`/campaigns/${campaign.id}/journal`, payload);
    },
    onSuccess: () => { toast.success(kind === 'note' ? 'Note saved' : shared ? 'Diary entry saved and shared' : 'Diary entry saved'); done(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  async function remove() {
    if (!existing || !(await confirmDialog({ title: 'Delete this entry?', body: 'This can’t be undone.', danger: true, confirmLabel: 'Delete' }))) return;
    try { await api.del(`/campaigns/${campaign.id}/journal/${existing.id}`); toast.success('Deleted'); done(); } catch (e) { toast.error(errMsg(e)); }
  }

  return (
    <Drawer open onClose={onClose} title={existing ? (kind === 'note' ? 'Edit note' : 'Edit diary entry') : kind === 'note' ? 'New note' : 'New diary entry'}
      footer={(
        <>
          {existing && <Button variant="ghost" className="mr-auto hover:text-bad" onClick={remove}><Trash2 className="h-4 w-4" />Delete</Button>}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </>
      )}>
      <div className="space-y-4">
        <p className="flex items-start gap-2 rounded-xl bg-white/[0.03] p-3 text-xs text-muted">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {kind === 'note' ? 'Only you can read your notes. Not the other players, not the DM.' : 'Your diary stays private unless you share an entry. Shared entries can be read by everyone at the table and used in the Storybook.'}
        </p>
        <Field label="Title (optional)">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'note' ? 'Suspects in the bakery fire' : 'The night the lighthouse went dark'} maxLength={140} />
        </Field>
        {sessions.length > 0 && (
          <Field label="Which session is this about?">
            <Select value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
              <option value="">No particular session</option>
              {sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label={kind === 'note' ? 'Note' : 'Dear diary…'}>
          <Textarea className="min-h-[260px]" value={body} onChange={(e) => setBody(e.target.value)} maxLength={30_000}
            placeholder={kind === 'note' ? 'Write anything.' : 'Write in your character’s voice. What did they see, fear, want?'} />
        </Field>
        {kind === 'diary' && (
          <Toggle checked={shared} onChange={setShared} label={<span className="text-sm">Share this entry with the table</span>} />
        )}
      </div>
    </Drawer>
  );
}
