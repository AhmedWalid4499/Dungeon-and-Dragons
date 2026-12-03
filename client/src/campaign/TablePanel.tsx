import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EyeOff, MessagesSquare, Mic, Music, Pause, Play, Sparkles, VenetianMask } from 'lucide-react';
import { AskSheet, type AskAnswer } from './AskSheet';
import { MoodPicker } from '../components/AmbienceControls';
import { useFeed, useRecordsOf } from '../lib/queries';
import { clipUrl, playClip, stopClip, usePlayingClip } from '../lib/voice';
import { VoiceComposer } from '../components/VoiceComposer';
import { voiceLabel } from '@shared/voices';
import { timeAgo } from '../lib/format';
import { ChatInput, DiceTray, RollBreakdown, RollTotal } from '../components/dice';
import { Avatar, cx } from '../components/ui';
import type { FeedItem } from '@shared/types';
import { useCampaignCtx } from './context';

export default function TablePanel() {
  const { campaign, me, isDm, online } = useCampaignCtx();
  const { data: feed } = useFeed(campaign.id);
  const scroller = useRef<HTMLDivElement>(null);
  const mine = campaign.members.find((m) => m.userId === me.id);
  const [to, setTo] = useState('');
  const [filter, setFilter] = useState<'all' | 'whispers'>('all');
  const [speaking, setSpeaking] = useState<false | true | AskAnswer>(false);
  const [asking, setAsking] = useState(false);
  const [moods, setMoods] = useState(false);
  const { data: npcs } = useRecordsOf(campaign.id, 'npc');
  const targets = isDm
    ? campaign.members.filter((m) => m.role === 'player').map((m) => ({ id: m.userId, label: m.character ? `${m.character.name} (${m.displayName})` : m.displayName }))
    : [{ id: campaign.dmId, label: `${campaign.dmName} (DM)` }];
  const shown = filter === 'whispers' ? feed?.filter((f) => f.visibility === 'whisper') : feed;
  const target = targets.find((t) => t.id === to);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [feed?.length]);

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line p-4">
        <div className="mb-3 flex items-center justify-between gap-2 max-xl:pr-10">
          <h2 className="heading text-sm font-bold tracking-wider"><span className="gold-text">THE TABLE</span></h2>
          <div className="flex items-center gap-2">
            <button onClick={() => setFilter(filter === 'all' ? 'whispers' : 'all')} aria-pressed={filter === 'whispers'}
              className={cx('flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase touch:px-2.5 touch:py-1.5', filter === 'whispers' ? 'border-whisper/50 bg-whisper/15 text-whisper' : 'border-line text-faint hover:text-muted')}>
              <VenetianMask className="h-3 w-3" />Whispers
            </button>
            {isDm && (
              <button onClick={() => setAsking(true)} title="Ask the AI: rules, names, ideas, what an NPC would say"
                className="flex cursor-pointer items-center gap-1 rounded-full border border-arcane/40 px-2 py-0.5 text-[10px] font-semibold uppercase text-arcane hover:bg-arcane/10 touch:px-2.5 touch:py-1.5">
                <Sparkles className="h-3 w-3" />Ask
              </button>
            )}
            {isDm && (
              <button onClick={() => setMoods(true)} title="Background sound for the table"
                className="flex cursor-pointer items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[10px] font-semibold uppercase text-muted hover:text-ink touch:px-2.5 touch:py-1.5">
                <Music className="h-3 w-3" />Sound
              </button>
            )}
            <button onClick={() => setSpeaking(true)} title="Speak in character with an AI voice"
              className="flex cursor-pointer items-center gap-1 rounded-full border border-gold/40 px-2 py-0.5 text-[10px] font-semibold uppercase text-gold hover:bg-gold/10 touch:px-2.5 touch:py-1.5">
              <Mic className="h-3 w-3" />Speak
            </button>
            <span className="whitespace-nowrap text-xs text-muted">{online.length} online</span>
          </div>
        </div>
        <DiceTray />
      </div>
      <div ref={scroller} className="flex-1 space-y-2 overflow-y-auto p-4">
        {!shown?.length && (
          <div className="flex flex-col items-center py-10 text-center text-sm text-muted">
            <MessagesSquare className="mb-2 h-6 w-6 text-faint" />
            {filter === 'whispers' ? 'No whispers yet. Pick someone in “To” below to talk privately.' : 'Rolls and messages appear here for everyone.'}
          </div>
        )}
        <AnimatePresence initial={false}>
          {shown?.map((item) => <FeedRow key={item.id} item={item} mine={item.userId === me.id} isDmView={isDm} dmId={campaign.dmId} onReply={item.visibility === 'whisper' ? () => setTo(item.userId === me.id ? item.toUserId ?? '' : item.userId) : undefined} />)}
        </AnimatePresence>
      </div>
      <div className={cx('space-y-2 border-t p-3', to ? 'border-whisper/40 bg-whisper/[0.05]' : 'border-line')}>
        <label className="flex items-center gap-2 text-xs text-muted">
          <VenetianMask className={cx('h-3.5 w-3.5', to && 'text-whisper')} />To
          <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Send to"
            className="min-w-0 flex-1 cursor-pointer rounded-lg border border-line bg-surface-2 px-2 py-1 text-xs text-ink outline-none">
            <option value="">Everyone at the table</option>
            {targets.map((t) => <option key={t.id} value={t.id}>🤫 Whisper to {t.label}</option>)}
          </select>
        </label>
        <ChatInput campaignId={campaign.id} characterName={isDm ? undefined : mine?.character?.name} to={to || null}
          placeholder={target ? `Whisper to ${target.label.split(' (')[0]}… (/r rolls go to the whole table)` : undefined} />
      </div>
      {speaking && (
        <VoiceComposer open onClose={() => setSpeaking(false)} campaignId={campaign.id} isDm={isDm}
          defaultSpeaker={typeof speaking === 'object' ? speaking.speaker : isDm ? undefined : mine?.character?.name}
          defaultText={typeof speaking === 'object' ? speaking.line : undefined} defaultStyle={typeof speaking === 'object' ? speaking.voiceStyle : undefined}
          npcs={npcs ?? []} />
      )}
      {isDm && asking && <AskSheet open onClose={() => setAsking(false)} campaignId={campaign.id} npcs={npcs ?? []} onSpeak={(a) => { setAsking(false); setSpeaking(a); }} />}
      {isDm && moods && <MoodPicker campaign={campaign} open onClose={() => setMoods(false)} />}
    </div>
  );
}

