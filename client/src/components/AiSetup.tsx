import { useQuery } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { api } from '../lib/api';

export interface AiStatus { enabled: boolean; writer: 'claude' | 'openai' | null; openai: boolean }
export const useAiStatus = () => useQuery({ queryKey: ['ai-status'], queryFn: () => api.get<AiStatus>('/ai/status'), staleTime: 60_000 });

/** How to switch an AI feature on. `needs: 'openai'` for pictures and recordings, which only OpenAI does. */
export function AiSetup({ what, needs = 'any', isDm = true }: { what: string; needs?: 'any' | 'openai'; isDm?: boolean }) {
  return (
    <div className="card mb-5 border-gold/30 p-5">
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-gold" />
        <div className="text-sm">
          <p className="font-semibold">Switch on {what}</p>
          {isDm ? (
            <>
              <ol className="mt-2 list-decimal space-y-1 pl-4 text-muted">
                <li>Create an API key at <span className="text-ink">platform.openai.com</span> (this is separate from a ChatGPT subscription and is billed per use).</li>
                <li>In Railway, open this app's service → <b>Variables</b> → add <code className="rounded bg-white/5 px-1">OPENAI_API_KEY</code> with the key.</li>
                <li>Railway redeploys automatically. Refresh this page.</li>
              </ol>
              {needs === 'any' && <p className="mt-2 text-xs text-faint">An <code>ANTHROPIC_API_KEY</code> (Claude) works for writing too.</p>}
            </>
          ) : (
            <p className="mt-1 text-muted">Ask your DM (or whoever runs the site) to add an OpenAI API key.</p>
          )}
        </div>
      </div>
    </div>
  );
}
