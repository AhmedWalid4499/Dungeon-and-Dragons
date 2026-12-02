import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Crosshair, Dices, Eye, EyeOff, ExternalLink, Grid3x3, ImagePlus, Link2, MonitorPlay, MousePointer2, PanelRightClose, PanelRightOpen,
  Plus, Ruler, Settings2, Shuffle, Swords, Trash2, Upload, UserPlus, Users, CloudFog, X,
} from 'lucide-react';
import type { BattleMap, Campaign, GeneratedMapStyle, MapBackground, MapToken } from '@shared/types';
import { TOKEN_COLORS } from '@shared/character';
import { api, errMsg } from '../lib/api';
import { keys, useCombat, useMaps } from '../lib/queries';
import { STYLE_INFO, renderGenerated } from '../lib/mapgen';
import { MapStage, fogAll, patchTokenInCache, type MapTool } from '../components/MapStage';
import { Badge, Button, Empty, Field, Input, Modal, PageLoader, Segmented, Select, Spinner, Toggle, confirmDialog, cx } from '../components/ui';
import { useMonsters } from '../components/monsters';
import { useCampaignCtx } from './context';

export default function BattleMapPage({ panelOpen, onTogglePanel, onOpenTable }: { panelOpen: boolean; onTogglePanel: () => void; onOpenTable: () => void }) {
  const { campaign, isDm } = useCampaignCtx();
  const { data: maps, isLoading } = useMaps(campaign.id);
  if (isLoading || !maps) return <PageLoader />;
  return isDm ? (
    <DmMaps maps={maps} panelOpen={panelOpen} onTogglePanel={onTogglePanel} onOpenTable={onOpenTable} />
  ) : (
    <PlayerMap map={maps[0]} panelOpen={panelOpen} onTogglePanel={onTogglePanel} onOpenTable={onOpenTable} />
  );
}

// ---------- shared bits ----------

function useMapPatch(campaignId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; patch: Partial<BattleMap> }) => api.patch<BattleMap>(`/campaigns/${campaignId}/maps/${v.id}`, v.patch),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: keys.maps(campaignId) });
      const prev = qc.getQueryData<BattleMap[]>(keys.maps(campaignId));
      qc.setQueryData<BattleMap[]>(keys.maps(campaignId), (old) => old?.map((m) => (m.id === v.id ? { ...m, ...v.patch } : m)));
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(keys.maps(campaignId), ctx.prev);
      toast.error(errMsg(e));
    },
    onSuccess: (m) => qc.setQueryData<BattleMap[]>(keys.maps(campaignId), (old) => old?.map((x) => (x.id === m.id ? m : x))),
  });
}

function ToolButton({ active, onClick, label, children }: { active?: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cx('grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg transition', active ? 'bg-gold text-[#1b1305]' : 'text-muted hover:bg-white/10 hover:text-ink')}
    >
      {children}
    </button>
  );
}

function TableButtons({ panelOpen, onTogglePanel, onOpenTable }: { panelOpen: boolean; onTogglePanel: () => void; onOpenTable: () => void }) {
  return (
    <>
      <Button variant="ghost" size="icon-sm" className="hidden xl:inline-flex" onClick={onTogglePanel} title={panelOpen ? 'Hide dice & chat' : 'Show dice & chat'}>
        {panelOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
      </Button>
      <Button variant="ghost" size="icon-sm" className="xl:hidden" onClick={onOpenTable} title="Dice & chat" aria-label="Dice and chat"><Dices className="h-4 w-4" /></Button>
    </>
  );
}

const HELP = 'Drag to pan · scroll or pinch to zoom · double-click to ping';

// ---------- player ----------

function PlayerMap({ map, ...table }: { map?: BattleMap; panelOpen: boolean; onTogglePanel: () => void; onOpenTable: () => void }) {
  const { campaign, me } = useCampaignCtx();
  const { data: combat } = useCombat(campaign.id);
  const [tool, setTool] = useState<MapTool>('select');
  const qc = useQueryClient();
  const mine = campaign.members.find((m) => m.userId === me.id)?.character;
  const place = useMutation({
    mutationFn: () => {
      const free = findFreeCell(map!, Math.floor(map!.cols / 2), Math.floor(map!.rows / 2));
      return api.post<MapToken[]>(`/campaigns/${campaign.id}/maps/${map!.id}/tokens`, { name: mine!.name, color: mine!.color, icon: mine!.icon, x: free[0], y: free[1], side: 'party' });
    },
    onSuccess: (ts) => ts.forEach((t) => patchTokenInCache(qc, campaign.id, map!.id, t)),
    onError: (e) => toast.error(errMsg(e)),
  });

  if (!map) {
    return (
      <div className="grid h-full place-items-center p-6">
        <Empty icon={<Grid3x3 className="h-6 w-6" />} title="No map on the table" body="When your DM shows a battle map it will appear here, live." />
      </div>
    );
  }
  const onMap = !!mine && map.tokens.some((t) => t.characterId === mine.id);
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-line bg-surface/60 px-3 py-2">
        <Grid3x3 className="h-4 w-4 text-gold" />
        <span className="heading truncate font-bold">{map.name}</span>
        <span className="hidden text-xs text-faint md:inline">{HELP}</span>
        <div className="ml-auto flex items-center gap-1">
          {mine && !onMap && <Button size="sm" variant="primary" loading={place.isPending} onClick={() => place.mutate()}><UserPlus className="h-4 w-4" />Place my token</Button>}
          <TableButtons {...table} />
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <MapStage map={map} campaignId={campaign.id} isDm={false} portraits={portraitsOf(campaign)} myCharacterId={mine?.id} myColor={mine?.color} myName={me.displayName} combat={combat} tool={tool} />
        <Palette>
          <ToolButton active={tool === 'select'} onClick={() => setTool('select')} label="Move (drag your token)"><MousePointer2 className="h-4 w-4" /></ToolButton>
          <ToolButton active={tool === 'ruler'} onClick={() => setTool('ruler')} label="Measure distance"><Ruler className="h-4 w-4" /></ToolButton>
          <ToolButton active={tool === 'ping'} onClick={() => setTool('ping')} label="Ping a spot for everyone"><Crosshair className="h-4 w-4" /></ToolButton>
        </Palette>
      </div>
    </div>
  );
}

