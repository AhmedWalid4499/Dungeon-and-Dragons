import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeft, BookOpenText, Drama, Lock, Mail, Pause, Play, Plus, Send, Trash2, Users, Volume2,
} from 'lucide-react';
import type { Chapter, Scene, ScenePost } from '@shared/types';
import { VOICES } from '@shared/voices';
import { api, errMsg } from '../lib/api';
import { keys, useRecordsOf } from '../lib/queries';
import { timeAgo } from '../lib/format';
import { playClip, recallSpeaker, rememberSpeaker, stopClip, usePlayingClip, useVoiceStatus } from '../lib/voice';
import { voiceFromRecord } from '../components/VoiceComposer';
import { useAiStatus } from '../components/AiSetup';
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Segmented, Select, Spinner, Textarea, Toggle, confirmDialog, cx } from '../components/ui';
import { useCampaignCtx } from './context';

const useScenes = (id: string) => useQuery({ queryKey: keys.scenes(id), queryFn: () => api.get<Scene[]>(`/campaigns/${id}/scenes`) });

export default function ScenesPage() {
  const { sceneId } = useParams();
  return sceneId ? <SceneView sceneId={sceneId} /> : <SceneList />;
}

function useWho() {
  const { campaign } = useCampaignCtx();
  return (s: Scene) => {
    if (s.participants === 'all') return 'Everyone';
    const names = s.participants.map((u) => campaign.members.find((m) => m.userId === u)).filter(Boolean).map((m) => m!.character?.name || m!.displayName);
    return names.length ? `${names.join(', ')} + DM` : 'Just the DM';
  };
}

