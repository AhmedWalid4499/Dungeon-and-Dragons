import { createContext, useContext } from 'react';
import type { Campaign, User } from '@shared/types';

export interface CampaignCtxValue {
  campaign: Campaign;
  me: User;
  isDm: boolean;
  online: string[];
  base: string;
}

export const CampaignCtx = createContext<CampaignCtxValue | null>(null);

export function useCampaignCtx() {
  const v = useContext(CampaignCtx);
  if (!v) throw new Error('useCampaignCtx must be used inside a campaign');
  return v;
}