function Palette({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute left-1/2 top-3 z-10 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-xl border border-line bg-surface/90 p-1 shadow-xl backdrop-blur no-scrollbar" onPointerDown={(e) => e.stopPropagation()}>
      {children}
    </div>
  );
}

function portraitsOf(campaign: Campaign) {
  const out: Record<string, string> = {};
  for (const m of campaign.members) if (m.character?.portrait) out[m.character.id] = m.character.portrait;
  return out;
}

function findFreeCell(map: BattleMap, x0: number, y0: number): [number, number] {
  const taken = new Set(map.tokens.map((t) => `${t.x},${t.y}`));
  for (let r = 0; r < Math.max(map.cols, map.rows); r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const x = x0 + dx;
        const y = y0 + dy;
        if (x >= 0 && y >= 0 && x < map.cols && y < map.rows && !taken.has(`${x},${y}`)) return [x, y];
      }
  return [x0, y0];
}

// ---------- DM ----------

function DmMaps({ maps, ...table }: { maps: BattleMap[]; panelOpen: boolean; onTogglePanel: () => void; onOpenTable: () => void }) {
  const { campaign, me } = useCampaignCtx();
  const qc = useQueryClient();
  const { data: combat } = useCombat(campaign.id);
  const [selectedMap, setSelectedMap] = useState<string | null>(() => campaign.activeMapId ?? maps[0]?.id ?? null);
  const [tool, setTool] = useState<MapTool>('select');
  const [brush, setBrush] = useState(3);
  const [creating, setCreating] = useState(false);
  const [settings, setSettings] = useState(false);
  const [addTokens, setAddTokens] = useState(false);
  const [selectedToken, setSelectedToken] = useState<string | null>(null);
  const map = maps.find((m) => m.id === selectedMap) ?? maps[0];
  const patch = useMapPatch(campaign.id);
  useEffect(() => setSelectedToken(null), [map?.id]);

  const activate = useMutation({
    mutationFn: (active: boolean) => api.post(`/campaigns/${campaign.id}/maps/${map!.id}/activate`, { active }),
    onSuccess: (_r, active) => {
      qc.invalidateQueries({ queryKey: keys.campaign(campaign.id) });
      qc.invalidateQueries({ queryKey: keys.maps(campaign.id) });
      toast.success(active ? 'Your players can now see this map' : 'Map hidden from players');
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/campaigns/${campaign.id}/maps/${id}`),
    onSuccess: () => {
      setSelectedMap(null);
      qc.invalidateQueries({ queryKey: keys.maps(campaign.id) });
      qc.invalidateQueries({ queryKey: keys.campaign(campaign.id) });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const syncCombat = useMutation({
    mutationFn: () => api.post<{ placed: number }>(`/campaigns/${campaign.id}/maps/${map!.id}/sync-combat`),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: keys.maps(campaign.id) });
      toast.success(r.placed ? `Placed ${r.placed} token${r.placed === 1 ? '' : 's'} from the combat tracker` : 'Everyone in the tracker is already on the map');
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (!map) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <Empty
          icon={<Grid3x3 className="h-6 w-6" />}
          title="No battle maps yet"
          body="Generate an original map in one click, upload one you downloaded, or paste an image link. Then show it to your players."
          action={<Button variant="primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />New battle map</Button>}
        />
        <FreeSources className="mt-10" />
        <CreateMapModal open={creating} onClose={() => setCreating(false)} onCreated={(m) => setSelectedMap(m.id)} />
      </div>
    );
  }

  const shown = campaign.activeMapId === map.id;
  const tokenSel = map.tokens.find((t) => t.id === selectedToken);
  const fogTool = tool === 'reveal' || tool === 'hide';

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface/60 px-3 py-2">
        <Select value={map.id} onChange={(e) => setSelectedMap(e.target.value)} className="h-9 w-auto max-w-[220px] py-0 text-sm" aria-label="Choose map">
          {maps.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === campaign.activeMapId ? ' (shown)' : ''}</option>)}
        </Select>
        <Button size="sm" variant="ghost" onClick={() => setCreating(true)}><Plus className="h-4 w-4" /><span className="hidden sm:inline">New map</span></Button>
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant={shown ? 'subtle' : 'primary'} loading={activate.isPending} onClick={() => activate.mutate(!shown)}>
            {shown ? <EyeOff className="h-4 w-4" /> : <MonitorPlay className="h-4 w-4" />}
            {shown ? 'Hide from players' : 'Show to players'}
          </Button>
          <Button size="icon-sm" variant="ghost" title="Map settings" aria-label="Map settings" onClick={() => setSettings(true)}><Settings2 className="h-4 w-4" /></Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title="Delete map"
            aria-label="Delete map"
            onClick={async () => {
              if (await confirmDialog({ title: `Delete "${map.name}"?`, body: 'Its tokens and fog go with it. This cannot be undone.', confirmLabel: 'Delete map', danger: true })) remove.mutate(map.id);
            }}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
          <TableButtons {...table} />
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <MapStage
          map={map}
          campaignId={campaign.id}
          portraits={portraitsOf(campaign)}
          isDm
          myName={me.displayName}
          combat={combat}
          tool={tool}
          brush={brush}
          selectedId={selectedToken}
          onSelect={setSelectedToken}
          onFogPaint={(revealed) => patch.mutate({ id: map.id, patch: { fog: { ...map.fog, revealed } } })}
        />
        <Palette>
          <ToolButton active={tool === 'select'} onClick={() => setTool('select')} label="Select and move tokens"><MousePointer2 className="h-4 w-4" /></ToolButton>
          <ToolButton active={tool === 'ruler'} onClick={() => setTool('ruler')} label="Measure distance"><Ruler className="h-4 w-4" /></ToolButton>
          <ToolButton active={tool === 'ping'} onClick={() => setTool('ping')} label="Ping a spot for everyone"><Crosshair className="h-4 w-4" /></ToolButton>
          <span className="mx-0.5 h-6 w-px shrink-0 bg-line" />
          <ToolButton onClick={() => setAddTokens(true)} label="Add tokens"><UserPlus className="h-4 w-4" /></ToolButton>
          <ToolButton onClick={() => syncCombat.mutate()} label="Place everyone from the combat tracker"><Swords className="h-4 w-4" /></ToolButton>
          <span className="mx-0.5 h-6 w-px shrink-0 bg-line" />
          <ToolButton
            active={map.fog.enabled}
            onClick={() => {
              const enabled = !map.fog.enabled;
              patch.mutate({ id: map.id, patch: { fog: { enabled, revealed: map.fog.revealed || fogAll(map.cols * map.rows, false) } } });
              if (enabled) setTool('reveal');
              else if (fogTool) setTool('select');
            }}
            label={map.fog.enabled ? 'Turn fog of war off' : 'Turn fog of war on'}
          >
            <CloudFog className="h-4 w-4" />
          </ToolButton>
          {map.fog.enabled && (
            <>
              <ToolButton active={tool === 'reveal'} onClick={() => setTool('reveal')} label="Reveal area (paint)"><Eye className="h-4 w-4" /></ToolButton>
              <ToolButton active={tool === 'hide'} onClick={() => setTool('hide')} label="Hide area (paint)"><EyeOff className="h-4 w-4" /></ToolButton>
              {fogTool && (
                <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-white/5 p-0.5">
                  {[1, 3, 5].map((b) => (
                    <button key={b} onClick={() => setBrush(b)} className={cx('h-8 cursor-pointer rounded-md px-2 text-xs font-semibold', brush === b ? 'bg-white/15 text-ink' : 'text-muted')} title={`Brush ${b}×${b}`}>{b}×{b}</button>
                  ))}
                </div>
              )}
              <button className="h-8 shrink-0 cursor-pointer rounded-md px-2 text-xs font-medium text-muted hover:bg-white/10 hover:text-ink" onClick={() => patch.mutate({ id: map.id, patch: { fog: { enabled: true, revealed: fogAll(map.cols * map.rows, true) } } })}>Reveal all</button>
              <button className="h-8 shrink-0 cursor-pointer rounded-md px-2 text-xs font-medium text-muted hover:bg-white/10 hover:text-ink" onClick={() => patch.mutate({ id: map.id, patch: { fog: { enabled: true, revealed: fogAll(map.cols * map.rows, false) } } })}>Hide all</button>
            </>
          )}
        </Palette>
        {!shown && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full border border-line bg-surface/90 px-3 py-1.5 text-xs text-muted shadow-lg backdrop-blur">
            Only you can see this map. Click <b className="text-ink">Show to players</b> when you're ready.
          </div>
        )}
        {tokenSel && <TokenPanel map={map} token={tokenSel} onClose={() => setSelectedToken(null)} />}
      </div>

      <CreateMapModal open={creating} onClose={() => setCreating(false)} onCreated={(m) => setSelectedMap(m.id)} />
      <MapSettingsModal open={settings} onClose={() => setSettings(false)} map={map} />
      <AddTokensModal open={addTokens} onClose={() => setAddTokens(false)} map={map} />
    </div>
  );
}

// ---------- selected token ----------

const SIZES = [
  { v: 1, label: 'Medium / small' },
  { v: 2, label: 'Large' },
  { v: 3, label: 'Huge' },
  { v: 4, label: 'Gargantuan' },
];

function TokenPanel({ map, token, onClose }: { map: BattleMap; token: MapToken; onClose: () => void }) {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  const [name, setName] = useState(token.name);
  useEffect(() => setName(token.name), [token.id, token.name]);
  const update = async (patch: Partial<MapToken>) => {
    const prev = token;
    patchTokenInCache(qc, campaign.id, map.id, { ...token, ...patch });
    try {
      await api.patch(`/campaigns/${campaign.id}/maps/${map.id}/tokens/${token.id}`, patch);
    } catch (e) {
      patchTokenInCache(qc, campaign.id, map.id, prev);
      toast.error(errMsg(e));
    }
  };
  const remove = async () => {
    patchTokenInCache(qc, campaign.id, map.id, token, true);
    onClose();
    try {
      await api.del(`/campaigns/${campaign.id}/maps/${map.id}/tokens/${token.id}`);
    } catch (e) {
      patchTokenInCache(qc, campaign.id, map.id, token);
      toast.error(errMsg(e));
    }
  };
  return (
    <div className="absolute bottom-4 right-4 z-20 w-72 rounded-2xl border border-line-strong bg-surface/95 p-4 shadow-2xl backdrop-blur" onPointerDown={(e) => e.stopPropagation()}>
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted">Token</span>
        <button onClick={onClose} className="cursor-pointer text-faint hover:text-ink" aria-label="Close"><X className="h-4 w-4" /></button>
      </div>
      <Input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== token.name && update({ name: name.trim() })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label="Token name" />
      <div className="mt-3 flex flex-wrap gap-1.5">
        {TOKEN_COLORS.map((c) => (
          <button key={c} onClick={() => update({ color: c })} className={cx('h-6 w-6 cursor-pointer rounded-full transition', token.color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-surface' : 'hover:scale-110')} style={{ background: c }} aria-label={`Colour ${c}`} />
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Select value={token.size} onChange={(e) => update({ size: Number(e.target.value) })} aria-label="Size" className="h-9 py-0 text-sm">
          {SIZES.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
        </Select>
        <Select value={token.side ?? 'enemy'} onChange={(e) => update({ side: e.target.value as MapToken['side'] })} aria-label="Side" className="h-9 py-0 text-sm">
          <option value="enemy">Enemy</option>
          <option value="ally">Ally</option>
          <option value="party">Party</option>
        </Select>
      </div>
      <div className="mt-3 flex items-center justify-between">
        <Toggle size="sm" checked={!!token.hidden} onChange={(v) => update({ hidden: v })} label={<span className="text-sm">Hidden from players</span>} />
        <Button size="icon-sm" variant="danger" onClick={remove} aria-label="Remove token"><Trash2 className="h-4 w-4" /></Button>
      </div>
      <p className="mt-3 text-[11px] text-faint">Tip: arrow keys nudge the selected token.</p>
    </div>
  );
}

// ---------- add tokens ----------

function AddTokensModal({ open, onClose, map }: { open: boolean; onClose: () => void; map: BattleMap }) {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [qty, setQty] = useState(1);
  const [color, setColor] = useState('#ef4444');
  const [size, setSize] = useState(1);
  const [side, setSide] = useState<'enemy' | 'ally' | 'party'>('enemy');
  const [hidden, setHidden] = useState(false);
  const { data: monsters } = useMonsters();
  const heroes = campaign.members.filter((m) => m.character && !map.tokens.some((t) => t.characterId === m.character!.id));
  const add = useMutation({
    mutationFn: (tokens: Partial<MapToken>[]) => api.post<MapToken[]>(`/campaigns/${campaign.id}/maps/${map.id}/tokens`, { tokens }),
    onSuccess: (ts) => {
      ts.forEach((t) => patchTokenInCache(qc, campaign.id, map.id, t));
      toast.success(`Added ${ts.length} token${ts.length === 1 ? '' : 's'}`);
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  function placeMany(list: Partial<MapToken>[], startX: number) {
    const placed: Partial<MapToken>[] = [];
    const temp = { ...map, tokens: [...map.tokens] };
    for (const t of list) {
      const [x, y] = findFreeCell(temp, startX, Math.floor(map.rows / 2));
      placed.push({ ...t, x, y });
      temp.tokens.push({ id: '', name: '', size: 1, color: '', x, y });
    }
    return placed;
  }
  return (
    <Modal open={open} onClose={onClose} title="Add tokens" width="max-w-lg">
      {heroes.length > 0 && (
        <div className="mb-6">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm font-semibold"><Users className="h-4 w-4 text-gold" />Party</span>
            <Button size="sm" variant="subtle" loading={add.isPending} onClick={() => add.mutate(placeMany(heroes.map((m) => ({ name: m.character!.name, color: m.character!.color, icon: m.character!.icon, characterId: m.character!.id, side: 'party' as const })), 2))}>Add all</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {heroes.map((m) => (
              <button key={m.userId} onClick={() => add.mutate(placeMany([{ name: m.character!.name, color: m.character!.color, icon: m.character!.icon, characterId: m.character!.id, side: 'party' }], 2))}
                className="flex cursor-pointer items-center gap-2 rounded-full border border-line bg-surface-2 py-1 pl-1 pr-3 text-sm hover:border-line-strong">
                <span className="grid h-7 w-7 place-items-center rounded-full" style={{ background: m.character!.color }}>{m.character!.icon}</span>
                {m.character!.name}
                <Plus className="h-3.5 w-3.5 text-muted" />
              </button>
            ))}
          </div>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const n = Math.max(1, Math.min(20, qty));
          add.mutate(
            placeMany(
              Array.from({ length: n }, (_, i) => ({ name: n > 1 ? `${name.trim()} ${i + 1}` : name.trim(), color, size, side, hidden })),
              side === 'enemy' ? map.cols - 3 : 2,
            ),
          );
          setName('');
        }}
        className="space-y-4"
      >
        <div className="text-sm font-semibold">Monsters & NPCs</div>
        <div className="grid grid-cols-[1fr_5rem] gap-2">
          <Input value={name} list="map-monster-names" onChange={(e) => {
            setName(e.target.value);
            const m = monsters?.find((x) => x.name.toLowerCase() === e.target.value.trim().toLowerCase());
            if (m) setSize(m.tokenSize);
          }} placeholder="Name (e.g. Goblin Warrior)" aria-label="Token name" />
          <datalist id="map-monster-names">{(monsters ?? []).map((m) => <option key={m.id} value={m.name} />)}</datalist>
          <Input type="number" min={1} max={20} value={qty} onChange={(e) => setQty(Number(e.target.value))} aria-label="How many" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TOKEN_COLORS.map((c) => (
            <button type="button" key={c} onClick={() => setColor(c)} className={cx('h-7 w-7 cursor-pointer rounded-full', color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-surface' : '')} style={{ background: c }} aria-label={`Colour ${c}`} />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Select value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Size">{SIZES.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}</Select>
          <Select value={side} onChange={(e) => setSide(e.target.value as any)} aria-label="Side"><option value="enemy">Enemy</option><option value="ally">Ally</option><option value="party">Party</option></Select>
        </div>
        <Toggle checked={hidden} onChange={setHidden} label={<span className="text-sm">Hidden from players (reveal it later)</span>} />
        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={add.isPending} disabled={!name.trim()}><Plus className="h-4 w-4" />Add to map</Button>
        </div>
      </form>
      <p className="mt-4 text-xs text-faint">Running a fight? Build it on the <b>Monsters</b> page (HP, AC and attacks filled in), then the <Swords className="inline h-3 w-3" /> button places everyone from the combat tracker, with HP bars and turn highlights.</p>
    </Modal>
  );
}

// ---------- create ----------

type Source = 'generate' | 'upload' | 'link' | 'blank';

function Thumb({ style, seed }: { style: GeneratedMapStyle; seed: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const id = window.setTimeout(() => {
      const info = STYLE_INFO[style];
      const big = renderGenerated(style, seed, info.cols, info.rows);
      const small = document.createElement('canvas');
      small.width = 300;
      small.height = Math.round((300 * big.height) / big.width);
      small.getContext('2d')!.drawImage(big, 0, 0, small.width, small.height);
      if (live) setSrc(small.toDataURL('image/jpeg', 0.8));
    }, 10);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [style, seed]);
  return src ? <img src={src} alt="" className="aspect-[4/3] w-full rounded-lg object-cover" /> : <div className="grid aspect-[4/3] w-full place-items-center rounded-lg bg-surface-3"><Spinner /></div>;
}

function useImageSize(src: string | null) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    setSize(null);
    setError(false);
    if (!src) return;
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => setSize({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => setError(true);
    img.src = src;
  }, [src]);
  return { size, error };
}

function CreateMapModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (m: BattleMap) => void }) {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  const [source, setSource] = useState<Source>('generate');
  const [name, setName] = useState('');
  const [style, setStyle] = useState<GeneratedMapStyle>('dungeon');
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9));
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [across, setAcross] = useState(0);
  const [blank, setBlank] = useState({ cols: 24, rows: 18 });
  const [show, setShow] = useState(true);
  const fileUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => void (fileUrl && URL.revokeObjectURL(fileUrl)), [fileUrl]);
  const imgSrc = source === 'upload' ? fileUrl : source === 'link' && /^https?:\/\//.test(url) ? url : null;
  const { size, error } = useImageSize(imgSrc);
  useEffect(() => {
    if (size) setAcross(Math.max(4, Math.round(size.w / 70)));
  }, [size]);
  const fileInput = useRef<HTMLInputElement>(null);

  const create = useMutation({
    mutationFn: async () => {
      let background: MapBackground = { kind: 'none' };
      let cols = blank.cols;
      let rows = blank.rows;
      let cellPx = 64;
      if (source === 'generate') {
        background = { kind: 'generated', style, seed };
        cols = STYLE_INFO[style].cols;
        rows = STYLE_INFO[style].rows;
      } else if (source === 'upload' || source === 'link') {
        if (!size) throw new Error(source === 'upload' ? 'Choose an image first.' : 'That link did not load an image.');
        cols = Math.max(4, Math.min(120, across));
        cellPx = size.w / cols;
        rows = Math.max(4, Math.min(120, Math.round(size.h / cellPx)));
        cellPx = Math.round(cellPx);
        if (source === 'upload') {
          const r = await api.upload<{ id: string }>(`/campaigns/${campaign.id}/images`, file!);
          background = { kind: 'image', imageId: r.id };
        } else background = { kind: 'url', url };
      }
      const fallback = source === 'generate' ? `${STYLE_INFO[style].label} #${String(seed).slice(-3)}` : source === 'upload' ? file!.name.replace(/\.[^.]+$/, '') : 'Battle map';
      return api.post<BattleMap>(`/campaigns/${campaign.id}/maps`, {
        name: name.trim() || fallback, background, cols, rows, cellPx, activate: show,
        fog: { enabled: false, revealed: '' },
      });
    },
    onSuccess: (m) => {
      qc.invalidateQueries({ queryKey: keys.maps(campaign.id) });
      qc.invalidateQueries({ queryKey: keys.campaign(campaign.id) });
      onCreated(m);
      onClose();
      setName('');
      setFile(null);
      setUrl('');
      toast.success(show ? 'Map created and shown to your players' : 'Map created');
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New battle map"
      width="max-w-2xl"
      footer={
        <>
          <div className="mr-auto"><Toggle size="sm" checked={show} onChange={setShow} label={<span className="text-sm">Show to players right away</span>} /></div>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={create.isPending} onClick={() => create.mutate()}>Create map</Button>
        </>
      }
    >
      <div className="space-y-5">
        <Segmented
          value={source}
          onChange={setSource}
          options={[
            { value: 'generate', label: <span className="flex items-center gap-1.5"><Shuffle className="h-3.5 w-3.5" />Generate</span> },
            { value: 'upload', label: <span className="flex items-center gap-1.5"><Upload className="h-3.5 w-3.5" />Upload</span> },
            { value: 'link', label: <span className="flex items-center gap-1.5"><Link2 className="h-3.5 w-3.5" />Link</span> },
            { value: 'blank', label: <span className="flex items-center gap-1.5"><Grid3x3 className="h-3.5 w-3.5" />Blank</span> },
          ]}
        />
        {source === 'generate' && (
          <div>
            <div className="grid grid-cols-2 gap-3">
              {(Object.keys(STYLE_INFO) as GeneratedMapStyle[]).map((s) => (
                <button key={s} onClick={() => setStyle(s)} className={cx('cursor-pointer rounded-xl border p-2 text-left transition', style === s ? 'border-gold bg-gold/10' : 'border-line hover:border-line-strong')}>
                  <Thumb style={s} seed={seed} />
                  <div className="mt-2 px-1 text-sm font-semibold">{STYLE_INFO[s].label}</div>
                  <div className="px-1 text-xs text-muted">{STYLE_INFO[s].blurb} · {STYLE_INFO[s].cols}×{STYLE_INFO[s].rows}</div>
                </button>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-xs text-faint">Original maps drawn by the app. Every roll is different.</p>
              <Button size="sm" variant="subtle" onClick={() => setSeed(Math.floor(Math.random() * 1e9))}><Shuffle className="h-3.5 w-3.5" />Roll new maps</Button>
            </div>
          </div>
        )}
        {source === 'upload' && (
          <div>
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <button onClick={() => fileInput.current?.click()} className="flex w-full cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line px-4 py-8 text-center hover:border-gold/50">
              {fileUrl ? <img src={fileUrl} alt="" className="max-h-48 rounded-lg" /> : <ImagePlus className="h-8 w-8 text-gold" />}
              <span className="text-sm font-medium">{file ? file.name : 'Choose a map image'}</span>
              <span className="text-xs text-faint">PNG, JPG, WEBP or GIF, up to 15 MB</span>
            </button>
          </div>
        )}
        {source === 'link' && (
          <Field label="Image link" hint="A direct link to an image (ends in .png, .jpg or .webp). Some sites block sharing; if it doesn't load, download it and upload instead.">
            <Input value={url} onChange={(e) => setUrl(e.target.value.trim())} placeholder="https://…/map.jpg" />
          </Field>
        )}
        {(source === 'upload' || source === 'link') && imgSrc && (
          error ? <p className="rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">That image could not be loaded.</p>
          : size ? (
            <Field label="How many squares wide is this map?" hint={`Image is ${size.w}×${size.h}px, so that's ${Math.round(size.w / Math.max(1, across))}px per square and about ${Math.round(size.h / (size.w / Math.max(1, across)))} squares tall. You can fine-tune the grid later in map settings.`}>
              <Input type="number" min={4} max={120} value={across} onChange={(e) => setAcross(Number(e.target.value))} className="w-32" />
            </Field>
          ) : <div className="flex items-center gap-2 text-sm text-muted"><Spinner className="h-4 w-4" />Loading image…</div>
        )}
        {source === 'blank' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Squares wide"><Input type="number" min={4} max={120} value={blank.cols} onChange={(e) => setBlank({ ...blank, cols: Number(e.target.value) })} /></Field>
            <Field label="Squares tall"><Input type="number" min={4} max={120} value={blank.rows} onChange={(e) => setBlank({ ...blank, rows: Number(e.target.value) })} /></Field>
          </div>
        )}
        <Field label="Map name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. The flooded crypt" /></Field>
        {(source === 'upload' || source === 'link') && <FreeSources compact />}
      </div>
    </Modal>
  );
}

const SOURCES = [
  { name: '2-Minute Tabletop', url: 'https://2minutetabletop.com', note: 'Hundreds of free battle maps and tokens' },
  { name: 'Dyson Logos', url: 'https://dysonlogos.blog', note: 'Hand-drawn dungeon maps, free to use' },
  { name: 'r/battlemaps', url: 'https://www.reddit.com/r/battlemaps/', note: 'Community-shared maps, many with gridded versions' },
  { name: 'Forgotten Adventures', url: 'https://www.forgotten-adventures.net', note: 'Free maps and map-making assets' },
  { name: 'Tom Cartos', url: 'https://www.tomcartos.com', note: 'Free map packs alongside paid ones' },
  { name: "Watabou's generators", url: 'https://watabou.github.io', note: 'Free generators for dungeons, caves and towns' },
  { name: 'Dungeon Scrawl', url: 'https://www.dungeonscrawl.com', note: 'Draw your own map in the browser, free' },
];

function FreeSources({ compact, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cx('rounded-2xl border border-line bg-surface-2/50 p-4', className)}>
      <div className="text-sm font-semibold">Where to find free maps</div>
      <p className="mt-1 text-xs text-muted">Download a map you like, then add it with <b className="text-ink">Upload</b>. Check each creator's terms; free maps are generally fine for home games.</p>
      <div className={cx('mt-3 grid gap-2', compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3')}>
        {SOURCES.map((s) => (
          <a key={s.url} href={s.url} target="_blank" rel="noreferrer noopener" className="group rounded-xl border border-line bg-surface px-3 py-2 transition hover:border-gold/40">
            <div className="flex items-center gap-1.5 text-sm font-medium group-hover:text-gold">{s.name}<ExternalLink className="h-3 w-3 text-faint" /></div>
            <div className="text-xs text-muted">{s.note}</div>
          </a>
        ))}
      </div>
    </div>
  );
}

// ---------- settings ----------

function MapSettingsModal({ open, onClose, map }: { open: boolean; onClose: () => void; map: BattleMap }) {
  const { campaign } = useCampaignCtx();
  const patch = useMapPatch(campaign.id);
  const [f, setF] = useState(map);
  useEffect(() => {
    if (open) setF(map);
  }, [open, map.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasImage = map.background.kind === 'image' || map.background.kind === 'url';
  const src = map.background.kind === 'image' ? `/api/images/${map.background.imageId}` : map.background.kind === 'url' ? map.background.url : null;
  const { size } = useImageSize(open ? src : null);
  const num = (k: keyof BattleMap) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });

  function fitToImage(cols: number) {
    if (!size || cols < 1) return setF({ ...f, cols });
    const cellPx = size.w / cols;
    setF({ ...f, cols, cellPx: Math.round(cellPx), rows: Math.round(size.h / cellPx), offsetX: 0, offsetY: 0 });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Map settings"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={patch.isPending}
            onClick={() => {
              const resized = f.cols !== map.cols || f.rows !== map.rows;
              patch.mutate(
                {
                  id: map.id,
                  patch: {
                    name: f.name, cols: f.cols, rows: f.rows, cellPx: f.cellPx, offsetX: f.offsetX, offsetY: f.offsetY,
                    showGrid: f.showGrid, gridOpacity: f.gridOpacity, feetPerCell: f.feetPerCell,
                    // Resizing the grid resets fog, since cells no longer line up.
                    ...(resized ? { fog: { enabled: map.fog.enabled, revealed: fogAll(f.cols * f.rows, false) } } : {}),
                  },
                },
                { onSuccess: onClose },
              );
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        {hasImage ? (
          <>
            <Field label="Squares wide" hint={size ? `Image is ${size.w}×${size.h}px. Changing this re-fits the grid to the image.` : undefined}>
              <Input type="number" min={4} max={120} value={f.cols} onChange={(e) => fitToImage(Number(e.target.value))} />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Px per square"><Input type="number" min={10} max={400} value={f.cellPx} onChange={num('cellPx')} /></Field>
              <Field label="Nudge X (px)"><Input type="number" value={f.offsetX} onChange={num('offsetX')} /></Field>
              <Field label="Nudge Y (px)"><Input type="number" value={f.offsetY} onChange={num('offsetY')} /></Field>
            </div>
            <Field label="Squares tall"><Input type="number" min={4} max={120} value={f.rows} onChange={num('rows')} /></Field>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Squares wide"><Input type="number" min={4} max={120} value={f.cols} onChange={num('cols')} /></Field>
            <Field label="Squares tall"><Input type="number" min={4} max={120} value={f.rows} onChange={num('rows')} /></Field>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Feet per square"><Input type="number" min={1} max={100} value={f.feetPerCell} onChange={num('feetPerCell')} /></Field>
          <Field label={`Grid strength (${Math.round(f.gridOpacity * 100)}%)`}>
            <input type="range" min={0} max={1} step={0.05} value={f.gridOpacity} onChange={(e) => setF({ ...f, gridOpacity: Number(e.target.value) })} className="w-full accent-[var(--color-gold)]" />
          </Field>
        </div>
        <Toggle checked={f.showGrid} onChange={(v) => setF({ ...f, showGrid: v })} label={<span className="text-sm">Show grid</span>} />
        {(f.cols !== map.cols || f.rows !== map.rows) && map.fog.enabled && <Badge tone="warn">Changing the grid size will reset the fog of war.</Badge>}
      </div>
    </Modal>
  );
}
