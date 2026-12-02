import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { AlertTriangle, ChevronDown } from 'lucide-react';
import { api } from '../lib/api';

export interface AuthConfig {
  emailEnabled: boolean;
  storage?: { persistent: boolean; warning?: string };
}

export const useAuthConfig = () => useQuery({ queryKey: ['auth-config'], queryFn: () => api.get<AuthConfig>('/auth/config'), staleTime: 5 * 60_000 });

/**
 * A red bar across the top of every page when the server is running on a
 * temporary database, so nobody is surprised when their account disappears.
 */
export default function StorageBanner() {
  const { data } = useAuthConfig();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  if (!data?.storage || data.storage.persistent || location.pathname.startsWith('/print/')) return null;
  return (
    <div role="alert" className="relative z-50 border-b border-bad/40 bg-bad/15 px-4 py-2 text-sm text-ink">
      <div className="mx-auto flex max-w-5xl items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-bad" />
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full cursor-pointer items-center gap-1 text-left font-semibold">
            Accounts and campaigns are not being saved permanently. They will be lost when the site restarts.
            <ChevronDown className={`ml-auto h-4 w-4 shrink-0 transition ${open ? 'rotate-180' : ''}`} />
          </button>
          {open && <p className="mt-1 text-muted">{data.storage.warning} Until this is fixed, new accounts and changes will disappear after the next deploy.</p>}
        </div>
      </div>
    </div>
  );
}
