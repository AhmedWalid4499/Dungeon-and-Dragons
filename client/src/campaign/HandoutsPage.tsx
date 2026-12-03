import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { Eye, EyeOff, ImagePlus, Pencil, Plus, ScrollText, Send, Trash2, Users, X } from 'lucide-react';
import type { Handout } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys, useHandouts } from '../lib/queries';
import { useSocketEvent } from '../lib/socket';
import { Badge, Button, Drawer, Empty, Field, Input, Modal, PageHeader, Segmented, Spinner, Textarea, confirmDialog, cx } from '../components/ui';
import { useCampaignCtx } from './context';

const imgUrl = (id: string) => `/api/images/${id}`;

export default function HandoutsPage() {
  const { campaign, isDm } = useCampaignCtx();
  const { data, isLoading } = useHandouts(campaign.id);
  const [editing, setEditing] = useState<Handout | 'new' | null>(null);
  const [viewing, setViewing] = useState<Handout | null>(null);
  const list = data ?? [];

  return (
    <div>
      <PageHeader icon={<ScrollText className="h-7 w-7" />} title="Handouts"
        subtitle={isDm ? 'Letters, wanted posters, map scraps, portraits. Prepare them in advance, then reveal them to the whole party or slip one to a single player.' : 'Letters, maps and clues your DM has given you.'}
        actions={isDm && <Button variant="primary" onClick={() => setEditing('new')}><Plus className="h-4 w-4" />New handout</Button>} />

      {isLoading ? (
        <div className="grid place-items-center py-16"><Spinner /></div>
      ) : list.length === 0 ? (
        <Empty icon={<ScrollText className="h-6 w-6" />} title={isDm ? 'No handouts yet' : 'Nothing in your satchel yet'}
          body={isDm ? 'Upload an image or write a letter. It stays hidden until you reveal it.' : 'When the DM hands you something, it appears here (and pops up on your screen).'}
          action={isDm && <Button variant="primary" onClick={() => setEditing('new')}><Plus className="h-4 w-4" />Create one</Button>} />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((h) => <HandoutCard key={h.id} h={h} onOpen={() => setViewing(h)} onEdit={() => setEditing(h)} />)}
        </div>
      )}

      {isDm && <HandoutEditor open={!!editing} handout={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <HandoutViewer h={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}

function sharedLabel(h: Handout, names: Map<string, string>) {
  if (h.sharedWith === 'all') return 'Whole party';
  if (!h.sharedWith.length) return 'Hidden (draft)';
  return h.sharedWith.map((u) => names.get(u) ?? 'someone').join(', ');
}

function useHandoutSave() {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  return async (id: string | null, body: Partial<Handout>) => {
    const saved = id
      ? await api.patch<Handout>(`/campaigns/${campaign.id}/handouts/${id}`, body)
      : await api.post<Handout>(`/campaigns/${campaign.id}/handouts`, body);
    qc.setQueryData<Handout[]>(keys.handouts(campaign.id), (old) => (old ? (old.some((x) => x.id === saved.id) ? old.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...old]) : [saved]));
    return saved;
  };
}

function HandoutCard({ h, onOpen, onEdit }: { h: Handout; onOpen: () => void; onEdit: () => void }) {
  const { campaign, isDm } = useCampaignCtx();
  const qc = useQueryClient();
  const save = useHandoutSave();
  const names = new Map(campaign.members.map((m) => [m.userId, m.character?.name ?? m.displayName]));
  const players = campaign.members.filter((m) => m.role === 'player');
  const hidden = h.sharedWith !== 'all' && h.sharedWith.length === 0;
  const [menu, setMenu] = useState(false);

  const share = async (sharedWith: Handout['sharedWith'], msg: string) => {
    try {
      await save(h.id, { sharedWith });
      toast.success(msg);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <motion.div layout className={cx('card group flex flex-col overflow-hidden', isDm && hidden && 'border-dashed')}>
      <button onClick={onOpen} className="relative block aspect-[4/3] cursor-pointer overflow-hidden bg-surface-2" aria-label={`Open ${h.title}`}>
        {h.imageId ? (
          <img src={imgUrl(h.imageId)} alt="" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" />
        ) : (
          <div className="parchment flex h-full w-full items-start overflow-hidden p-5 text-left">
            <p className="line-clamp-6 font-serif text-sm leading-relaxed text-[#3b2a14]">{h.body || h.title}</p>
          </div>
        )}
        {isDm && hidden && <div className="absolute inset-0 grid place-items-center bg-black/50 text-xs font-semibold uppercase tracking-wider text-muted"><EyeOff className="mb-1 h-5 w-5" /></div>}
      </button>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="font-semibold leading-tight">{h.title}</div>
        {isDm && (
          <>
            <Badge tone={h.sharedWith === 'all' ? 'ok' : hidden ? 'idle' : 'arcane'} className="self-start"><Users className="h-3 w-3" />{sharedLabel(h, names)}</Badge>
            <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
              {h.sharedWith !== 'all' && <Button size="sm" variant="primary" onClick={() => share('all', `“${h.title}” revealed to the party`)}><Eye className="h-3.5 w-3.5" />Reveal to all</Button>}
              <div className="relative">
                <Button size="sm" variant="subtle" onClick={() => setMenu(!menu)} aria-expanded={menu}><Send className="h-3.5 w-3.5" />Give to…</Button>
                <AnimatePresence>
                  {menu && (
                    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="absolute left-0 top-full z-20 mt-1 w-56 rounded-xl border border-line-strong bg-surface-2 p-1 shadow-xl">
                      {players.length === 0 && <div className="px-3 py-2 text-xs text-faint">No players have joined yet.</div>}
                      {players.map((p) => {
                        const has = h.sharedWith === 'all' || h.sharedWith.includes(p.userId);
                        return (
                          <button key={p.userId} disabled={h.sharedWith === 'all'} onClick={() => {
                            setMenu(false);
                            const cur = h.sharedWith === 'all' ? [] : h.sharedWith;
                            share(has ? cur.filter((u) => u !== p.userId) : [...cur, p.userId], has ? `Taken back from ${names.get(p.userId)}` : `Given to ${names.get(p.userId)}`);
                          }} className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-white/5 disabled:cursor-default disabled:opacity-50">
                            {p.character?.name ?? p.displayName}
                            {has && <Eye className="h-3.5 w-3.5 text-ok" />}
                          </button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              {!hidden && <Button size="icon-sm" variant="ghost" title="Hide from everyone" aria-label="Hide from everyone" onClick={() => share([], `“${h.title}” hidden again`)}><EyeOff className="h-4 w-4" /></Button>}
              <Button size="icon-sm" variant="ghost" title="Edit" aria-label={`Edit ${h.title}`} onClick={onEdit}><Pencil className="h-4 w-4" /></Button>
              <Button size="icon-sm" variant="ghost" className="hover:text-bad" title="Delete" aria-label={`Delete ${h.title}`} onClick={async () => {
                if (!(await confirmDialog({ title: `Delete “${h.title}”?`, body: 'Players who had it lose it too.', confirmLabel: 'Delete', danger: true }))) return;
                try {
                  await api.del(`/campaigns/${campaign.id}/handouts/${h.id}`);
                  qc.setQueryData<Handout[]>(keys.handouts(campaign.id), (old) => old?.filter((x) => x.id !== h.id));
                } catch (e) {
                  toast.error(errMsg(e));
                }
              }}><Trash2 className="h-4 w-4" /></Button>
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}

function HandoutEditor({ open, handout, onClose }: { open: boolean; handout: Handout | null; onClose: () => void }) {
  return (
    <Drawer open={open} onClose={onClose} title={handout ? 'Edit handout' : 'New handout'}>
      {open && <EditorBody key={handout?.id ?? 'new'} handout={handout} onClose={onClose} />}
    </Drawer>
  );
}

function EditorBody({ handout, onClose }: { handout: Handout | null; onClose: () => void }) {
  const { campaign } = useCampaignCtx();
  const save = useHandoutSave();
  const players = campaign.members.filter((m) => m.role === 'player');
  const [title, setTitle] = useState(handout?.title ?? '');
  const [body, setBody] = useState(handout?.body ?? '');
  const [imageId, setImageId] = useState<string | null>(handout?.imageId ?? null);
  const [mode, setMode] = useState<'none' | 'all' | 'some'>(!handout ? 'none' : handout.sharedWith === 'all' ? 'all' : handout.sharedWith.length ? 'some' : 'none');
  const [chosen, setChosen] = useState<string[]>(handout && handout.sharedWith !== 'all' ? handout.sharedWith : []);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  async function upload(f: File) {
    if (f.size > 15 * 1024 * 1024) return toast.error('That image is over 15 MB.');
    setUploading(true);
    try {
      const r = await api.upload<{ id: string }>(`/campaigns/${campaign.id}/images?kind=handout`, f);
      setImageId(r.id);
      if (!title) setTitle(f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' '));
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setUploading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return toast.error('Give it a title.');
    setBusy(true);
    try {
      await save(handout?.id ?? null, { title, body, imageId, sharedWith: mode === 'all' ? 'all' : mode === 'some' ? chosen : [] });
      toast.success(mode === 'none' ? 'Saved. It stays hidden until you reveal it.' : 'Saved and shared.');
      onClose();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. A letter sealed with black wax" autoFocus /></Field>
      <Field label="Image" hint="A letter, map scrap, portrait or wanted poster. Optional.">
        {imageId ? (
          <div className="relative overflow-hidden rounded-xl border border-line">
            <img src={imgUrl(imageId)} alt="" className="max-h-72 w-full object-contain" />
            <Button type="button" size="icon-sm" variant="subtle" className="absolute right-2 top-2" onClick={() => setImageId(null)} aria-label="Remove image"><X className="h-4 w-4" /></Button>
          </div>
        ) : (
          <button type="button" onClick={() => file.current?.click()} onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void upload(f); }}
            className="flex w-full cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong py-8 text-sm text-muted hover:border-gold/50 hover:text-ink">
            {uploading ? <Spinner /> : <ImagePlus className="h-6 w-6" />}
            {uploading ? 'Uploading…' : 'Click or drop an image here'}
          </button>
        )}
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" aria-label="Handout image"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
      </Field>
      <Field label="Text" hint="The letter itself, a description, a clue. Line breaks are kept.">
        <Textarea rows={8} value={body} onChange={(e) => setBody(e.target.value)} placeholder={'My dearest Marisol,\nThe tide will not wait for us…'} />
      </Field>
      <Field label="Who can see it?">
        <Segmented value={mode} onChange={setMode} options={[{ value: 'none', label: 'Nobody yet' }, { value: 'all', label: 'Whole party' }, { value: 'some', label: 'Chosen players' }]} />
        {mode === 'some' && (
          <div className="mt-2 flex flex-wrap gap-2">
            {players.length === 0 && <span className="text-xs text-faint">No players have joined yet.</span>}
            {players.map((p) => {
              const on = chosen.includes(p.userId);
              return (
                <button type="button" key={p.userId} aria-pressed={on} onClick={() => setChosen(on ? chosen.filter((u) => u !== p.userId) : [...chosen, p.userId])}
                  className={cx('cursor-pointer rounded-full border px-3 py-1 text-sm touch:py-1.5', on ? 'border-gold/50 bg-gold/15 text-gold' : 'border-line text-muted hover:text-ink')}>
                  {p.character?.name ?? p.displayName}
                </button>
              );
            })}
          </div>
        )}
      </Field>
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy}>{mode === 'none' ? 'Save hidden' : 'Save & share'}</Button>
      </div>
    </form>
  );
}

export function HandoutViewer({ h, onClose, intro }: { h: Handout | null; onClose: () => void; intro?: string }) {
  return (
    <Modal open={!!h} onClose={onClose} title={h?.title} width="max-w-3xl">
      {h && (
        <div className="space-y-4">
          {intro && <p className="text-center text-sm text-gold">{intro}</p>}
          {h.imageId && (
            <motion.a href={imgUrl(h.imageId)} target="_blank" rel="noreferrer" initial={{ rotate: -2, scale: 0.92, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 18 }} className="block">
              <img src={imgUrl(h.imageId)} alt={h.title} className="mx-auto max-h-[60vh] rounded-xl object-contain shadow-2xl" />
            </motion.a>
          )}
          {h.body && (
            <motion.div initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.1 }} className="parchment rounded-xl p-6">
              <p className="whitespace-pre-wrap font-serif text-[15px] leading-relaxed text-[#3b2a14]">{h.body}</p>
            </motion.div>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Pops a handout up on a player's screen the moment the DM gives it to them. */
export function HandoutWatcher() {
  const { campaign } = useCampaignCtx();
  const [shown, setShown] = useState<Handout | null>(null);
  useSocketEvent('handout:shared', useCallback((p: { campaignId: string; handout: Handout }) => {
    if (p.campaignId !== campaign.id) return;
    setShown(p.handout);
    navigator.vibrate?.([80, 40, 80]);
  }, [campaign.id]));
  return <HandoutViewer h={shown} onClose={() => setShown(null)} intro="📜 The DM hands you something…" />;
}
