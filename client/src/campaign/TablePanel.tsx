import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EyeOff, MessagesSquare } from 'lucide-react';
import { useFeed } from '../lib/queries';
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

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [feed?.length]);

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="heading text-sm font-bold tracking-wider"><span className="gold-text">THE TABLE</span></h2>
          <span className="text-xs text-muted">{online.length} online</span>
        </div>
        <DiceTray />
      </div>
      <div ref={scroller} className="flex-1 space-y-2 overflow-y-auto p-4">
        {!feed?.length && (
          <div className="flex flex-col items-center py-10 text-center text-sm text-muted">
            <MessagesSquare className="mb-2 h-6 w-6 text-faint" />
            Rolls and messages appear here for everyone.
          </div>
        )}
        <AnimatePresence initial={false}>
          {feed?.map((item) => <FeedRow key={item.id} item={item} mine={item.userId === me.id} isDmView={isDm} dmId={campaign.dmId} />)}
        </AnimatePresence>
      </div>
      <div className="border-t border-line p-3">
        <ChatInput campaignId={campaign.id} characterName={isDm ? undefined : mine?.character?.name} />
      </div>
    </div>
  );
}

function FeedRow({ item, mine, dmId }: { item: FeedItem; mine: boolean; isDmView: boolean; dmId: string }) {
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
      className={cx('rounded-2xl border p-3', item.visibility === 'dm' ? 'border-dashed border-arcane/40 bg-arcane/[0.06]' : mine ? 'border-gold/20 bg-gold/[0.04]' : 'border-line bg-surface-2/60')}>
      <div className="mb-1.5 flex items-center gap-2">
        <Avatar name={item.userName} size={20} />
        <span className="truncate text-xs font-semibold">{who}</span>
        {item.visibility === 'dm' && <span className="flex items-center gap-1 text-[10px] font-semibold uppercase text-arcane"><EyeOff className="h-3 w-3" />Private</span>}
        <span className="ml-auto shrink-0 text-[10px] text-faint">{timeAgo(item.createdAt)}</span>
      </div>
      {item.type === 'chat' ? (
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
