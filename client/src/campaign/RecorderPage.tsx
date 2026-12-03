import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, FileAudio, FileText, Mic, Save, ScrollText, Square, Trash2, Wand2 } from 'lucide-react';
import type { CampaignRecord, RecordingInfo } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys, useRecordsOf } from '../lib/queries';
import { useRecordings } from '../lib/story';
import { formatDateTime } from '../lib/format';
import { canRecord, startRecording, stopRecording, useRecorder } from '../lib/recorder';
import { AiSetup, useAiStatus } from '../components/AiSetup';
import { Badge, Button, Drawer, Empty, Field, Input, PageHeader, Select, Spinner, Textarea, confirmDialog, cx } from '../components/ui';
import { useCampaignCtx } from './context';
import { clock, useTick } from './RecordingBadge';

const sessionLabel = (r: CampaignRecord) => [r.data.number && `Session ${r.data.number}`, r.data.title].filter(Boolean).join(': ') || 'Untitled session';

export default function RecorderPage() {
  const { campaign } = useCampaignCtx();
  const ai = useAiStatus();
  const list = useRecordings(campaign.id);
  const sessions = useRecordsOf(campaign.id, 'session').data ?? [];
  const sorted = useMemo(() => [...sessions].sort((a, b) => (Number(b.data.number) || 0) - (Number(a.data.number) || 0)), [sessions]);
  const [open, setOpen] = useState<RecordingInfo | null>(null);

  return (
    <div>
      <PageHeader icon={<Mic className="h-7 w-7" />} title="Session recorder"
        subtitle="Put your phone or laptop in the middle of the table and press record. The conversation is turned into text as you play, and afterwards the AI writes the session log for you." />
      {ai.data && !ai.data.openai && <AiSetup what="session recording" needs="openai" />}
      <Controls disabled={!ai.data?.openai} sessions={sorted} />

      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wider text-muted">Recordings</h2>
      {list.isLoading ? (
        <div className="grid place-items-center py-10"><Spinner /></div>
      ) : !list.data?.length ? (
        <Empty icon={<FileAudio className="h-6 w-6" />} title="No recordings yet" body="Your recordings and their transcripts will show up here." />
      ) : (
        <div className="space-y-2">
          {list.data.map((r) => {
            const linked = sessions.find((s) => s.id === r.sessionId);
            return (
              <button key={r.id} onClick={() => setOpen(r)} className="card card-hover flex w-full cursor-pointer flex-wrap items-center gap-3 p-4 text-left">
                <FileText className="h-5 w-5 shrink-0 text-gold" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{formatDateTime(r.createdAt)}</span>
                  <span className="block text-xs text-faint">{clock(r.seconds)} recorded · {r.words.toLocaleString()} words{linked ? ` · ${sessionLabel(linked)}` : ''}</span>
                </span>
                {r.status === 'recording' ? <Badge tone="bad">Recording</Badge> : linked ? <Badge tone="ok">In the session log</Badge> : <Badge tone="idle">Not used yet</Badge>}
              </button>
            );
          })}
        </div>
      )}
      {open && <RecordingDrawer key={open.id} info={open} sessions={sorted} aiOn={!!ai.data?.enabled} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Controls({ disabled, sessions }: { disabled: boolean; sessions: CampaignRecord[] }) {
  const { campaign } = useCampaignCtx();
  const rec = useRecorder();
  const qc = useQueryClient();
  const live = useRecordings(campaign.id).data?.find((r) => r.status === 'recording');
  const [sessionId, setSessionId] = useState('');
  useTick(rec.status === 'recording');
  const elsewhere = live && rec.recordingId !== live.id;
  const here = rec.campaignId === campaign.id && rec.status !== 'idle';

  async function start() {
    await startRecording(campaign.id, sessionId || undefined);
    qc.invalidateQueries({ queryKey: keys.recordings(campaign.id) });
  }

  if (!canRecord()) {
    return <div className="card p-5 text-sm text-muted">This browser can’t record audio. Try Chrome, Edge, Firefox or Safari on a phone or computer.</div>;
  }
  return (
    <div className={cx('card p-5', disabled && 'pointer-events-none opacity-50')}>
      {here ? (
        <div className="flex flex-col items-center gap-3 py-2 text-center">
          <span className="relative flex h-4 w-4"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-bad opacity-75" /><span className="relative inline-flex h-4 w-4 rounded-full bg-bad" /></span>
          <p className="text-4xl font-bold tabular-nums">{clock(rec.startedAt ? (Date.now() - rec.startedAt) / 1000 : 0)}</p>
          <p className="text-sm text-muted">{rec.status === 'stopping' ? 'Finishing the last piece…' : `About ${rec.words.toLocaleString()} words turned into text so far. Text arrives every few minutes.`}</p>
          {rec.error && <p className="flex items-center gap-1.5 text-xs text-warn"><AlertTriangle className="h-3.5 w-3.5" />{rec.error} (retrying)</p>}
          <Button variant="danger" size="lg" loading={rec.status === 'stopping'} onClick={stopRecording}><Square className="h-4 w-4" />Stop recording</Button>
          <p className="max-w-md text-xs text-faint">Keep this tab open and the screen on. You can move around the site while it records.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {elsewhere && (
            <p className="flex items-start gap-2 rounded-xl bg-warn/10 p-3 text-sm text-warn">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />A recording is already running from another device or tab. Stop it there, or open it below.
            </p>
          )}
          {sessions.length > 0 && (
            <Field label="Which session is this? (optional)">
              <Select value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
                <option value="">Decide later</option>
                {sessions.map((s) => <option key={s.id} value={s.id}>{sessionLabel(s)}</option>)}
              </Select>
            </Field>
          )}
          <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
            <li>Tell your players before you start. Everyone sees a red “Recording” badge and a note in the chat.</li>
            <li>Only the text is kept. The audio is sent to OpenAI to be turned into text and then thrown away.</li>
            <li>It costs roughly 30 to 40 US cents per hour of play, billed to your OpenAI account.</li>
          </ul>
          {rec.error && <p className="text-sm text-bad">{rec.error}</p>}
          <Button variant="primary" size="lg" loading={rec.status === 'starting'} disabled={!!elsewhere} onClick={start}><Mic className="h-4 w-4" />Start recording</Button>
        </div>
      )}
    </div>
  );
}

type Notes = { title: string; location: string; summary: string; keyEvents: string; npcsMet: string; loot: string; cliffhanger: string; xp: string };
const NOTE_FIELDS: [keyof Notes, string, boolean][] = [
  ['title', 'Session title', false], ['location', 'Location at end', false], ['summary', 'What happened', true], ['keyEvents', 'Key events / decisions', true],
  ['npcsMet', 'NPCs met', false], ['loot', 'Loot gained', false], ['cliffhanger', 'Cliffhanger / next hook', true], ['xp', 'XP or milestone', false],
];

function RecordingDrawer({ info, sessions, aiOn, onClose }: { info: RecordingInfo; sessions: CampaignRecord[]; aiOn: boolean; onClose: () => void }) {
  const { campaign, base } = useCampaignCtx();
  const navigate = useNavigate();
  const rec = useRecorder();
  const qc = useQueryClient();
  const full = useQuery({ queryKey: ['recording', info.id], queryFn: () => api.get<RecordingInfo & { transcript: string }>(`/campaigns/${campaign.id}/recordings/${info.id}`) });
  const [transcript, setTranscript] = useState<string | null>(null);
  const [notes, setNotes] = useState<Notes | null>(null);
  const [target, setTarget] = useState(info.sessionId ?? '');
  const refresh = () => { qc.invalidateQueries({ queryKey: keys.recordings(campaign.id) }); qc.invalidateQueries({ queryKey: ['recording', info.id] }); };
  const text = transcript ?? full.data?.transcript ?? '';

  const write = useMutation({
    mutationFn: () => api.post<{ notes: Notes }>(`/campaigns/${campaign.id}/recordings/${info.id}/notes`),
    onSuccess: (r) => setNotes(r.notes),
    onError: (e) => toast.error(errMsg(e)),
  });
  const saveTranscript = useMutation({
    mutationFn: () => api.patch(`/campaigns/${campaign.id}/recordings/${info.id}`, { transcript: text, sessionId: info.sessionId }),
    onSuccess: () => { refresh(); setTranscript(null); toast.success('Transcript saved'); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const saveNotes = useMutation({
    mutationFn: async () => {
      const clean = Object.fromEntries(Object.entries(notes!).filter(([, v]) => String(v).trim()));
      let sessionId = target;
      if (target) {
        // Fill in the gaps of an existing session; never overwrite what the DM already wrote.
        const cur = sessions.find((s) => s.id === target)!;
        const patch: Record<string, string> = {};
        for (const [k, v] of Object.entries(clean)) {
          const old = String(cur.data[k] ?? '').trim();
          if (!old) patch[k] = v;
          else if (['summary', 'keyEvents'].includes(k) && !old.includes(v.slice(0, 40))) patch[k] = `${old}\n\n${v}`;
        }
        await api.patch(`/campaigns/${campaign.id}/records/${target}`, { data: patch });
      } else {
        const num = sessions.reduce((n, s) => Math.max(n, Number(s.data.number) || 0), 0) + 1;
        const r = await api.post<CampaignRecord>(`/campaigns/${campaign.id}/records`, { kind: 'session', data: { number: num, date: info.createdAt.slice(0, 10), revealed: true, ...clean } });
        sessionId = r.id;
      }
      await api.patch(`/campaigns/${campaign.id}/recordings/${info.id}`, { sessionId });
    },
    onSuccess: () => {
      refresh();
      qc.invalidateQueries({ queryKey: keys.records(campaign.id) });
      toast.success(target ? 'Added to the session log' : 'New session added to the log', { action: { label: 'Open log', onClick: () => navigate(`${base}/sessions`) } });
      setNotes(null);
      onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const stuck = info.status === 'recording' && rec.recordingId !== info.id;
  async function markStopped() {
    try { await api.post(`/campaigns/${campaign.id}/recordings/${info.id}/stop`); refresh(); onClose(); } catch (e) { toast.error(errMsg(e)); }
  }
  async function remove() {
    if (!(await confirmDialog({ title: 'Delete this recording?', body: 'The transcript will be gone for good. Session notes already written stay.', danger: true, confirmLabel: 'Delete' }))) return;
    try { await api.del(`/campaigns/${campaign.id}/recordings/${info.id}`); refresh(); onClose(); } catch (e) { toast.error(errMsg(e)); }
  }

  return (
    <Drawer open onClose={onClose} width="sm:max-w-2xl" title={`Recording · ${formatDateTime(info.createdAt)}`}
      footer={!notes ? (
        <>
          <Button variant="ghost" size="icon" className="mr-auto hover:text-bad" onClick={remove} aria-label="Delete recording" title="Delete recording"><Trash2 className="h-4 w-4" /></Button>
          {stuck && <Button onClick={markStopped} title="Use this if the recording device was closed or lost connection"><Square className="h-4 w-4" />Mark as stopped</Button>}
          {transcript !== null && <Button loading={saveTranscript.isPending} onClick={() => saveTranscript.mutate()}><Save className="h-4 w-4" />Save transcript</Button>}
          <Button variant="primary" loading={write.isPending} disabled={!aiOn || info.status === 'recording' || info.words < 40} onClick={() => write.mutate()}><Wand2 className="h-4 w-4" />Write session notes</Button>
        </>
      ) : (
        <>
          <Button variant="ghost" onClick={() => setNotes(null)}>Back</Button>
          <Button variant="primary" loading={saveNotes.isPending} onClick={() => saveNotes.mutate()}><ScrollText className="h-4 w-4" />{target ? 'Add to that session' : 'Add as a new session'}</Button>
        </>
      )}>
      {notes ? (
        <div className="space-y-4">
          <p className="text-sm text-muted">Here’s what the AI took from the recording. Check it, change anything, then add it to the session log.</p>
          <Field label="Put it in">
            <Select value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">A new session entry</option>
              {sessions.map((s) => <option key={s.id} value={s.id}>{sessionLabel(s)} (fills in empty parts)</option>)}
            </Select>
          </Field>
          {NOTE_FIELDS.map(([k, label, long]) => (
            <Field key={k} label={label}>
              {long ? <Textarea className="min-h-[110px]" value={notes[k]} onChange={(e) => setNotes({ ...notes, [k]: e.target.value })} />
                : <Input value={notes[k]} onChange={(e) => setNotes({ ...notes, [k]: e.target.value })} />}
            </Field>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-faint">{clock(info.seconds)} recorded · {info.words.toLocaleString()} words. Automatic transcripts make mistakes; you can fix them here before writing notes.</p>
          {write.isPending && <p className="text-sm text-muted">Reading the whole session and writing notes… this can take a minute or two.</p>}
          {full.isLoading ? <div className="grid place-items-center py-10"><Spinner /></div> : (
            <Textarea className="min-h-[55dvh] text-sm leading-relaxed" value={text} onChange={(e) => setTranscript(e.target.value)} placeholder={info.status === 'recording' ? 'The first text arrives a few minutes after you start.' : 'Nothing was heard in this recording.'} />
          )}
        </div>
      )}
    </Drawer>
  );
}
