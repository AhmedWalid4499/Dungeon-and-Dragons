import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Music, Square, Volume2, VolumeX } from 'lucide-react';
import type { Ambience, Campaign } from '@shared/types';
import { MOODS, moodInfo } from '@shared/ambience';
import { api, errMsg } from '../lib/api';
import { keys } from '../lib/queries';
import { setAmbience, setAmbienceMuted, setAmbienceVolume, stopAmbience, unlockAmbience, useAmbience } from '../lib/ambience';
import { Button, Modal, cx } from './ui';

/** Keep this device's sound in step with the campaign's mood. */
export function useAmbienceSync(ambience: Ambience | null) {
  useEffect(() => { setAmbience(ambience); }, [ambience?.mood, ambience?.volume]);
  useEffect(() => () => stopAmbience(), []);
}

/** A small floating control: what's playing, tap to listen, mute and volume for this device. */
export function AmbiencePill({ campaign, isDm, onPick }: { campaign: Campaign; isDm: boolean; onPick: () => void }) {
  const s = useAmbience();
  const [open, setOpen] = useState(false);
  const mood = campaign.ambience ? moodInfo(campaign.ambience.mood) : null;
  if (!mood) return null;
  return (
    <div className="no-print fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-4 z-30 lg:left-[17rem]">
      {open && (
        <div className="mb-2 w-64 rounded-2xl border border-line-strong bg-surface p-3 shadow-2xl">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Sound on this device</p>
          <label className="flex items-center gap-2">
            <VolumeX className="h-4 w-4 text-faint" />
            <input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => setAmbienceVolume(Number(e.target.value))} className="h-8 flex-1 accent-[#e9b44c]" aria-label="Volume" />
            <Volume2 className="h-4 w-4 text-faint" />
          </label>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="subtle" className="flex-1 justify-center" onClick={() => setAmbienceMuted(!s.muted)}>{s.muted ? <><Volume2 className="h-4 w-4" />Unmute</> : <><VolumeX className="h-4 w-4" />Mute here</>}</Button>
            {isDm && <Button size="sm" variant="subtle" className="flex-1 justify-center" onClick={() => { setOpen(false); onPick(); }}><Music className="h-4 w-4" />Change</Button>}
          </div>
        </div>
      )}
      <button onClick={() => (s.blocked && !s.muted ? unlockAmbience() : setOpen((o) => !o))}
        className={cx('flex h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-medium shadow-lg backdrop-blur-xl transition',
          s.blocked && !s.muted ? 'animate-pulse-gold border-gold/60 bg-gold/20 text-gold-soft' : 'border-line-strong bg-surface/90 text-ink hover:border-gold/40')}>
        <span aria-hidden>{mood.emoji}</span>
        <span className="max-w-[9rem] truncate">{s.blocked && !s.muted ? 'Tap to hear the sound' : mood.label}</span>
        {s.muted ? <VolumeX className="h-4 w-4 text-faint" /> : s.playing ? <EqBars /> : null}
      </button>
    </div>
  );
}

function EqBars() {
  return (
    <span className="flex h-3 items-end gap-[2px]" aria-hidden>
      {[0, 1, 2].map((i) => <span key={i} className="w-[3px] animate-pulse rounded-full bg-gold" style={{ height: `${[60, 100, 40][i]}%`, animationDelay: `${i * 0.2}s` }} />)}
    </span>
  );
}

/** The DM chooses the table's mood. */
export function MoodPicker({ campaign, open, onClose }: { campaign: Campaign; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [volume, setVolume] = useState(campaign.ambience?.volume ?? 0.6);
  const [busy, setBusy] = useState('');
  async function choose(mood: string | null) {
    setBusy(mood ?? 'stop');
    unlockAmbience();
    try {
      const r = await api.post<{ ambience: Ambience | null }>(`/campaigns/${campaign.id}/ambience`, { mood, volume });
      qc.setQueryData<Campaign>(keys.campaign(campaign.id), (old) => (old ? { ...old, ambience: r.ambience } : old));
      if (!mood) onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy('');
    }
  }
  const groups = ['Places', 'Weather', 'Music'] as const;
  return (
    <Modal open={open} onClose={onClose} width="max-w-xl" title={<span className="flex items-center gap-2"><Music className="h-5 w-5 text-gold" />Background sound</span>}
      footer={campaign.ambience ? <Button variant="danger" loading={busy === 'stop'} onClick={() => choose(null)}><Square className="h-4 w-4" />Stop the sound</Button> : undefined}>
      <p className="mb-4 text-sm text-muted">Pick a mood and it plays quietly on everyone’s device. Each person can turn it down or mute it for themselves.</p>
      <div className="space-y-4">
        {groups.map((g) => (
          <div key={g}>
            <p className="label">{g}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {MOODS.filter((m) => m.group === g).map((m) => {
                const on = campaign.ambience?.mood === m.id;
                return (
                  <button key={m.id} onClick={() => choose(m.id)} disabled={!!busy} aria-pressed={on}
                    className={cx('flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm transition', on ? 'border-gold/60 bg-gold/15 text-gold-soft' : 'border-line hover:border-line-strong hover:bg-white/[0.03]')}>
                    <span className="text-lg" aria-hidden>{m.emoji}</span><span className="min-w-0 flex-1 leading-tight">{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <label className="block">
          <span className="label">Loudness for everyone</span>
          <input type="range" min={0.1} max={1} step={0.05} value={volume} onChange={(e) => setVolume(Number(e.target.value))}
            onPointerUp={() => campaign.ambience && choose(campaign.ambience.mood)} onKeyUp={() => campaign.ambience && choose(campaign.ambience.mood)}
            className="h-8 w-full accent-[#e9b44c]" />
        </label>
      </div>
    </Modal>
  );
}
