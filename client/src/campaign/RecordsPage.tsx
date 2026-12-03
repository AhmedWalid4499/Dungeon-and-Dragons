import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Eye, EyeOff, Lock, Plus, Search, Trash2 } from 'lucide-react';
import type { CampaignRecord, RecordKind } from '@shared/types';
import { useRecordMutations, useRecordsOf } from '../lib/queries';
import { Badge, Button, Drawer, Empty, Field, Input, PageHeader, Select, Textarea, Toggle, confirmDialog, cx, toneFor, toneBg } from '../components/ui';
import { CONFIGS, type KindConfig, type ListKind } from './recordConfigs';
import { useCampaignCtx } from './context';

export default function RecordsPage({ kind }: { kind: ListKind }) {
  const cfg = CONFIGS[kind];
  const { campaign, isDm } = useCampaignCtx();
  const { data: records, isLoading } = useRecordsOf(campaign.id, kind);
  const { create, update, remove } = useRecordMutations(campaign.id);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<string>('All');
  const [editing, setEditing] = useState<CampaignRecord | 'new' | null>(null);

  const list = useMemo(() => {
    let out = [...(records ?? [])];
    if (cfg.sort) out.sort(cfg.sort);
    if (filter !== 'All' && cfg.filterKey) out = out.filter((r) => (r.data[cfg.filterKey!] ?? '') === filter);
    const q = query.trim().toLowerCase();
    if (q) out = out.filter((r) => Object.values(r.data).some((v) => String(v ?? '').toLowerCase().includes(q)));
    return out;
  }, [records, cfg, filter, query]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of records ?? []) if (cfg.filterKey) c[r.data[cfg.filterKey] ?? ''] = (c[r.data[cfg.filterKey] ?? ''] ?? 0) + 1;
    return c;
  }, [records, cfg]);

  const Icon = cfg.icon;
  const current = editing === 'new' ? null : editing ? records?.find((r) => r.id === editing.id) ?? editing : null;

  return (
    <div>
      <PageHeader
        icon={<Icon className="h-7 w-7" />}
        title={isDm ? cfg.title : cfg.playerTitle ?? cfg.title}
        subtitle={isDm ? cfg.description : cfg.playerDescription ?? cfg.description}
        actions={isDm && <Button variant="primary" onClick={() => setEditing('new')}><Plus className="h-4 w-4" />Add {cfg.singular}</Button>}
      />

      {(records?.length ?? 0) > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${cfg.title.toLowerCase()}…`} className="pl-9" />
          </div>
          {cfg.filterOptions && (
            <div className="no-scrollbar flex max-w-full gap-1.5 overflow-x-auto">
              {['All', ...cfg.filterOptions].map((o) => (
                <button key={o} onClick={() => setFilter(o)}
                  className={cx('flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition', filter === o ? 'border-gold/50 bg-gold/10 text-gold-soft' : 'border-line text-muted hover:text-ink')}>
                  {o !== 'All' && <span className={cx('h-1.5 w-1.5 rounded-full', toneBg[o === 'Yes' ? 'ok' : o === 'No' ? 'idle' : toneFor(o)])} />}
                  {o === 'Yes' ? 'Visited' : o === 'No' ? 'Not visited' : o}
                  <span className="text-faint">{o === 'All' ? records?.length : counts[o] ?? 0}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-32" />)}</div>
      ) : !records?.length ? (
        <Empty icon={<Icon className="h-6 w-6" />} title={isDm ? `No ${cfg.title.toLowerCase()} yet` : 'Nothing here yet'}
          body={isDm ? cfg.description : 'Your DM will add entries here as the story unfolds.'}
          action={isDm && <Button variant="primary" onClick={() => setEditing('new')}><Plus className="h-4 w-4" />Add the first {cfg.singular}</Button>} />
      ) : list.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted">No matches.</p>
      ) : cfg.layout === 'timeline' ? (
        <Timeline cfg={cfg} list={list} onOpen={setEditing} isDm={isDm} onToggleReveal={(r) => update.mutate({ id: r.id, data: { revealed: r.data.revealed === false } })} />
      ) : cfg.layout === 'table' ? (
        <LootTable cfg={cfg} list={list} all={records} onOpen={setEditing} />
      ) : (
        <motion.div layout className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          <AnimatePresence>
            {list.map((r) => (
              <RecordCard key={r.id} cfg={cfg} r={r} isDm={isDm} onOpen={() => setEditing(r)} onToggleReveal={() => update.mutate({ id: r.id, data: { revealed: r.data.revealed === false } })} />
            ))}
          </AnimatePresence>
        </motion.div>
      )}

      <RecordDrawer
        cfg={cfg}
        open={!!editing}
        record={current}
        isDm={isDm}
        defaults={cfg.defaults(records ?? [])}
        onClose={() => setEditing(null)}
        onSave={async (data) => {
          if (current) await update.mutateAsync({ id: current.id, data });
          else await create.mutateAsync({ kind, data });
          setEditing(null);
        }}
        onDelete={current ? async () => {
          const ok = await confirmDialog({ title: `Delete this ${cfg.singular}?`, body: 'This cannot be undone.', confirmLabel: 'Delete', danger: true });
          if (ok) { remove.mutate(current.id); setEditing(null); }
        } : undefined}
      />
    </div>
  );
}

function RevealButton({ r, onToggle }: { r: CampaignRecord; onToggle: () => void }) {
  const hidden = r.data.revealed === false;
  return (
    <button onClick={(e) => { e.stopPropagation(); onToggle(); }} title={hidden ? 'Hidden from players. Click to reveal' : 'Visible to players. Click to hide'}
      className={cx('grid h-7 w-7 cursor-pointer place-items-center rounded-lg transition', hidden ? 'bg-white/5 text-faint hover:text-ink' : 'text-muted hover:bg-white/5 hover:text-ink')}>
      {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
    </button>
  );
}

function RecordCard({ cfg, r, isDm, onOpen, onToggleReveal }: { cfg: KindConfig; r: CampaignRecord; isDm: boolean; onOpen: () => void; onToggleReveal: () => void }) {
  const d = r.data;
  const hidden = d.revealed === false;
  const dead = d.status === 'Dead';
  const preview = cfg.preview?.(d);
  return (
    <motion.div layout initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.18 }}>
      <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => e.key === 'Enter' && onOpen()}
        className={cx('card card-hover relative h-full cursor-pointer p-4', hidden && 'border-dashed opacity-70', dead && 'opacity-60 grayscale')}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h3 className={cx('truncate font-semibold', dead && 'line-through')}>{d[cfg.titleKey] || <span className="text-faint">Untitled</span>}</h3>
            {cfg.subtitle(d) && <p className="mt-0.5 truncate text-xs text-muted">{cfg.subtitle(d)}</p>}
          </div>
          {isDm && cfg.revealable && <RevealButton r={r} onToggle={onToggleReveal} />}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {cfg.badges(d).map((b, i) => <Badge key={i} tone={b.tone} dot>{b.label}</Badge>)}
          {hidden && <Badge tone="idle"><EyeOff className="h-3 w-3" />Hidden</Badge>}
        </div>
        {preview && <p className="mt-3 line-clamp-3 text-sm text-muted">{preview}</p>}
      </div>
    </motion.div>
  );
}

function Timeline({ cfg, list, onOpen, isDm, onToggleReveal }: { cfg: KindConfig; list: CampaignRecord[]; onOpen: (r: CampaignRecord) => void; isDm: boolean; onToggleReveal: (r: CampaignRecord) => void }) {
  const newest = Math.max(...list.map((r) => Number(r.data.number) || 0));
  return (
    <div className="relative space-y-4 pl-8 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-gradient-to-b before:from-gold/60 before:to-line">
      {list.map((r, i) => {
        const d = r.data;
        const isNewest = Number(d.number) === newest;
        return (
          <motion.div key={r.id} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 8) * 0.04 }} className="relative">
            <div className={cx('absolute -left-8 top-4 grid h-7 w-7 place-items-center rounded-full border text-[11px] font-bold', isNewest ? 'border-gold bg-gold text-[#1b1305] animate-pulse-gold' : 'border-line-strong bg-surface-2 text-muted')}>{d.number ?? '?'}</div>
            <div role="button" tabIndex={0} onClick={() => onOpen(r)} onKeyDown={(e) => e.key === 'Enter' && onOpen(r)}
              className={cx('card card-hover cursor-pointer p-5', isNewest && 'border-gold/40 bg-gold/[0.04]', d.revealed === false && 'border-dashed opacity-70')}>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="heading text-lg font-semibold">{d.title || `Session ${d.number}`}</h3>
                    {isNewest && <Badge tone="gold">Latest</Badge>}
                    {cfg.badges(d).map((b, j) => <Badge key={j} tone={b.tone}>{b.label}</Badge>)}
                  </div>
                  <p className="mt-0.5 text-xs text-muted">{cfg.subtitle(d)}</p>
                </div>
                {isDm && <RevealButton r={r} onToggle={() => onToggleReveal(r)} />}
              </div>
              {d.summary && <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-ink/90">{d.summary}</p>}
              {d.cliffhanger && (
                <div className="mt-3 rounded-xl border-l-2 border-gold/60 bg-gold/[0.06] px-3 py-2 text-sm italic text-gold-soft">“{d.cliffhanger}”</div>
              )}
              {isDm && d.dmNotes && <p className="mt-3 flex items-start gap-2 text-xs text-muted"><Lock className="mt-0.5 h-3 w-3 shrink-0" />{d.dmNotes}</p>}
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}

function LootTable({ list, all, onOpen }: { cfg: KindConfig; list: CampaignRecord[]; all: CampaignRecord[]; onOpen: (r: CampaignRecord) => void }) {
  const held = all.filter((r) => (r.data.status ?? 'Held') === 'Held');
  const gold = held.filter((r) => r.data.type === 'Gold').reduce((s, r) => s + (Number(r.data.value) || 0), 0);
  const items = held.filter((r) => r.data.type !== 'Gold').reduce((s, r) => s + (Number(r.data.value) || 0), 0);
  const magic = held.filter((r) => r.data.type === 'Magic item' || r.data.attunement === 'Yes').length;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <div className="card p-4"><div className="text-xs uppercase tracking-wider text-muted">Gold held</div><div className="mt-1 text-2xl font-bold text-gold">{gold.toLocaleString()} <span className="text-sm text-muted">gp</span></div></div>
        <div className="card p-4"><div className="text-xs uppercase tracking-wider text-muted">Items value</div><div className="mt-1 text-2xl font-bold">{items.toLocaleString()} <span className="text-sm text-muted">gp</span></div></div>
        <div className="card p-4"><div className="text-xs uppercase tracking-wider text-muted">Magic items</div><div className="mt-1 text-2xl font-bold text-arcane">{magic}</div></div>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-muted">
              <th className="px-4 py-3 font-medium">Item</th><th className="px-4 py-3 font-medium">Type</th><th className="px-4 py-3 font-medium">Held by</th>
              <th className="px-4 py-3 text-right font-medium">Value</th><th className="px-4 py-3 font-medium">Session</th><th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} onClick={() => onOpen(r)} className="cursor-pointer border-b border-line/60 transition last:border-0 hover:bg-white/[0.03]">
                <td className="px-4 py-3 font-medium">{r.data.item}{r.data.attunement === 'Yes' && <Badge tone="arcane" className="ml-2">Attune</Badge>}</td>
                <td className="px-4 py-3 text-muted">{r.data.type}</td>
                <td className="px-4 py-3 text-muted">{r.data.heldBy}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.data.value ? `${Number(r.data.value).toLocaleString()} gp` : '—'}</td>
                <td className="px-4 py-3 text-muted">{r.data.session || '—'}</td>
                <td className="px-4 py-3"><Badge dot>{r.data.status || 'Held'}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RecordDrawer({ cfg, open, record, isDm, defaults, onClose, onSave, onDelete }: {
  cfg: KindConfig; open: boolean; record: CampaignRecord | null; isDm: boolean; defaults: Record<string, any>;
  onClose: () => void; onSave: (d: Record<string, any>) => Promise<void>; onDelete?: () => void;
}) {
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) setForm(record ? { ...record.data } : { ...defaults });
  }, [open, record?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const title = record ? record.data[cfg.titleKey] || `Untitled ${cfg.singular}` : `New ${cfg.singular}`;

  if (!isDm) {
    return (
      <Drawer open={open} onClose={onClose} title={title}>
        {record && (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-1.5">{cfg.badges(record.data).map((b, i) => <Badge key={i} tone={b.tone} dot>{b.label}</Badge>)}</div>
            {cfg.fields.filter((f) => !f.dmOnly && f.key !== cfg.titleKey && record.data[f.key] !== undefined && record.data[f.key] !== '').map((f) => (
              <div key={f.key}>
                <div className="label">{f.label}</div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed">{String(record.data[f.key])}</p>
              </div>
            ))}
          </div>
        )}
      </Drawer>
    );
  }

  async function save() {
    setSaving(true);
    try {
      const data: Record<string, any> = {};
      for (const f of cfg.fields) {
        const v = form[f.key];
        data[f.key] = f.type === 'number' ? (v === '' || v == null ? '' : Number(v)) : v ?? '';
      }
      if (cfg.revealable) data.revealed = form.revealed !== false;
      await onSave(data);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer open={open} onClose={onClose} title={title}
      footer={
        <>
          {onDelete && <Button variant="ghost" className="mr-auto hover:text-bad" onClick={onDelete}><Trash2 className="h-4 w-4" />Delete</Button>}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={saving}>{record ? 'Save changes' : `Add ${cfg.singular}`}</Button>
        </>
      }>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {cfg.revealable && (
          <div className="rounded-xl border border-line bg-surface-2/60 p-3 sm:col-span-2">
            <Toggle checked={form.revealed !== false} onChange={(v) => setForm({ ...form, revealed: v })}
              label={<span className="text-sm">{form.revealed !== false ? 'Visible to players' : 'Hidden from players'}<span className="block text-xs text-muted">{form.revealed !== false ? 'Players can see this (secret fields stay hidden).' : 'Only you can see this until you reveal it.'}</span></span>} />
          </div>
        )}
        {cfg.fields.map((f) => (
          <Field key={f.key} className={f.wide ? 'sm:col-span-2' : ''}
            label={f.label}
            hint={f.dmOnly ? <span className="flex items-center gap-1 text-gold/80"><Lock className="h-3 w-3" />Only you can see this</span> : undefined}>
            {f.type === 'textarea' ? (
              <Textarea value={form[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} className={f.dmOnly ? 'border-gold/20' : ''} />
            ) : f.type === 'select' ? (
              <Select value={form[f.key] ?? ''} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
                <option value="">—</option>
                {f.options!.map((o) => <option key={o}>{o}</option>)}
              </Select>
            ) : (
              <Input type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} value={form[f.key] ?? ''} placeholder={f.placeholder}
                autoFocus={!record && f.key === cfg.titleKey} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} className={f.dmOnly ? 'border-gold/20' : ''} />
            )}
          </Field>
        ))}
        <button type="submit" className="hidden" />
      </form>
    </Drawer>
  );
}