function SceneList() {
  const { campaign, isDm, base } = useCampaignCtx();
  const scenes = useScenes(campaign.id);
  const [making, setMaking] = useState(false);
  const who = useWho();
  const list = scenes.data ?? [];
  const open = list.filter((s) => s.status === 'open');
  const closed = list.filter((s) => s.status === 'closed');

  const row = (s: Scene) => (
    <Link key={s.id} to={`${base}/scenes/${s.id}`} className="card card-hover flex items-start gap-3 p-4">
      <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gold/10 text-gold">{s.kind === 'letter' ? <Mail className="h-4 w-4" /> : <Drama className="h-4 w-4" />}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate font-semibold">{s.title}</span>
          {s.participants !== 'all' && <Lock className="h-3.5 w-3.5 shrink-0 text-whisper" aria-label="Private" />}
        </span>
        <span className="block truncate text-xs text-muted">{who(s)} · {s.postCount} {s.postCount === 1 ? 'line' : 'lines'} · {timeAgo(s.updatedAt)}</span>
        {s.lastPost && <span className="mt-1 block truncate text-sm text-ink/80"><span className="font-medium text-gold-soft">{s.lastPost.speaker || 'Someone'}:</span> {s.lastPost.body}</span>}
      </span>
    </Link>
  );

  return (
    <div>
      <PageHeader icon={<Drama className="h-7 w-7" />} title="Between sessions"
        subtitle={isDm
          ? 'Play out letters, shopping trips and secret meetings in writing between game nights. Speak as your NPCs (with an AI voice if you like). Scenes can become Storybook chapters.'
          : 'Letters, errands and secret meetings that happen between game nights. Write what your character says and does; the DM answers as the NPCs.'}
        actions={<Button variant="primary" onClick={() => setMaking(true)}><Plus className="h-4 w-4" />New scene</Button>} />
      {scenes.isLoading ? <div className="grid place-items-center py-16"><Spinner /></div>
        : !list.length ? (
          <Empty icon={<Drama className="h-6 w-6" />} title="No scenes yet"
            body={isDm ? 'Try a letter from an NPC, a dress fitting, or a secret meeting with just one player.' : 'Start one: visit a shop, write a letter home, or ask the DM for a private word.'}
            action={<Button variant="primary" onClick={() => setMaking(true)}><Plus className="h-4 w-4" />New scene</Button>} />
        ) : (
          <div className="space-y-6">
            {open.length > 0 && <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">{open.map(row)}</div>}
            {closed.length > 0 && (
              <div>
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Finished</h2>
                <div className="grid grid-cols-1 gap-3 opacity-80 lg:grid-cols-2">{closed.map(row)}</div>
              </div>
            )}
          </div>
        )}
      {making && <NewScene onClose={() => setMaking(false)} />}
    </div>
  );
}

function NewScene({ onClose }: { onClose: () => void }) {
  const { campaign, me, isDm, base } = useCampaignCtx();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const sessions = (useRecordsOf(campaign.id, 'session').data ?? []).slice().sort((a, b) => (Number(b.data.number) || 0) - (Number(a.data.number) || 0));
  const players = campaign.members.filter((m) => m.role === 'player');
  const [kind, setKind] = useState<'scene' | 'letter'>('scene');
  const [title, setTitle] = useState('');
  const [setting, setSetting] = useState('');
  const [everyone, setEveryone] = useState(isDm);
  const [picked, setPicked] = useState<string[]>(isDm ? [] : [me.id]);
  const [sessionId, setSessionId] = useState(sessions[0]?.id ?? '');
  const make = useMutation({
    mutationFn: () => api.post<Scene>(`/campaigns/${campaign.id}/scenes`, { kind, title, setting, participants: everyone ? 'all' : picked, sessionId: sessionId || null }),
    onSuccess: (s) => { qc.invalidateQueries({ queryKey: keys.scenes(campaign.id) }); onClose(); navigate(`${base}/scenes/${s.id}`); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Modal open onClose={onClose} title="New scene"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => make.mutate()} disabled={!title.trim() || make.isPending}>{make.isPending ? <Spinner className="h-4 w-4" /> : null}Start</Button></>}>
      <div className="space-y-4">
        <Segmented value={kind} onChange={setKind} options={[{ value: 'scene', label: <><Drama className="h-4 w-4" />A scene</> }, { value: 'letter', label: <><Mail className="h-4 w-4" />Letters</> }]} />
        <Field label="What is it called?"><Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoFocus
          placeholder={kind === 'letter' ? 'e.g. A letter from Aunt Lavinia' : 'e.g. Dress fitting at Madame Orla’s'} /></Field>
        <Field label="Set the scene (optional)"><Textarea value={setting} onChange={(e) => setSetting(e.target.value)} maxLength={1500} rows={3}
          placeholder={kind === 'letter' ? 'Who is writing to whom, and why?' : 'Where are we, who is there, what is going on?'} /></Field>
        <div>
          <span className="label">Who is in it?</span>
          <Toggle checked={everyone} onChange={setEveryone} label="The whole party" />
          {!everyone && (
            <div className="mt-2 flex flex-wrap gap-2">
              {players.map((p) => {
                const on = picked.includes(p.userId);
                return (
                  <button key={p.userId} onClick={() => setPicked((x) => (on ? x.filter((y) => y !== p.userId) : [...x, p.userId]))} aria-pressed={on}
                    disabled={!isDm && p.userId === me.id}
                    className={cx('cursor-pointer rounded-full border px-3 py-1.5 text-sm transition touch:py-2', on ? 'border-whisper/50 bg-whisper/15 text-ink' : 'border-line text-muted hover:text-ink')}>
                    {p.character?.name || p.displayName}{p.userId === me.id ? ' (you)' : ''}
                  </button>
                );
              })}
              <p className="w-full text-xs text-muted">Private: only these people {isDm ? 'and you' : 'and the DM'} can read it.</p>
            </div>
          )}
        </div>
        {sessions.length > 0 && (
          <Field label="Happens after" hint="Used to place it in the Storybook.">
            <Select value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
              <option value="">Not linked to a session</option>
              {sessions.map((s) => <option key={s.id} value={s.id}>Session {s.data.number ?? '?'}{s.data.title ? `: ${s.data.title}` : ''}</option>)}
            </Select>
          </Field>
        )}
      </div>
    </Modal>
  );
}

function SceneView({ sceneId }: { sceneId: string }) {
  const { campaign, me, isDm, base } = useCampaignCtx();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const ai = useAiStatus();
  const who = useWho();
  const q = useQuery({ queryKey: keys.scene(campaign.id, sceneId), queryFn: () => api.get<{ scene: Scene; posts: ScenePost[] }>(`/campaigns/${campaign.id}/scenes/${sceneId}`), retry: false });
  const bottom = useRef<HTMLDivElement>(null);
  const posts = q.data?.posts ?? [];
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [posts.length]);

  if (q.isLoading) return <div className="grid place-items-center py-16"><Spinner /></div>;
  if (!q.data) return <Empty icon={<Drama className="h-6 w-6" />} title="Scene not found" body="It may have been deleted, or it is private." action={<Link to={`${base}/scenes`}><Button>Back to scenes</Button></Link>} />;
  const s = q.data.scene;
  const manage = isDm || s.createdBy === me.id;
  const setStatus = async (status: 'open' | 'closed') => {
    try { await api.patch(`/campaigns/${campaign.id}/scenes/${s.id}`, { status }); qc.invalidateQueries({ queryKey: keys.scene(campaign.id, s.id) }); qc.invalidateQueries({ queryKey: keys.scenes(campaign.id) }); }
    catch (e) { toast.error(errMsg(e)); }
  };
  const remove = async () => {
    if (!(await confirmDialog({ title: `Delete “${s.title}”?`, body: 'Everything written in it will be gone.', confirmLabel: 'Delete scene', danger: true }))) return;
    try { await api.del(`/campaigns/${campaign.id}/scenes/${s.id}`); qc.invalidateQueries({ queryKey: keys.scenes(campaign.id) }); navigate(`${base}/scenes`); }
    catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <div className="flex flex-col">
      <Link to={`${base}/scenes`} className="mb-3 inline-flex min-h-11 items-center gap-1.5 self-start text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" />All scenes</Link>
      <div className="card mb-4 p-5">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gold/10 text-gold">{s.kind === 'letter' ? <Mail className="h-5 w-5" /> : <Drama className="h-5 w-5" />}</span>
          <div className="min-w-0 flex-1">
            <h1 className="heading text-xl font-bold">{s.title}</h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
              {s.participants !== 'all' ? <span className="inline-flex items-center gap-1 text-whisper"><Lock className="h-3 w-3" />{who(s)}</span> : <span className="inline-flex items-center gap-1"><Users className="h-3 w-3" />Everyone</span>}
              {s.status === 'closed' && <Badge tone="idle">Finished</Badge>}
            </p>
          </div>
          {manage && <Button variant="ghost" size="icon-sm" onClick={remove} aria-label="Delete scene"><Trash2 className="h-4 w-4" /></Button>}
        </div>
        {s.setting && <p className="mt-3 whitespace-pre-line text-sm italic text-ink/80">{s.setting}</p>}
        {manage && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" variant="subtle" onClick={() => setStatus(s.status === 'open' ? 'closed' : 'open')}>{s.status === 'open' ? 'End scene' : 'Reopen'}</Button>
            {isDm && ai.data?.enabled && <ToChapter scene={s} lines={posts.length} />}
          </div>
        )}
      </div>

      <div className="space-y-3">
        {!posts.length && <p className="py-6 text-center text-sm text-muted">{isDm ? 'Open the scene: describe the moment or speak as an NPC.' : 'Nothing yet. Say what your character does.'}</p>}
        {posts.map((p) => <PostRow key={p.id} post={p} scene={s} mine={p.userId === me.id} />)}
        <div ref={bottom} />
      </div>
      {(s.status === 'open' || isDm) && <Composer scene={s} />}
    </div>
  );
}

