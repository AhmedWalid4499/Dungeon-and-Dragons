import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BookOpenText, Brush, Download, FileText, ImagePlus, Palette, Repeat, Settings2, Trash2, UserRound } from 'lucide-react';
import { ART_KINDS, type ArtKind, type ArtPiece, type Campaign } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys } from '../lib/queries';
import { imageUrl, useArt } from '../lib/story';
import { timeAgo } from '../lib/format';
import { AiSetup, useAiStatus } from '../components/AiSetup';
import { Button, Drawer, Empty, Field, Input, PageHeader, Spinner, Textarea, confirmDialog, cx } from '../components/ui';
import { useCampaignCtx } from './context';

const KIND_INFO: Record<ArtKind, { label: string; hint: string; aspect: string }> = {
  portrait: { label: 'Character', hint: 'e.g. A sharp-eyed halfling wizard in a lilac cardigan, pearl earrings, a knowing smile', aspect: 'aspect-[2/3]' },
  npc: { label: 'NPC', hint: 'e.g. Mrs. McCluskey as a grumpy old dwarf with a garden hoe and curlers in her beard', aspect: 'aspect-[2/3]' },
  scene: { label: 'Place or scene', hint: 'e.g. A pastel cul-de-sac of cottages at dusk, a lighthouse glowing ominously beyond the hedges', aspect: 'aspect-[3/2]' },
  item: { label: 'Item', hint: 'e.g. A silver locket shaped like a beetle, slightly open, a faint green glow inside', aspect: 'aspect-square' },
  handout: { label: 'Handout', hint: 'e.g. A torn, perfumed letter sealed with purple wax, splattered with tea. Only you see handout pictures until you turn one into a handout and share it.', aspect: 'aspect-[2/3]' },
};

const ART_STYLES = [
  { label: 'Storybook painting', text: 'Painterly storybook fantasy illustration, warm candlelit colours, soft brush texture, expressive faces, a touch of whimsy and suburban drama' },
  { label: 'Oil portrait', text: 'Classical oil painting, rich dark background, dramatic Rembrandt lighting, fine detail' },
  { label: 'Watercolour', text: 'Loose watercolour and ink, pastel washes, delicate linework, white paper showing through' },
  { label: 'Comic book', text: 'Bold modern comic book art, clean inks, flat vivid colours, dynamic angles' },
  { label: 'Gothic etching', text: 'Victorian gothic engraving, cross-hatched black ink on aged paper, eerie and atmospheric' },
];

