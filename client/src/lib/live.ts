import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { getSocket, useSocketEvent } from './socket';
import { keys } from './queries';
import { clipUrl, getVoiceSettings, playClip } from './voice';
import type { Ambience, BattleMap, Campaign, CombatState, FeedItem, MapToken } from '@shared/types';

/** Subscribe to a campaign's live events and keep React Query caches fresh. */
export function useCampaignLive(campaignId: string, myUserId?: string) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [online, setOnline] = useState<string[]>([]);

  useEffect(() => {
    const s = getSocket();
    const join = () =>
      s.emit('campaign:join', campaignId, (r: { ok: boolean; online?: string[] }) => {
        if (r?.online) setOnline(r.online);
        // Catch up on anything missed while disconnected.
        if (r?.ok) {
          qc.invalidateQueries({ queryKey: keys.feed(campaignId) });
          qc.invalidateQueries({ queryKey: keys.combat(campaignId) });
        }
      });
    if (s.connected) join();
    s.on('connect', join);
    return () => {
      s.off('connect', join);
      s.emit('campaign:leave');
    };
  }, [campaignId, qc]);

  const forThis = (p: { campaignId?: string }) => !p?.campaignId || p.campaignId === campaignId;

  useSocketEvent('presence', useCallback((p: { campaignId: string; online: string[] }) => forThis(p) && setOnline(p.online), [campaignId]));
  useSocketEvent('records:changed', useCallback((p: any) => forThis(p) && qc.invalidateQueries({ queryKey: keys.records(campaignId) }), [campaignId, qc]));
  useSocketEvent('members:changed', useCallback((p: any) => {
    if (!forThis(p)) return;
    qc.invalidateQueries({ queryKey: keys.campaign(campaignId) });
    qc.invalidateQueries({ queryKey: keys.campaigns });
  }, [campaignId, qc]));
  useSocketEvent('campaign:changed', useCallback((p: any) => forThis(p) && qc.invalidateQueries({ queryKey: keys.campaign(campaignId) }), [campaignId, qc]));
  useSocketEvent('character:changed', useCallback((p: { id: string; campaignId?: string }) => {
    qc.invalidateQueries({ queryKey: keys.character(p.id) });
    if (p.campaignId === campaignId) qc.invalidateQueries({ queryKey: keys.campaign(campaignId) });
  }, [campaignId, qc]));
  useSocketEvent('combat:update', useCallback((p: { campaignId: string; state: CombatState }) => {
    if (p.campaignId === campaignId) qc.setQueryData(keys.combat(campaignId), p.state);
  }, [campaignId, qc]));
  useSocketEvent('feed:new', useCallback((item: FeedItem) => {
    if (item.campaignId !== campaignId) return;
    qc.setQueryData<FeedItem[]>(keys.feed(campaignId), (old) => (old ? (old.some((x) => x.id === item.id) ? old : [...old.slice(-150), item]) : old));
    if (item.type === 'voice' && item.data.voice && getVoiceSettings().autoplay) playClip(clipUrl(item.campaignId, item.data.voice.clipId));
    if (item.visibility === 'whisper' && item.userId !== myUserId) {
      toast(`🤫 ${item.data.characterName || item.userName} whispers:`, { description: item.data.text?.slice(0, 140), duration: 7000 });
    }
  }, [campaignId, qc, myUserId]));
  useSocketEvent('journal:changed', useCallback((p: any) => forThis(p) && qc.invalidateQueries({ queryKey: keys.journal(campaignId) }), [campaignId, qc]));
  useSocketEvent('chapters:changed', useCallback((p: any) => forThis(p) && qc.invalidateQueries({ queryKey: keys.chapters(campaignId) }), [campaignId, qc]));
  useSocketEvent('art:changed', useCallback((p: any) => forThis(p) && qc.invalidateQueries({ queryKey: keys.art(campaignId) }), [campaignId, qc]));
  useSocketEvent('prep:changed', useCallback((p: any) => forThis(p) && qc.invalidateQueries({ queryKey: keys.preps(campaignId) }), [campaignId, qc]));
  useSocketEvent('scenes:changed', useCallback((p: any) => {
    if (!forThis(p)) return;
    qc.invalidateQueries({ queryKey: keys.scenes(campaignId) });
    if (p.sceneId) qc.invalidateQueries({ queryKey: keys.scene(campaignId, p.sceneId) });
  }, [campaignId, qc]));
  useSocketEvent('wrapped:changed', useCallback((p: any) => forThis(p) && qc.invalidateQueries({ queryKey: keys.wrapped(campaignId) }), [campaignId, qc]));
  useSocketEvent('recording:changed', useCallback((p: any) => forThis(p) && qc.invalidateQueries({ queryKey: keys.recordings(campaignId) }), [campaignId, qc]));
  useSocketEvent('ambience', useCallback((p: { campaignId: string; ambience: Ambience | null }) => {
    if (!forThis(p)) return;
    qc.setQueryData<Campaign>(keys.campaign(campaignId), (old) => (old ? { ...old, ambience: p.ambience } : old));
  }, [campaignId, qc]));
  useSocketEvent('handouts:changed', useCallback((p: any) => forThis(p) && qc.invalidateQueries({ queryKey: keys.handouts(campaignId) }), [campaignId, qc]));
  useSocketEvent('rumor:new', useCallback((p: any) => {
    if (!forThis(p)) return;
    if (!/\/rumours\/?$/.test(window.location.pathname)) toast('🗣️ A new rumour was posted', { action: { label: 'Read', onClick: () => navigate(`/c/${campaignId}/rumours`) } });
  }, [campaignId, navigate]));
  useSocketEvent('map:changed', useCallback((p: any) => forThis(p) && qc.invalidateQueries({ queryKey: keys.maps(campaignId) }), [campaignId, qc]));
  useSocketEvent('map:token', useCallback((p: { campaignId: string; mapId: string; token: MapToken; removed?: boolean }) => {
    if (!forThis(p)) return;
    qc.setQueryData<BattleMap[]>(keys.maps(campaignId), (old) =>
      old?.map((m) => {
        if (m.id !== p.mapId) return m;
        const rest = m.tokens.filter((t) => t.id !== p.token.id);
        return { ...m, tokens: p.removed ? rest : m.tokens.some((t) => t.id === p.token.id) ? m.tokens.map((t) => (t.id === p.token.id ? p.token : t)) : [...rest, p.token] };
      }),
    );
  }, [campaignId, qc]));
  useSocketEvent('schedule:changed', useCallback((p: { campaignId: string; what: string }) => {
    if (!forThis(p)) return;
    qc.invalidateQueries({ queryKey: keys.schedule(campaignId) });
    const onPage = /\/schedule\/?$/.test(window.location.pathname);
    const isDm = qc.getQueryData<any>(keys.campaign(campaignId))?.role === 'dm';
    if (!isDm && !onPage && (p.what === 'proposed' || p.what === 'confirmed')) {
      toast(p.what === 'proposed' ? '📅 Your DM proposed dates for the next session' : '📅 The next session is confirmed!', {
        action: { label: p.what === 'proposed' ? 'Vote' : 'View', onClick: () => navigate(`/c/${campaignId}/schedule`) }, duration: 8000,
      });
    }
  }, [campaignId, qc, navigate]));
  useSocketEvent('campaign:deleted', useCallback((p: any) => {
    if (!forThis(p)) return;
    toast('This campaign was deleted by the DM.');
    qc.invalidateQueries({ queryKey: keys.campaigns });
    navigate('/');
  }, [campaignId, qc, navigate]));
  useSocketEvent('campaign:removed', useCallback((p: any) => {
    if (!forThis(p)) return;
    toast('You were removed from this campaign.');
    qc.invalidateQueries({ queryKey: keys.campaigns });
    navigate('/');
  }, [campaignId, qc, navigate]));

  return online;
}

/** Keep a character sheet live when viewed outside a campaign. */
export function useCharacterLive(characterId: string) {
  const qc = useQueryClient();
  useEffect(() => void getSocket(), []);
  useSocketEvent('character:changed', useCallback((p: { id: string }) => {
    if (p.id === characterId) qc.invalidateQueries({ queryKey: keys.character(characterId) });
  }, [characterId, qc]));
}
