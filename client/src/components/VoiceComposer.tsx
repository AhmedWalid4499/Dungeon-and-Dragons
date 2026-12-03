import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Ear, Megaphone, Mic } from 'lucide-react';
import type { CampaignRecord, FeedItem } from '@shared/types';
import { MAX_VOICE_TEXT, VOICES, VOICE_STYLES } from '@shared/voices';
import { api, errMsg } from '../lib/api';
import { keys } from '../lib/queries';
import { playBlob, recallSpeaker, rememberSpeaker, useVoiceSettings, useVoiceStatus } from '../lib/voice';
import { Button, Field, Input, Modal, Spinner, Textarea, Toggle, cx } from './ui';

/** "Coral (female)" stored on an NPC record → "coral". */
export const voiceFromRecord = (v: unknown) => {
  const id = String(v ?? '').split(' ')[0].toLowerCase();
  return VOICES.some((x) => x.id === id) ? id : '';
};
export const VOICE_RECORD_OPTIONS = VOICES.map((v) => `${v.label} (${v.group.toLowerCase()})`);

/**
 * Type a line, pick a voice, and an AI voice actor says it to the whole table.
 * Speakers can be NPCs from the campaign (their saved voice is used) or anyone you type.
 */
export function VoiceComposer({ open, onClose, campaignId, isDm, defaultSpeaker, defaultText, defaultStyle, npcs }: {
  open: boolean;
  onClose: () => void;
  campaignId: string;
  isDm: boolean;
  defaultSpeaker?: string;
  /** Pre-filled line, e.g. from the Ask helper. */
  defaultText?: string;
  defaultStyle?: string;
  npcs: CampaignRecord[];
}) {
  const status = useVoiceStatus();
  const prefs = useVoiceSettings();
  const qc = useQueryClient();
  const [speaker, setSpeaker] = useState(defaultSpeaker ?? '');
  const startNpc = defaultSpeaker ? npcs.find((r) => String(r.data.name ?? '').toLowerCase() === defaultSpeaker.trim().toLowerCase()) : undefined;
  const [voice, setVoice] = useState(() => voiceFromRecord(startNpc?.data.aiVoice) || recallSpeaker(defaultSpeaker ?? '')?.voice || (isDm ? 'cedar' : 'coral'));
  const [style, setStyle] = useState(() => recallSpeaker(defaultSpeaker ?? '')?.style || defaultStyle || (startNpc?.data.voice ? String(startNpc.data.voice) : ''));
  const [text, setText] = useState(defaultText ?? '');
  const [busy, setBusy] = useState<'' | 'preview' | 'send'>('');

  const npcList = useMemo(() => npcs.filter((r) => r.data.name).sort((a, b) => String(a.data.name).localeCompare(String(b.data.name))), [npcs]);

  function pickSpeaker(name: string) {
    setSpeaker(name);
    const npc = npcList.find((r) => String(r.data.name).toLowerCase() === name.trim().toLowerCase());
    const remembered = recallSpeaker(name);
    const v = voiceFromRecord(npc?.data.aiVoice) || remembered?.voice;
    if (v) setVoice(v);
    const s = remembered?.style || (npc?.data.voice ? String(npc.data.voice) : '');
    if (s) setStyle(s);
  }

  const body = { text: text.trim(), voice, style: style.trim(), speaker: speaker.trim() };

  async function preview() {
    if (!body.text) return toast.error('Type what they should say first.');
    setBusy('preview');
    try {
      await playBlob(await api.postBlob(`/campaigns/${campaignId}/voice/preview`, body));
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy('');
    }
  }

  async function send() {
    if (!body.text) return toast.error('Type what they should say first.');
    setBusy('send');
    try {
      const item = await api.post<FeedItem>(`/campaigns/${campaignId}/voice`, body);
      qc.setQueryData<FeedItem[]>(keys.feed(campaignId), (old) => (old && !old.some((x) => x.id === item.id) ? [...old, item] : old));
      if (body.speaker) rememberSpeaker(body.speaker, voice, body.style);
      setText('');
      toast.success(`${body.speaker || 'Your line'} is speaking to the table`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy('');
    }
  }

  const groups = (['Male', 'Female', 'Neutral'] as const).map((g) => ({ g, list: VOICES.filter((v) => v.group === g) }));

  return (
    <Modal open={open} onClose={onClose} width="max-w-xl" title={<span className="flex items-center gap-2"><Mic className="h-5 w-5 text-gold" />Speak in character</span>}
      footer={status.data?.enabled ? (
        <div className="flex flex-wrap items-center gap-2">
          <Toggle size="sm" checked={prefs.autoplay} onChange={(v) => prefs.set({ autoplay: v })} label={<span className="text-xs text-muted">Auto-play lines on this device</span>} />
          <div className="ml-auto flex gap-2">
            <Button variant="subtle" onClick={preview} disabled={!!busy}>{busy === 'preview' ? <Spinner className="h-4 w-4" /> : <Ear className="h-4 w-4" />}Hear it first</Button>
            <Button variant="primary" onClick={send} disabled={!!busy}>{busy === 'send' ? <Spinner className="h-4 w-4" /> : <Megaphone className="h-4 w-4" />}Speak to table</Button>
          </div>
        </div>
      ) : undefined}>
      {status.isLoading ? (
        <div className="grid place-items-center py-10"><Spinner /></div>
      ) : !status.data?.enabled ? (
        <div className="space-y-3 text-sm text-muted">
          <p>AI character voices aren’t switched on for this site yet.</p>
          {isDm ? (
            <ol className="list-decimal space-y-1 pl-5">
              <li>Create an API key at <b className="text-ink">platform.openai.com</b> (this is separate from a ChatGPT subscription and is billed per use).</li>
              <li>In Railway, open your app service → <b className="text-ink">Variables</b> and add <code className="rounded bg-white/10 px-1">OPENAI_API_KEY</code> with that key.</li>
              <li>Wait for Railway to redeploy, then come back here.</li>
            </ol>
          ) : (
            <p>Ask your DM (or whoever runs the site) to add an OpenAI API key.</p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <Field label="Who is speaking?">
            <Input list="voice-speakers" value={speaker} onChange={(e) => pickSpeaker(e.target.value)} placeholder={isDm ? 'Pick an NPC or type a name' : 'Your character, or anyone'} />
            <datalist id="voice-speakers">
              {defaultSpeaker && <option value={defaultSpeaker} />}
              {npcList.map((r) => <option key={r.id} value={String(r.data.name)} />)}
            </datalist>
          </Field>

          <div>
            <span className="label">Voice</span>
            <div className="space-y-2">
              {groups.map(({ g, list }) => (
                <div key={g} className="flex flex-wrap items-center gap-1.5">
                  <span className="w-16 text-[11px] font-semibold uppercase tracking-wider text-faint">{g}</span>
                  {list.map((v) => (
                    <button key={v.id} type="button" onClick={() => setVoice(v.id)} aria-pressed={voice === v.id} title={v.hint}
                      className={cx('cursor-pointer rounded-full border px-2.5 py-1 text-xs touch:py-1.5 font-medium transition', voice === v.id ? 'border-gold/50 bg-gold/15 text-gold' : 'border-line text-muted hover:text-ink')}>
                      {v.label}
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <p className="mt-1 text-xs text-faint">{VOICES.find((v) => v.id === voice)?.hint}</p>
          </div>

          <Field label="How should they sound? (optional)">
            <Input list="voice-styles" value={style} onChange={(e) => setStyle(e.target.value)} placeholder="e.g. Gruff old dwarf, slow and gravelly" maxLength={300} />
            <datalist id="voice-styles">{VOICE_STYLES.map((s) => <option key={s} value={s} />)}</datalist>
          </Field>

          <Field label="What do they say?" hint={<span className={cx(text.length > MAX_VOICE_TEXT && 'text-bad')}>{text.length}/{MAX_VOICE_TEXT}</span>}>
            <Textarea className="min-h-[110px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="“Well, well. Fresh faces on Wisteria Lane…”"
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send(); }} />
          </Field>
          <p className="text-[11px] leading-relaxed text-faint">Lines are spoken by an AI voice (OpenAI) and play for everyone at the table. Press Ctrl+Enter to send.</p>
        </div>
      )}
    </Modal>
  );
}