function PostRow({ post, scene, mine }: { post: ScenePost; scene: Scene; mine: boolean }) {
  const { campaign, isDm } = useCampaignCtx();
  const qc = useQueryClient();
  const playing = usePlayingClip();
  const url = `/api/campaigns/${campaign.id}/scenes/${scene.id}/posts/${post.id}/audio`;
  const remove = async () => {
    if (!(await confirmDialog({ title: 'Delete this line?', confirmLabel: 'Delete', danger: true }))) return;
    try { await api.del(`/campaigns/${campaign.id}/scenes/${scene.id}/posts/${post.id}`); qc.invalidateQueries({ queryKey: keys.scene(campaign.id, scene.id) }); }
    catch (e) { toast.error(errMsg(e)); }
  };
  const narrator = !post.speaker;
  return (
    <div className={cx('rounded-2xl border p-4', post.npc ? 'border-gold/30 bg-gold/[0.05]' : narrator ? 'border-dashed border-line bg-transparent' : mine ? 'border-arcane/30 bg-arcane/[0.05]' : 'border-line bg-surface-2/60')}>
      <div className="mb-1 flex items-center gap-2">
        <span className={cx('truncate text-sm font-semibold', post.npc ? 'text-gold' : 'text-ink')}>{post.speaker || (scene.kind === 'letter' ? 'Note' : 'Narration')}</span>
        {post.npc && <span className="text-[10px] font-semibold uppercase text-faint">NPC</span>}
        {!post.npc && post.speaker && <span className="truncate text-[11px] text-faint">{post.userName}</span>}
        <span className="ml-auto shrink-0 text-[10px] text-faint">{timeAgo(post.createdAt)}</span>
        {(mine || isDm) && <button onClick={remove} className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-faint hover:text-bad" aria-label="Delete line"><Trash2 className="h-3.5 w-3.5" /></button>}
      </div>
      <p className={cx('whitespace-pre-wrap break-words leading-relaxed', scene.kind === 'letter' ? 'font-serif text-[15px]' : 'text-sm', narrator && 'italic text-ink/80')}>{post.body}</p>
      {post.hasAudio && (
        <button onClick={() => (playing === url ? stopClip() : playClip(url))}
          className="mt-2 inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-gold/40 px-3 text-xs font-semibold text-gold hover:bg-gold/10">
          {playing === url ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}{playing === url ? 'Stop' : 'Listen'}
        </button>
      )}
    </div>
  );
}

function Composer({ scene }: { scene: Scene }) {
  const { campaign, me, isDm } = useCampaignCtx();
  const qc = useQueryClient();
  const voiceOn = !!useVoiceStatus().data?.enabled;
  const npcs = useRecordsOf(campaign.id, 'npc').data ?? [];
  const npcNames = useMemo(() => npcs.map((n) => String(n.data.name ?? '')).filter(Boolean).sort(), [npcs]);
  const mine = campaign.members.find((m) => m.userId === me.id);
  const [text, setText] = useState('');
  const [as, setAs] = useState(''); // DM: '' = narration, else an NPC name
  const [useVoice, setUseVoice] = useState(false);
  const [voice, setVoice] = useState('cedar');
  const [style, setStyle] = useState('');
  const pickAs = (name: string) => {
    setAs(name);
    const npc = npcs.find((n) => String(n.data.name ?? '').toLowerCase() === name.toLowerCase());
    const r = recallSpeaker(name);
    const v = voiceFromRecord(npc?.data.aiVoice) || r?.voice;
    if (v) setVoice(v);
    setStyle(r?.style || String(npc?.data.voice ?? ''));
  };
  const send = useMutation({
    mutationFn: () => api.post<ScenePost>(`/campaigns/${campaign.id}/scenes/${scene.id}/posts`, {
      body: text.trim(), speaker: isDm ? as.trim() : mine?.character?.name ?? '', npc: isDm && !!as.trim(),
      ...(isDm && useVoice && voiceOn && as.trim() ? { voice, style } : {}),
    }),
    onSuccess: (p) => {
      if (isDm && useVoice && as.trim()) rememberSpeaker(as.trim(), voice, style);
      setText('');
      qc.setQueryData<{ scene: Scene; posts: ScenePost[] }>(keys.scene(campaign.id, scene.id), (old) => (old && !old.posts.some((x) => x.id === p.id) ? { ...old, posts: [...old.posts, p] } : old));
      qc.invalidateQueries({ queryKey: keys.scenes(campaign.id) });
      if (p.hasAudio) playClip(`/api/campaigns/${campaign.id}/scenes/${scene.id}/posts/${p.id}/audio`);
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div className="pb-safe sticky bottom-0 mt-4 -mx-4 border-t border-line bg-bg/90 px-4 py-3 backdrop-blur-xl sm:mx-0 sm:rounded-2xl sm:border">
      {isDm && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted">
            Speak as
            <Input list="scene-npcs" value={as} onChange={(e) => pickAs(e.target.value)} placeholder="Narration (leave empty) or an NPC" className="h-9 min-w-0 flex-1 py-1 text-sm" maxLength={60} />
            <datalist id="scene-npcs">{npcNames.map((n) => <option key={n} value={n} />)}</datalist>
          </label>
          {voiceOn && as.trim() && (
            <>
              <Toggle size="sm" checked={useVoice} onChange={setUseVoice} label={<span className="inline-flex items-center gap-1 text-xs"><Volume2 className="h-3.5 w-3.5" />AI voice</span>} />
              {useVoice && (
                <Select value={voice} onChange={(e) => setVoice(e.target.value)} className="h-9 w-auto py-1 text-sm" aria-label="Voice">
                  {VOICES.map((v) => <option key={v.id} value={v.id}>{v.label} ({v.group.toLowerCase()})</option>)}
                </Select>
              )}
            </>
          )}
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate(); }} className="flex items-end gap-2">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={4000} className="min-h-[44px] flex-1"
          placeholder={isDm ? (as ? `What does ${as} say?` : 'Describe what happens…') : scene.kind === 'letter' ? `Write your letter as ${mine?.character?.name ?? 'your character'}…` : `What does ${mine?.character?.name ?? 'your character'} say or do?`}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim()) send.mutate(); }} />
        <Button type="submit" variant="primary" disabled={!text.trim() || send.isPending} aria-label="Send" className="h-11">
          {send.isPending ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />}
        </Button>
      </form>
      {send.isPending && useVoice && <p className="mt-1 text-xs text-muted">Recording the voice…</p>}
    </div>
  );
}

function ToChapter({ scene, lines }: { scene: Scene; lines: number }) {
  const { campaign, base } = useCampaignCtx();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const write = useMutation({
    mutationFn: () => api.post<Chapter>(`/campaigns/${campaign.id}/chapters/write`, { sceneId: scene.id, length: 'short' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: keys.chapters(campaign.id) }); toast.success('Interlude written as a draft chapter.'); navigate(`${base}/storybook`); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Button size="sm" variant="ghost" onClick={() => write.mutate()} disabled={write.isPending || lines < 2} title={lines < 2 ? 'Write a few lines first' : undefined}>
      {write.isPending ? <Spinner className="h-4 w-4" /> : <BookOpenText className="h-4 w-4" />}Make a Storybook chapter
    </Button>
  );
}