export default function ArtPage() {
  const { campaign, isDm } = useCampaignCtx();
  const ai = useAiStatus();
  const art = useArt(campaign.id);
  const [filter, setFilter] = useState<ArtKind | 'all'>('all');
  const [open, setOpen] = useState<ArtPiece | null>(null);
  const [styleOpen, setStyleOpen] = useState(false);
  const [draft, setDraft] = useState<{ kind: ArtKind; title: string; prompt: string } | null>(null);
  const list = (art.data ?? []).filter((a) => filter === 'all' || a.kind === filter);
  const kinds = ART_KINDS.filter((k) => isDm || k !== 'handout');
  const on = !!ai.data?.openai;

  return (
    <div>
      <PageHeader icon={<Palette className="h-7 w-7" />} title="Art gallery"
        subtitle="Describe a character, NPC, place or item and the AI paints it in your campaign’s style. Use pictures as portraits, handouts or the Storybook cover."
        actions={isDm && <Button variant="subtle" onClick={() => setStyleOpen(true)}><Settings2 className="h-4 w-4" />Art style</Button>} />
      {ai.data && !on && <AiSetup what="AI pictures" needs="openai" isDm={isDm} />}
      <MakeCard key={draft ? `${draft.kind}${draft.prompt}` : 'blank'} kinds={kinds} disabled={!on} draft={draft} />

      <div className="no-scrollbar mb-4 flex max-w-full gap-1.5 overflow-x-auto">
        {(['all', ...kinds] as const).map((k) => (
          <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k}
            className={cx('shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-medium transition touch:py-2', filter === k ? 'border-gold/50 bg-gold/10 text-gold-soft' : 'border-line text-muted hover:text-ink')}>
            {k === 'all' ? 'Everything' : KIND_INFO[k].label} <span className="text-faint">{k === 'all' ? art.data?.length ?? 0 : art.data?.filter((a) => a.kind === k).length ?? 0}</span>
          </button>
        ))}
      </div>

      {art.isLoading ? (
        <div className="grid place-items-center py-16"><Spinner /></div>
      ) : !list.length ? (
        <Empty icon={<Brush className="h-6 w-6" />} title="No pictures yet" body="Describe something above and press Make picture." />
      ) : (
        <div className="columns-2 gap-3 sm:columns-3 lg:columns-4">
          {list.map((a) => (
            <button key={a.id} onClick={() => setOpen(a)} className="group mb-3 block w-full cursor-pointer break-inside-avoid overflow-hidden rounded-2xl border border-line bg-surface text-left transition hover:border-gold/40">
              <img src={imageUrl(a.imageId)} alt={a.title} loading="lazy" className={cx('w-full bg-surface-2 object-cover', KIND_INFO[a.kind].aspect)} />
              <span className="block truncate px-3 pb-0.5 pt-2 text-sm font-medium">{a.title}</span>
              <span className="block truncate px-3 pb-2.5 text-[11px] text-faint">{KIND_INFO[a.kind].label} · {a.userName}</span>
            </button>
          ))}
        </div>
      )}

      {open && <ArtViewer piece={open} onClose={() => setOpen(null)} onRemix={(d) => { setDraft(d); setOpen(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}
      {styleOpen && <StyleDrawer onClose={() => setStyleOpen(false)} />}
    </div>
  );
}

function MakeCard({ kinds, disabled, draft }: { kinds: ArtKind[]; disabled: boolean; draft: { kind: ArtKind; title: string; prompt: string } | null }) {
  const { campaign, isDm, me } = useCampaignCtx();
  const qc = useQueryClient();
  const mine = campaign.members.find((m) => m.userId === me.id)?.character;
  const [kind, setKind] = useState<ArtKind>(draft?.kind ?? (isDm ? 'npc' : 'portrait'));
  const [title, setTitle] = useState(draft?.title ?? (!isDm && mine ? mine.name : ''));
  const [prompt, setPrompt] = useState(draft?.prompt ?? '');
  const make = useMutation({
    mutationFn: () => api.post<ArtPiece>(`/campaigns/${campaign.id}/art`, { kind, title, prompt }),
    onSuccess: (a) => { qc.invalidateQueries({ queryKey: keys.art(campaign.id) }); toast.success(`“${a.title}” is in the gallery`); setPrompt(''); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div className={cx('card mb-5 p-5', disabled && 'pointer-events-none opacity-50')}>
      <h3 className="mb-3 flex items-center gap-2 font-semibold"><ImagePlus className="h-4 w-4 text-gold" />Make a picture</h3>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {kinds.map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
            className={cx('cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition touch:py-1.5', kind === k ? 'border-gold/50 bg-gold/15 text-gold' : 'border-line text-muted hover:text-ink')}>
            {KIND_INFO[k].label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3">
        <Field label="Name"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'scene' ? 'The lighthouse at dusk' : kind === 'item' ? 'The beetle locket' : 'Who is it?'} maxLength={120} /></Field>
        <Field label="Describe it" hint="Looks, clothes, mood, setting. The more detail, the better.">
          <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={KIND_INFO[kind].hint} maxLength={1500} className="min-h-[90px]" />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" loading={make.isPending} disabled={prompt.trim().length < 4} onClick={() => make.mutate()}><Brush className="h-4 w-4" />Make picture</Button>
          {make.isPending && <span className="text-xs text-muted">Painting… this can take up to a minute.</span>}
        </div>
      </div>
    </div>
  );
}

function ArtViewer({ piece, onClose, onRemix }: { piece: ArtPiece; onClose: () => void; onRemix: (d: { kind: ArtKind; title: string; prompt: string }) => void }) {
  const { campaign, isDm, me } = useCampaignCtx();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const mine = campaign.members.find((m) => m.userId === me.id)?.character;
  const canEdit = isDm || piece.userId === me.id;
  const [title, setTitle] = useState(piece.title);
  const [busy, setBusy] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: keys.art(campaign.id) });

  async function act(what: string, fn: () => Promise<void>) {
    setBusy(what);
    try { await fn(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(''); }
  }
  const usePortrait = () => act('portrait', async () => {
    const { imageId } = await api.post<{ imageId: string }>(`/campaigns/${campaign.id}/art/${piece.id}/copy`, { as: 'portrait' });
    await api.patch(`/characters/${mine!.id}`, { data: { portrait: imageId } });
    qc.invalidateQueries({ queryKey: keys.character(mine!.id) });
    qc.invalidateQueries({ queryKey: keys.campaign(campaign.id) });
    toast.success(`${mine!.name} has a new portrait`);
  });
  const makeHandout = () => act('handout', async () => {
    const { imageId } = await api.post<{ imageId: string }>(`/campaigns/${campaign.id}/art/${piece.id}/copy`, { as: 'handout' });
    await api.post(`/campaigns/${campaign.id}/handouts`, { title: title || piece.title, body: '', imageId, sharedWith: [] });
    qc.invalidateQueries({ queryKey: keys.handouts(campaign.id) });
    toast.success('Handout created (not shared yet)', { action: { label: 'Open handouts', onClick: () => navigate(`/c/${campaign.id}/handouts`) } });
  });
  const useCover = () => act('cover', async () => {
    const c = await api.patch<Campaign>(`/campaigns/${campaign.id}`, { details: { storyCover: piece.id } });
    qc.setQueryData(keys.campaign(campaign.id), c);
    toast.success('Storybook cover set');
  });
  const rename = () => act('rename', async () => { await api.patch(`/campaigns/${campaign.id}/art/${piece.id}`, { title }); refresh(); toast.success('Renamed'); });
  const remove = async () => {
    if (!(await confirmDialog({ title: `Delete “${piece.title}”?`, body: 'Portraits and handouts already made from it stay.', danger: true, confirmLabel: 'Delete' }))) return;
    await act('delete', async () => { await api.del(`/campaigns/${campaign.id}/art/${piece.id}`); refresh(); onClose(); });
  };

  return (
    <Drawer open onClose={onClose} width="sm:max-w-2xl" title={piece.title}>
      <img src={imageUrl(piece.imageId)} alt={piece.title} className="mx-auto max-h-[60dvh] w-auto rounded-xl border border-line" />
      <p className="mt-3 text-xs text-faint">{KIND_INFO[piece.kind].label} · made by {piece.userName} · {timeAgo(piece.createdAt)}</p>
      <p className="mt-1 text-sm text-muted">{piece.prompt}</p>
      {canEdit && (
        <div className="mt-4 flex gap-2">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} aria-label="Name" />
          <Button disabled={!title.trim() || title === piece.title} loading={busy === 'rename'} onClick={rename}>Rename</Button>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {mine && (piece.kind === 'portrait' || piece.kind === 'npc') && <Button loading={busy === 'portrait'} onClick={usePortrait}><UserRound className="h-4 w-4" />Use as {mine.name}’s portrait</Button>}
        {isDm && <Button loading={busy === 'handout'} onClick={makeHandout}><FileText className="h-4 w-4" />Make a handout</Button>}
        {isDm && <Button loading={busy === 'cover'} disabled={campaign.details.storyCover === piece.id} onClick={useCover}><BookOpenText className="h-4 w-4" />{campaign.details.storyCover === piece.id ? 'Book cover' : 'Use as book cover'}</Button>}
        <a href={imageUrl(piece.imageId)} download={`${piece.title}.jpg`}><Button variant="subtle"><Download className="h-4 w-4" />Download</Button></a>
        <Button variant="subtle" onClick={() => onRemix({ kind: piece.kind, title: piece.title, prompt: piece.prompt })}><Repeat className="h-4 w-4" />Make another like this</Button>
        {canEdit && <Button variant="ghost" className="hover:text-bad" loading={busy === 'delete'} onClick={remove}><Trash2 className="h-4 w-4" />Delete</Button>}
      </div>
    </Drawer>
  );
}

function StyleDrawer({ onClose }: { onClose: () => void }) {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  const [style, setStyle] = useState(campaign.details.artStyle || ART_STYLES[0].text);
  const save = useMutation({
    mutationFn: () => api.patch<Campaign>(`/campaigns/${campaign.id}`, { details: { artStyle: style } }),
    onSuccess: (c) => { qc.setQueryData(keys.campaign(campaign.id), c); toast.success('Art style saved'); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Drawer open onClose={onClose} title="Art style for this campaign" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <p className="mb-3 text-sm text-muted">Every new picture is painted in this style, so the whole campaign looks like one book.</p>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {ART_STYLES.map((s) => (
          <button key={s.label} type="button" onClick={() => setStyle(s.text)} aria-pressed={style === s.text}
            className={cx('cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition touch:py-1.5', style === s.text ? 'border-gold/50 bg-gold/15 text-gold' : 'border-line text-muted hover:text-ink')}>{s.label}</button>
        ))}
      </div>
      <Textarea value={style} onChange={(e) => setStyle(e.target.value)} maxLength={600} className="min-h-[120px]" />
    </Drawer>
  );
}
