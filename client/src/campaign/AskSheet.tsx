import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, Mic, Send, Sparkles } from 'lucide-react';
import type { CampaignRecord, FeedItem } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys } from '../lib/queries';
import { useAiStatus } from '../components/AiSetup';
import { Button, Input, Modal, Spinner, cx } from '../components/ui';

export interface AskAnswer { answer: string; speaker: string; line: string; voiceStyle: string }

const QUICK = [
  'How does grappling work?',
  'Give me 5 names for a shopkeeper',
  'What’s in the chest?',
  'What would Mrs. McCluskey say?',
  'Remind me what happened last session',
  'Can you cast a spell and attack in one turn?',
];

/** The DM's "Ask" helper: rules, names, ideas and in-character lines, answered with the campaign notes. */
export function AskSheet({ open, onClose, campaignId, npcs, onSpeak }: {
  open: boolean;
  onClose: () => void;
  campaignId: string;
  npcs: CampaignRecord[];
  onSpeak: (a: AskAnswer) => void;
}) {
  const ai = useAiStatus();
  const qc = useQueryClient();
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<{ q: string; a: AskAnswer }[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const ask = useMutation({
    mutationFn: (q: string) => api.post<AskAnswer>(`/campaigns/${campaignId}/ask`, { question: q }),
    onSuccess: (a, q) => { setHistory((h) => [{ q, a }, ...h].slice(0, 10)); setQuestion(''); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const go = (q: string) => { const t = q.trim(); if (t && !ask.isPending) ask.mutate(t); };
  const post = async (a: AskAnswer) => {
    const text = a.line ? `${a.speaker ? `${a.speaker}: ` : ''}“${a.line}”` : a.answer;
    try {
      const item = await api.post<FeedItem>(`/campaigns/${campaignId}/chat`, { text });
      qc.setQueryData<FeedItem[]>(keys.feed(campaignId), (old) => (old && !old.some((x) => x.id === item.id) ? [...old, item] : old));
      toast.success('Posted to the table');
    } catch (e) { toast.error(errMsg(e)); }
  };
  const quick = [...QUICK];
  const someNpc = npcs.find((n) => n.data.name)?.data.name;
  if (someNpc) quick[3] = `What would ${someNpc} say right now?`;

  return (
    <Modal open={open} onClose={onClose} title={<span className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-gold" />Ask</span>}>
      {ai.data && !ai.data.enabled ? (
        <p className="text-sm text-muted">Switch on an AI service (see AI helpers) to use Ask.</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">Rules, names, ideas, or what an NPC would say. Only you see this.</p>
          <form onSubmit={(e) => { e.preventDefault(); go(question); }} className="flex gap-2">
            <Input ref={input} value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={600} placeholder="Ask anything…" aria-label="Your question" autoFocus />
            <Button type="submit" variant="primary" disabled={!question.trim() || ask.isPending} aria-label="Ask">
              {ask.isPending ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            </Button>
          </form>
          <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
            {quick.map((q) => (
              <button key={q} onClick={() => { setQuestion(q); if (!q.includes('Mrs. McCluskey')) go(q); else input.current?.focus(); }} disabled={ask.isPending}
                className="shrink-0 cursor-pointer rounded-full border border-line px-3 py-1.5 text-xs text-muted transition hover:text-ink touch:py-2">{q}</button>
            ))}
          </div>
          {ask.isPending && <p className="flex items-center gap-2 text-sm text-muted"><Spinner className="h-4 w-4" />Thinking…</p>}
          <div className="space-y-3">
            {history.map((h, i) => (
              <div key={i} className={cx('rounded-2xl border p-4', i === 0 ? 'border-gold/30 bg-gold/[0.04]' : 'border-line bg-surface-2/50 opacity-80')}>
                <p className="text-xs font-semibold text-muted">{h.q}</p>
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed">{h.a.answer}</p>
                {h.a.line && (
                  <blockquote className="mt-3 border-l-2 border-gold/50 pl-3 font-serif text-[15px] italic">
                    {h.a.speaker && <span className="mb-0.5 block not-italic text-xs font-semibold text-gold">{h.a.speaker}</span>}
                    “{h.a.line}”
                  </blockquote>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {h.a.line && <Button size="sm" variant="subtle" onClick={() => onSpeak(h.a)}><Mic className="h-4 w-4" />Speak it</Button>}
                  <Button size="sm" variant="ghost" onClick={() => post(h.a)}><Send className="h-4 w-4" />Post to table</Button>
                  <Button size="sm" variant="ghost" onClick={() => navigator.clipboard?.writeText(h.a.line || h.a.answer).then(() => toast.success('Copied'), () => {})}><Copy className="h-4 w-4" />Copy</Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
