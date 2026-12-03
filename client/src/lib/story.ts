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

/** Download a file from the API (keeps the server's file name; shows the server's error message on failure). */
export async function downloadFile(path: string, fallbackName: string) {
  const res = await fetch(`/api${path}`, { credentials: 'same-origin' });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'Download failed.');
  const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(res.headers.get('Content-Disposition') || '')?.[1] || fallbackName);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