function FeedRow({ item, mine, dmId, onReply }: { item: FeedItem; mine: boolean; isDmView: boolean; dmId: string; onReply?: () => void }) {
  const whisper = item.visibility === 'whisper';
  const who = item.userId === dmId ? `${item.userName} (DM)` : item.data.characterName ? `${item.data.characterName}` : item.userName;
  if (item.type === 'system') {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="py-1 text-center text-xs text-muted">
        {item.data.text}
      </motion.div>
    );
  }
  return (
    <motion.div initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 400, damping: 30 }}
      className={cx('rounded-2xl border p-3', whisper ? 'border-whisper/40 bg-whisper/[0.07]' : item.visibility === 'dm' ? 'border-dashed border-arcane/40 bg-arcane/[0.06]' : mine ? 'border-gold/20 bg-gold/[0.04]' : 'border-line bg-surface-2/60')}>
      <div className="mb-1.5 flex items-center gap-2">
        <Avatar name={item.userName} size={20} />
        <span className="truncate text-xs font-semibold">{who}</span>
        {item.visibility === 'dm' && <span className="flex items-center gap-1 text-[10px] font-semibold uppercase text-arcane"><EyeOff className="h-3 w-3" />Private</span>}
        {whisper && (
          <button onClick={onReply} title="Reply privately" className="flex min-w-0 cursor-pointer items-center gap-1 truncate text-[10px] font-semibold uppercase text-whisper hover:underline">
            <VenetianMask className="h-3 w-3 shrink-0" />{mine ? `to ${item.toName ?? '…'}` : 'whispers to you'}
          </button>
        )}
        <span className="ml-auto shrink-0 text-[10px] text-faint">{timeAgo(item.createdAt)}</span>
      </div>
      {item.type === 'voice' && item.data.voice ? (
        <VoiceLine item={item} />
      ) : item.type === 'chat' ? (
        <p className="whitespace-pre-wrap break-words text-sm">{item.data.text}</p>
      ) : item.data.roll ? (
        <div className="flex items-center gap-3">
          <RollTotal r={item.data.roll} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{item.data.label || item.data.roll.expr}</div>
            <RollBreakdown r={item.data.roll} />
          </div>
        </div>
      ) : null}
    </motion.div>
  );
}

function VoiceLine({ item }: { item: FeedItem }) {
  const url = clipUrl(item.campaignId, item.data.voice!.clipId);
  const playing = usePlayingClip() === url;
  return (
    <div className="flex items-start gap-3">
      <button onClick={() => (playing ? stopClip() : playClip(url))} aria-label={playing ? 'Stop' : 'Play voice line'}
        className={cx('grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full border transition', playing ? 'border-gold bg-gold/20 text-gold' : 'border-gold/40 text-gold hover:bg-gold/10')}>
        {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className="whitespace-pre-wrap break-words text-sm italic">“{item.data.text}”</p>
        <p className="mt-1 text-[10px] uppercase tracking-wider text-faint">
          AI voice · {voiceLabel(item.data.voice!.voice)}{item.data.label ? ` · ${item.data.label}` : ''}
        </p>
      </div>
    </div>
  );
}
