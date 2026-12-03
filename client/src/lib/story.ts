import { useQuery } from '@tanstack/react-query';
import type { ArtPiece, Chapter, RecordingInfo } from '@shared/types';
import { api } from './api';
import { keys } from './queries';

export const useChapters = (campaignId: string) =>
  useQuery({ queryKey: keys.chapters(campaignId), queryFn: () => api.get<Chapter[]>(`/campaigns/${campaignId}/chapters`) });

export const useArt = (campaignId: string) =>
  useQuery({ queryKey: keys.art(campaignId), queryFn: () => api.get<ArtPiece[]>(`/campaigns/${campaignId}/art`) });

export const useRecordings = (campaignId: string) =>
  useQuery({ queryKey: keys.recordings(campaignId), queryFn: () => api.get<RecordingInfo[]>(`/campaigns/${campaignId}/recordings`) });

export const imageUrl = (imageId: string) => `/api/images/${imageId}`;
export const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
