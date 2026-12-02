import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Camera, X } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { resizeImage } from '../lib/image';
import { Spinner, Token } from './ui';

/** A character token that can take a photo / artwork portrait. */
export function PortraitPicker({ color, icon, name, portrait, size = 72, editable, onChange }: {
  color: string; icon?: string; name?: string; portrait?: string | null; size?: number; editable?: boolean; onChange: (id: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function pick(file: File) {
    if (!file.type.startsWith('image/')) return toast.error('Choose an image file.');
    setBusy(true);
    try {
      const small = await resizeImage(file, 512);
      const r = await api.upload<{ id: string }>('/images/portrait', small);
      onChange(r.id);
      toast.success('Portrait updated');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="group relative shrink-0" style={{ width: size, height: size }}>
      <Token color={color} icon={icon} name={name} portrait={portrait} size={size} />
      {busy && <div className="absolute inset-0 grid place-items-center rounded-full bg-black/60"><Spinner /></div>}
      {editable && !busy && (
        <>
          <button type="button" onClick={() => input.current?.click()} title={portrait ? 'Change portrait' : 'Add a portrait'} aria-label={portrait ? 'Change portrait' : 'Add a portrait'}
            className="absolute -bottom-1 -right-1 grid h-7 w-7 cursor-pointer place-items-center rounded-full border border-line-strong bg-surface-2 text-muted shadow-lg transition hover:text-gold">
            <Camera className="h-3.5 w-3.5" />
          </button>
          {portrait && (
            <button type="button" onClick={() => onChange('')} title="Remove portrait" aria-label="Remove portrait"
              className="absolute -right-1 -top-1 grid h-6 w-6 cursor-pointer place-items-center rounded-full border border-line-strong bg-surface-2 text-muted opacity-0 shadow-lg transition hover:text-bad group-hover:opacity-100 focus:opacity-100">
              <X className="h-3 w-3" />
            </button>
          )}
          <input ref={input} type="file" accept="image/*" className="hidden" aria-label="Portrait image"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = ''; }} />
        </>
      )}
    </div>
  );
}
