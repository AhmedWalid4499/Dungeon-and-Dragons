import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, BookOpenText, Download, Eye, EyeOff, Feather, Pencil, Plus, Settings2, Sparkles, Trash2, Wand2 } from 'lucide-react';
import type { Campaign, Chapter } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys, useRecordsOf } from '../lib/queries';
import { imageUrl, useArt, useChapters, wordCount } from '../lib/story';
import { AiSetup, useAiStatus } from '../components/AiSetup';
import { Badge, Button, Drawer, Empty, Field, Input, PageHeader, Segmented, Select, Spinner, Textarea, Toggle, confirmDialog, cx } from '../components/ui';
import { useCampaignCtx } from './context';

const STYLES = [
  { label: 'Cosy fantasy novel', text: 'A warm, witty fantasy novel in the third person, past tense. Vivid but easy to read, with real dialogue, small human moments and a wink of suburban drama, like Desperate Housewives in a fantasy world.' },
  { label: 'Narrated by a neighbour', text: 'Told by a gossipy, all-seeing neighbour who narrates from beyond the grave, in the first person, with dry humour and knowing asides, like the narrator of Desperate Housewives.' },
  { label: 'Gothic mystery', text: 'A moody gothic mystery: atmospheric, suspenseful, rich in shadows and secrets, third person, past tense.' },
  { label: 'Epic saga', text: 'A grand epic fantasy saga with sweeping description and a heroic, slightly old-fashioned voice.' },
  { label: 'Comedy', text: 'A light comic fantasy full of banter and running jokes, in the spirit of Terry Pratchett, but in our own words.' },
];

export default function StorybookPage() {
  const { campaign, isDm } = useCampaignCtx();
  const chapters = useChapters(campaign.id);
  const ai = useAiStatus();
  const [open, setOpen] = useState<Chapter | null>(null);
  const [settings, setSettings] = useState(false);
  const [drafts, setDrafts] = useState(false);
  const list = chapters.data ?? [];
  const words = list.reduce((n, c) => n + wordCount(c.body), 0);
  const title = campaign.details.storyTitle || `The Tale of ${campaign.name}`;
  const [busy, setBusy] = useState('');
  async function download(ext: 'epub' | 'docx') {
    setBusy(ext);
    try {
      const res = await fetch(`/api/campaigns/${campaign.id}/storybook.${ext}${drafts ? '?drafts=1' : ''}`, { credentials: 'same-origin' });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'Download failed.');
      const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(res.headers.get('Content-Disposition') || '')?.[1] || `Storybook.${ext}`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy('');
    }
  }

  return (
    <div>
      <PageHeader icon={<BookOpenText className="h-7 w-7" />} title="Storybook"
        subtitle={isDm ? 'Each session retold as a chapter of a novel. The AI writes a first draft from your session log and any diary entries players shared; you edit it and publish it to the table.' : 'Your adventures, written up as a book. New chapters appear here when your DM publishes them.'}
        actions={isDm && <Button variant="subtle" onClick={() => setSettings(true)}><Settings2 className="h-4 w-4" />Book settings</Button>} />

      <div className="card mb-5 flex flex-col gap-4 overflow-hidden p-5 sm:flex-row sm:items-center">
        <Cover campaign={campaign} />
        <div className="min-w-0 flex-1">
          <h2 className="heading text-2xl font-bold">{title}</h2>
          <p className="mt-1 text-sm text-muted">{list.length} chapter{list.length === 1 ? '' : 's'} · about {words.toLocaleString()} words{isDm && list.some((c) => !c.published) ? ` · ${list.filter((c) => !c.published).length} draft` : ''}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="primary" disabled={!list.length} loading={busy === 'epub'} onClick={() => download('epub')}><Download className="h-4 w-4" />EPUB (Kindle, Apple Books)</Button>
            <Button disabled={!list.length} loading={busy === 'docx'} onClick={() => download('docx')}><Download className="h-4 w-4" />Word</Button>
          </div>
          {isDm && <div className="mt-2"><Toggle size="sm" checked={drafts} onChange={setDrafts} label={<span className="text-xs text-muted">Include drafts in the download</span>} /></div>}
          <p className="mt-2 text-xs text-faint">To read on Kindle, send the EPUB with Amazon’s “Send to Kindle”.</p>
        </div>
      </div>

      {isDm && ai.data && !ai.data.enabled && <AiSetup what="AI chapter writing" />}
      {isDm && <WriteCard chapters={list} disabled={!ai.data?.enabled} />}

      {chapters.isLoading ? (
        <div className="grid place-items-center py-16"><Spinner /></div>
      ) : !list.length ? (
        <Empty icon={<Feather className="h-6 w-6" />} title="No chapters yet"
          body={isDm ? 'Fill in a session in the Session log, then pick it above and let the AI write the first draft.' : 'When your DM publishes a chapter, you can read it here and download the whole book.'} />
      ) : (
        <ol className="space-y-2">
          {list.map((c, i) => (
            <li key={c.id}>
              <button onClick={() => setOpen(c)} className="card card-hover flex w-full cursor-pointer items-center gap-4 p-4 text-left">
                <span className="heading grid h-10 w-10 shrink-0 place-items-center rounded-full border border-gold/30 text-gold">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{c.title || 'Untitled chapter'}</span>
                  <span className="block truncate text-xs text-faint">{wordCount(c.body).toLocaleString()} words · {c.body.slice(0, 120)}</span>
                </span>
                {isDm && (c.published ? <Badge tone="ok"><Eye className="h-3 w-3" />Published</Badge> : <Badge tone="idle"><EyeOff className="h-3 w-3" />Draft</Badge>)}
              </button>
            </li>
          ))}
        </ol>
      )}

      {open && (isDm
        ? <ChapterEditor key={open.id} chapter={open} index={list.findIndex((c) => c.id === open.id)} total={list.length} all={list} aiOn={!!ai.data?.enabled} onClose={() => setOpen(null)} onChange={setOpen} />
        : <ChapterReader chapter={open} number={list.findIndex((c) => c.id === open.id) + 1} onClose={() => setOpen(null)} />)}
      {settings && <BookSettings onClose={() => setSettings(false)} />}
    </div>
  );
}

