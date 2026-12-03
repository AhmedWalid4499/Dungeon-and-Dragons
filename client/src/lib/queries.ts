import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, errMsg } from './api';
import type {
  BattleMap, Campaign, Handout, ScheduleOption, CampaignListItem, CampaignRecord, Character, CharacterData, CombatState, FeedItem, RecordKind, User,
} from '@shared/types';

export const keys = {
  me: ['me'] as const,
  campaigns: ['campaigns'] as const,
  campaign: (id: string) => ['campaign', id] as const,
  records: (id: string) => ['records', id] as const,
  feed: (id: string) => ['feed', id] as const,
  combat: (id: string) => ['combat', id] as const,
  characters: ['characters'] as const,
  character: (id: string) => ['character', id] as const,
  maps: (id: string) => ['maps', id] as const,
  schedule: (id: string) => ['schedule', id] as const,
  handouts: (id: string) => ['handouts', id] as const,
  journal: (id: string) => ['journal', id] as const,
  chapters: (id: string) => ['chapters', id] as const,
  art: (id: string) => ['art', id] as const,
  recordings: (id: string) => ['recordings', id] as const,
  preps: (id: string) => ['preps', id] as const,
  scenes: (id: string) => ['scenes', id] as const,
  scene: (id: string, sceneId: string) => ['scene', id, sceneId] as const,
  wrapped: (id: string) => ['wrapped', id] as const,
};

export const useMe = () =>
  useQuery({ queryKey: keys.me, queryFn: () => api.get<{ user: User | null }>('/auth/me').then((r) => r.user), staleTime: Infinity });

export const useCampaigns = () => useQuery({ queryKey: keys.campaigns, queryFn: () => api.get<CampaignListItem[]>('/campaigns') });

export const useCampaign = (id: string) =>
  useQuery({ queryKey: keys.campaign(id), queryFn: () => api.get<Campaign>(`/campaigns/${id}`), retry: false });

export const useRecords = (id: string) =>
  useQuery({ queryKey: keys.records(id), queryFn: () => api.get<CampaignRecord[]>(`/campaigns/${id}/records`) });

export function useRecordsOf(campaignId: string, kind: RecordKind) {
  const q = useRecords(campaignId);
  return { ...q, data: q.data?.filter((r) => r.kind === kind) };
}

export const useFeed = (id: string) =>
  useQuery({ queryKey: keys.feed(id), queryFn: () => api.get<FeedItem[]>(`/campaigns/${id}/feed`) });

export const useCombat = (id: string) =>
  useQuery({ queryKey: keys.combat(id), queryFn: () => api.get<CombatState>(`/campaigns/${id}/combat`) });

export const useMaps = (id: string) =>
  useQuery({ queryKey: keys.maps(id), queryFn: () => api.get<BattleMap[]>(`/campaigns/${id}/maps`) });

export const useSchedule = (id: string) =>
  useQuery({ queryKey: keys.schedule(id), queryFn: () => api.get<ScheduleOption[]>(`/campaigns/${id}/schedule`) });

export const useHandouts = (id: string) =>
  useQuery({ queryKey: keys.handouts(id), queryFn: () => api.get<Handout[]>(`/campaigns/${id}/handouts`) });

export const useCharacters = () => useQuery({ queryKey: keys.characters, queryFn: () => api.get<Character[]>('/characters') });

export const useCharacter = (id: string | undefined | null) =>
  useQuery({ queryKey: keys.character(id || ''), queryFn: () => api.get<Character>(`/characters/${id}`), enabled: !!id });

export function useRecordMutations(campaignId: string) {
  const qc = useQueryClient();
  const key = keys.records(campaignId);
  const create = useMutation({
    mutationFn: (v: { kind: RecordKind; data: Record<string, any> }) => api.post<CampaignRecord>(`/campaigns/${campaignId}/records`, v),
    onSuccess: (rec) => qc.setQueryData<CampaignRecord[]>(key, (old) => (old ? [...old.filter((r) => r.id !== rec.id), rec] : [rec])),
    onError: (e) => toast.error(errMsg(e)),
  });
  const update = useMutation({
    mutationFn: (v: { id: string; data: Record<string, any> }) => api.patch<CampaignRecord>(`/campaigns/${campaignId}/records/${v.id}`, { data: v.data }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<CampaignRecord[]>(key);
      qc.setQueryData<CampaignRecord[]>(key, (old) => old?.map((r) => (r.id === v.id ? { ...r, data: { ...r.data, ...v.data } } : r)));
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev);
      toast.error(errMsg(e));
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/campaigns/${campaignId}/records/${id}`),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<CampaignRecord[]>(key);
      qc.setQueryData<CampaignRecord[]>(key, (old) => old?.filter((r) => r.id !== id));
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev);
      toast.error(errMsg(e));
    },
  });
  return { create, update, remove };
}

/** Patch a character with optimistic updates. */
export function useCharacterPatch(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<CharacterData>) => api.patch<Character>(`/characters/${id}`, { data }),
    onMutate: async (data) => {
      await qc.cancelQueries({ queryKey: keys.character(id) });
      const prev = qc.getQueryData<Character>(keys.character(id));
      if (prev) qc.setQueryData<Character>(keys.character(id), { ...prev, data: { ...prev.data, ...data } });
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(keys.character(id), ctx.prev);
      toast.error(errMsg(e));
    },
    onSuccess: (c) => {
      qc.setQueryData(keys.character(id), c);
      qc.invalidateQueries({ queryKey: keys.characters });
    },
  });
}

export function useHpChange(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { amount: number; type: 'damage' | 'heal' | 'temp' }) => api.post<Character>(`/characters/${id}/hp`, v),
    onSuccess: (c) => qc.setQueryData(keys.character(id), c),
    onError: (e) => toast.error(errMsg(e)),
  });
}
