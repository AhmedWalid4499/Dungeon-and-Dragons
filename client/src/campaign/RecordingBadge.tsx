import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useRecordings } from '../lib/story';
import { useRecorder } from '../lib/recorder';
import { cx } from '../components/ui';
import { useCampaignCtx } from './context';

export const clock = (s: number) => `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(Math.floor(s / 3600) ? 2 : 1, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function useTick(on: boolean) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setN((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [on]);
}

/** Shown to everyone while the table is being recorded. */
export function RecordingBadge({ className }: { className?: string }) {
  const { campaign, isDm, base } = useCampaignCtx();
  const live = useRecordings(campaign.id).data?.find((r) => r.status === 'recording');
  const rec = useRecorder();
  useTick(!!live);
  if (!live) return null;
  const mineHere = isDm && rec.status === 'recording' && rec.recordingId === live.id;
  const secs = mineHere ? (Date.now() - rec.startedAt) / 1000 : (Date.now() - Date.parse(live.createdAt)) / 1000;
  const inner = (
    <>
      <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-bad opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-bad" /></span>
      <span>Recording</span>
      <span className="tabular-nums text-bad/80">{clock(Math.max(0, secs))}</span>
    </>
  );
  const cls = cx('inline-flex items-center gap-1.5 rounded-full border border-bad/40 bg-bad/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-bad', className);
  return isDm ? <Link to={`${base}/recorder`} className={cls} title="Open the session recorder">{inner}</Link> : <span className={cls} title="The DM is recording the session to write the notes. Only a text transcript is kept.">{inner}</span>;
}
