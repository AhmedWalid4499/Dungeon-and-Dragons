import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Plus, Sparkles } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { keys, useCharacters } from '../lib/queries';
import { Badge, Button, Modal, Token, cx } from '../components/ui';
import { useCampaignCtx } from './context';

/** Prompt a player to bring a character to this campaign. */
export default function ChooseCharacter({ onClose }: { onClose?: () => void }) {
  const { campaign, me } = useCampaignCtx();
  const { data: chars, isLoading } = useCharacters();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const current = campaign.members.find((m) => m.userId === me.id)?.character?.id;

  async function pick(id: string) {
    setBusy(id);
    try {
      await api.put(`/campaigns/${campaign.id}/my-character`, { characterId: id });
      qc.invalidateQueries({ queryKey: keys.campaign(campaign.id) });
      qc.invalidateQueries({ queryKey: keys.characters });
      qc.invalidateQueries({ queryKey: keys.campaigns });
      toast.success('Your hero takes their seat at the table.');
      onClose?.();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  const close = () => (onClose ? onClose() : setDismissed(true));
  return (
    <Modal open={!dismissed} onClose={close} title={<span className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-gold" />Who will you play in {campaign.name}?</span>}>
      <div className="space-y-3">
        {isLoading ? <div className="skeleton h-20" /> : chars?.length ? (
          chars.map((c) => {
            const elsewhere = c.campaignId && c.campaignId !== campaign.id;
            return (
              <button key={c.id} disabled={!!elsewhere || busy !== null} onClick={() => pick(c.id)}
                className={cx('flex w-full cursor-pointer items-center gap-4 rounded-2xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50', current === c.id ? 'border-gold/60 bg-gold/10' : 'border-line bg-surface-2/60 hover:border-line-strong')}>
                <Token color={c.data.color} icon={c.data.icon} portrait={c.data.portrait} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{c.data.name}</div>
                  <div className="text-sm text-muted">Level {c.data.level} {c.data.species} {c.data.className}</div>
                </div>
                {elsewhere ? <Badge tone="idle">In {c.campaignName}</Badge> : current === c.id ? <Check className="h-5 w-5 text-gold" /> : busy === c.id ? <span className="text-xs text-muted">Joining…</span> : null}
              </button>
            );
          })
        ) : (
          <p className="text-sm text-muted">You have no characters yet. Create one and it will join this campaign automatically.</p>
        )}
        <Link to={`/characters/new?campaign=${campaign.id}`} onClick={() => onClose?.()}>
          <Button variant="primary" className="mt-2 w-full justify-center"><Plus className="h-4 w-4" />Create a new character</Button>
        </Link>
        {!onClose && <button onClick={close} className="w-full cursor-pointer pt-1 text-center text-xs text-muted hover:text-ink">I'll decide later</button>}
      </div>
    </Modal>
  );
}
