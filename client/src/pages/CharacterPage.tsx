import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { CharacterSheet } from '../components/CharacterSheet';
import { RollProvider } from '../components/dice';
import { Button, confirmDialog } from '../components/ui';
import { useCharacter, useMe, keys } from '../lib/queries';
import { useCharacterLive } from '../lib/live';
import { api, errMsg } from '../lib/api';

export default function CharacterPage() {
  const { id = '' } = useParams();
  const { data: ch } = useCharacter(id);
  const { data: me } = useMe();
  const navigate = useNavigate();
  const qc = useQueryClient();
  useCharacterLive(id);

  async function remove() {
    if (!ch) return;
    const ok = await confirmDialog({ title: `Delete ${ch.data.name}?`, body: 'This permanently deletes the character sheet. This cannot be undone.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    try {
      await api.del(`/characters/${id}`);
      qc.invalidateQueries({ queryKey: keys.characters });
      toast.success('Character deleted.');
      navigate('/characters');
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  return (
    <RollProvider campaignId={ch?.campaignId} characterName={ch?.data.name}>
      <CharacterSheet
        characterId={id}
        header={
          <div className="flex items-center justify-between">
            <Link to={ch?.campaignId ? `/c/${ch.campaignId}` : '/characters'} className="-my-2 flex min-w-0 items-center gap-1.5 py-2 text-sm text-muted hover:text-ink">
              <ArrowLeft className="h-4 w-4" />{ch?.campaignName ? `Back to ${ch.campaignName}` : 'All characters'}
            </Link>
            {ch && me && ch.ownerId === me.id && (
              <Button size="sm" variant="ghost" onClick={remove} className="hover:text-bad"><Trash2 className="h-4 w-4" />Delete</Button>
            )}
          </div>
        }
      />
    </RollProvider>
  );
}