function Cover({ campaign }: { campaign: Campaign }) {
  const art = useArt(campaign.id).data;
  const cover = art?.find((a) => a.id === campaign.details.storyCover);
  return (
    <div className="mx-auto grid h-40 w-28 shrink-0 place-items-center overflow-hidden rounded-lg border border-line-strong bg-gradient-to-b from-surface-3 to-surface shadow-lg sm:mx-0">
      {cover ? <img src={imageUrl(cover.imageId)} alt="Book cover" className="h-full w-full object-cover" /> : <BookOpenText className="h-8 w-8 text-gold/60" />}
    </div>
  );
}

function sessionLabel(d: Record<string, any>) {
  return [d.number && `Session ${d.number}`, d.title].filter(Boolean).join(': ') || 'Untitled session';
}

function WriteCard({ chapters, disabled }: { chapters: Chapter[]; disabled: boolean }) {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  const sessions = useRecordsOf(campaign.id, 'session').data ?? [];
  const sorted = useMemo(() => [...sessions].sort((a, b) => (Number(a.data.number) || 0) - (Number(b.data.number) || 0)), [sessions]);
  const done = new Set(chapters.map((c) => c.sessionId));
  const firstTodo = sorted.find((s) => !done.has(s.id));
  const [sessionId, setSessionId] = useState('');
  const chosen = sessionId || firstTodo?.id || sorted[sorted.length - 1]?.id || '';
  const [length, setLength] = useState<'short' | 'medium' | 'long'>('medium');
  const [wishes, setWishes] = useState('');
  const write = useMutation({
    mutationFn: () => api.post<Chapter>(`/campaigns/${campaign.id}/chapters/write`, { sessionId: chosen, length, instructions: wishes }),
    onSuccess: (c) => { qc.invalidateQueries({ queryKey: keys.chapters(campaign.id) }); setWishes(''); setSessionId(''); toast.success(`“${c.title}” is ready as a draft`); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const blank = useMutation({
    mutationFn: () => api.post<Chapter>(`/campaigns/${campaign.id}/chapters`, { title: 'New chapter', sessionId: chosen || null }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.chapters(campaign.id) }),
    onError: (e) => toast.error(errMsg(e)),
  });

  return (
    <div className={cx('card mb-5 p-5', disabled && 'opacity-60')}>
      <h3 className="mb-3 flex items-center gap-2 font-semibold"><Sparkles className="h-4 w-4 text-gold" />Write the next chapter</h3>
      {!sorted.length ? (
        <p className="text-sm text-muted">Add a session to the Session log first. The AI writes from what you recorded there.</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Session">
            <Select value={chosen} onChange={(e) => setSessionId(e.target.value)}>
              {sorted.map((s) => <option key={s.id} value={s.id}>{sessionLabel(s.data)}{done.has(s.id) ? ' (has a chapter)' : ''}</option>)}
            </Select>
          </Field>
          <div>
            <span className="label">Length</span>
            <Segmented value={length} onChange={setLength} options={[{ value: 'short', label: 'Short' }, { value: 'medium', label: 'Medium' }, { value: 'long', label: 'Long' }]} />
          </div>
          <Field label="Anything special? (optional)" className="md:col-span-2">
            <Input value={wishes} onChange={(e) => setWishes(e.target.value)} placeholder="e.g. Tell it from Bree’s point of view. End on the scream." maxLength={1500} />
          </Field>
          <div className="flex flex-wrap items-center gap-2 md:col-span-2">
            <Button variant="primary" loading={write.isPending} disabled={disabled || !chosen} onClick={() => write.mutate()}><Wand2 className="h-4 w-4" />Write chapter</Button>
            <Button variant="ghost" loading={blank.isPending} onClick={() => blank.mutate()}><Plus className="h-4 w-4" />Blank chapter</Button>
            {write.isPending && <span className="text-xs text-muted">Writing… this can take a minute or two.</span>}
          </div>
        </div>
      )}
    </div>
  );
}

function Prose({ text }: { text: string }) {
  const paras = text.replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return (
    <div className="mx-auto max-w-prose font-serif text-[17px] leading-[1.75] text-ink/90">
      {paras.map((p, i) => /^(\*\s*){3,}$|^-{3,}$/.test(p)
        ? <p key={i} className="my-5 text-center text-muted">* * *</p>
        : <p key={i} className={cx('whitespace-pre-line', i > 0 && 'indent-6')} dangerouslySetInnerHTML={{ __html: emphasis(p) }} />)}
    </div>
  );
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const emphasis = (s: string) => escHtml(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(?!\s)(.+?)\*/g, '<i>$1</i>');

function ChapterReader({ chapter, number, onClose }: { chapter: Chapter; number: number; onClose: () => void }) {
  return (
    <Drawer open onClose={onClose} width="sm:max-w-3xl" title={`Chapter ${number}`}>
      <h2 className="heading mb-6 text-center text-2xl font-bold">{chapter.title}</h2>
      <Prose text={chapter.body} />
    </Drawer>
  );
}

function ChapterEditor({ chapter, index, total, all, aiOn, onClose, onChange }: {
  chapter: Chapter; index: number; total: number; all: Chapter[]; aiOn: boolean; onClose: () => void; onChange: (c: Chapter) => void;
}) {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  const [title, setTitle] = useState(chapter.title);
  const [body, setBody] = useState(chapter.body);
  const [published, setPublished] = useState(chapter.published);
  const [mode, setMode] = useState<'read' | 'edit'>('read');
  const [wishes, setWishes] = useState('');
  const dirty = title !== chapter.title || body !== chapter.body || published !== chapter.published;
  const refresh = () => qc.invalidateQueries({ queryKey: keys.chapters(campaign.id) });

  const save = useMutation({
    mutationFn: () => api.put<Chapter>(`/campaigns/${campaign.id}/chapters/${chapter.id}`, { title, body, published }),
    onSuccess: (c) => { refresh(); onChange(c); toast.success(c.published ? 'Saved and published to the table' : 'Saved as a draft'); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const rewrite = useMutation({
    mutationFn: () => api.post<Chapter>(`/campaigns/${campaign.id}/chapters/write`, { chapterId: chapter.id, instructions: wishes }),
    onSuccess: (c) => { refresh(); onChange(c); setTitle(c.title); setBody(c.body); setWishes(''); toast.success('Rewritten'); },
    onError: (e) => toast.error(errMsg(e)),
  });
  async function move(dir: -1 | 1) {
    const ids = all.map((c) => c.id);
    const j = index + dir;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    try { await api.post(`/campaigns/${campaign.id}/chapters/order`, { ids }); refresh(); } catch (e) { toast.error(errMsg(e)); }
  }
  async function remove() {
    if (!(await confirmDialog({ title: `Delete “${chapter.title}”?`, body: 'This can’t be undone.', danger: true, confirmLabel: 'Delete' }))) return;
    try { await api.del(`/campaigns/${campaign.id}/chapters/${chapter.id}`); refresh(); onClose(); } catch (e) { toast.error(errMsg(e)); }
  }
  async function close() {
    if (dirty && !(await confirmDialog({ title: 'Close without saving?', body: 'Your changes to this chapter will be lost.', confirmLabel: 'Discard changes', danger: true }))) return;
    onClose();
  }

  return (
    <Drawer open onClose={close} width="sm:max-w-3xl" title={`Chapter ${index + 1} of ${total}`}
      footer={(
        <>
          <Button variant="ghost" size="icon" className="mr-auto hover:text-bad" onClick={remove} aria-label="Delete chapter" title="Delete chapter"><Trash2 className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" disabled={index <= 0} onClick={() => move(-1)} aria-label="Move earlier" title="Move earlier"><ArrowUp className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" disabled={index >= total - 1} onClick={() => move(1)} aria-label="Move later" title="Move later"><ArrowDown className="h-4 w-4" /></Button>
          <Button variant="primary" loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>Save</Button>
        </>
      )}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented size="sm" value={mode} onChange={setMode} options={[{ value: 'read', label: <span className="flex items-center gap-1"><Eye className="h-3.5 w-3.5" />Read</span> }, { value: 'edit', label: <span className="flex items-center gap-1"><Pencil className="h-3.5 w-3.5" />Edit</span> }]} />
          <Toggle checked={published} onChange={setPublished} label={<span className="text-sm">{published ? 'Published: players can read it' : 'Draft: only you can see it'}</span>} />
        </div>
        {mode === 'edit' ? (
          <>
            <Field label="Chapter title"><Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} /></Field>
            <Field label="Text" hint={`${wordCount(body).toLocaleString()} words. Leave a blank line between paragraphs. *Italics* and a line with * * * for a scene break.`}>
              <Textarea className="min-h-[50dvh] font-serif text-[15px]" value={body} onChange={(e) => setBody(e.target.value)} />
            </Field>
          </>
        ) : (
          <>
            <h2 className="heading text-center text-2xl font-bold">{title || 'Untitled chapter'}</h2>
            {body.trim() ? <Prose text={body} /> : <p className="text-center text-sm text-muted">This chapter is empty. Switch to Edit to write it, or ask the AI below.</p>}
          </>
        )}
        <div className="rounded-xl border border-line p-3">
          <p className="mb-2 flex items-center gap-1.5 text-sm font-medium"><Sparkles className="h-4 w-4 text-gold" />Rewrite with AI</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input value={wishes} onChange={(e) => setWishes(e.target.value)} placeholder="e.g. More dialogue, and make the ending creepier" maxLength={1500} />
            <Button loading={rewrite.isPending} disabled={!aiOn || !chapter.sessionId} onClick={async () => {
              if (dirty && !(await confirmDialog({ title: 'Rewrite this chapter?', body: 'Your unsaved edits will be replaced by the new version.', confirmLabel: 'Rewrite' }))) return;
              rewrite.mutate();
            }}><Wand2 className="h-4 w-4" />Rewrite</Button>
          </div>
          {!chapter.sessionId && <p className="mt-1 text-xs text-faint">This chapter isn’t linked to a session, so the AI has nothing to write from.</p>}
          {rewrite.isPending && <p className="mt-1 text-xs text-muted">Rewriting… this can take a minute or two.</p>}
        </div>
      </div>
    </Drawer>
  );
}

function BookSettings({ onClose }: { onClose: () => void }) {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  const art = useArt(campaign.id).data ?? [];
  const [storyTitle, setTitle] = useState(campaign.details.storyTitle ?? '');
  const [storyStyle, setStyle] = useState(campaign.details.storyStyle || STYLES[0].text);
  const [storyCover, setCover] = useState(campaign.details.storyCover ?? '');
  const save = useMutation({
    mutationFn: () => api.patch<Campaign>(`/campaigns/${campaign.id}`, { details: { storyTitle, storyStyle, storyCover } }),
    onSuccess: (c) => { qc.setQueryData(keys.campaign(campaign.id), c); toast.success('Book settings saved'); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Drawer open onClose={onClose} title="Book settings" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-5">
        <Field label="Book title"><Input value={storyTitle} onChange={(e) => setTitle(e.target.value)} placeholder={`The Tale of ${campaign.name}`} maxLength={120} /></Field>
        <div>
          <span className="label">Writing style</span>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {STYLES.map((s) => (
              <button key={s.label} type="button" onClick={() => setStyle(s.text)} aria-pressed={storyStyle === s.text}
                className={cx('cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition touch:py-1.5', storyStyle === s.text ? 'border-gold/50 bg-gold/15 text-gold' : 'border-line text-muted hover:text-ink')}>{s.label}</button>
            ))}
          </div>
          <Textarea value={storyStyle} onChange={(e) => setStyle(e.target.value)} maxLength={600} className="min-h-[110px]" />
          <p className="mt-1 text-xs text-faint">Describe it in your own words too: tense, point of view, authors you like, things to avoid.</p>
        </div>
        <div>
          <span className="label">Cover picture</span>
          {!art.length ? (
            <p className="text-sm text-muted">Make a picture in the Art gallery first, then choose it here.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              <button type="button" onClick={() => setCover('')} className={cx('grid aspect-[2/3] cursor-pointer place-items-center rounded-lg border text-xs text-muted', !storyCover ? 'border-gold ring-2 ring-gold/40' : 'border-line')}>No cover</button>
              {art.map((a) => (
                <button key={a.id} type="button" onClick={() => setCover(a.id)} className={cx('aspect-[2/3] cursor-pointer overflow-hidden rounded-lg border', storyCover === a.id ? 'border-gold ring-2 ring-gold/40' : 'border-line')}>
                  <img src={imageUrl(a.imageId)} alt={a.title} className="h-full w-full object-cover" loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </Drawer>
  );
}
