import type { VoiceOption } from './types';

/**
 * OpenAI's built-in voices that work with both the Realtime API and the older
 * speech endpoint. OpenAI doesn't label voices by gender; the groups below are
 * how they tend to sound, to make picking one for a character easier.
 */
export const VOICES: VoiceOption[] = [
  { id: 'ash', label: 'Ash', group: 'Male', hint: 'Warm and confident' },
  { id: 'ballad', label: 'Ballad', group: 'Male', hint: 'Smooth and theatrical' },
  { id: 'cedar', label: 'Cedar', group: 'Male', hint: 'Deep and rich' },
  { id: 'echo', label: 'Echo', group: 'Male', hint: 'Clear and steady' },
  { id: 'verse', label: 'Verse', group: 'Male', hint: 'Lively and expressive' },
  { id: 'coral', label: 'Coral', group: 'Female', hint: 'Bright and friendly' },
  { id: 'marin', label: 'Marin', group: 'Female', hint: 'Natural and warm' },
  { id: 'sage', label: 'Sage', group: 'Female', hint: 'Calm and gentle' },
  { id: 'shimmer', label: 'Shimmer', group: 'Female', hint: 'Soft and airy' },
  { id: 'alloy', label: 'Alloy', group: 'Neutral', hint: 'Balanced and versatile' },
];

export const VOICE_IDS = VOICES.map((v) => v.id);
export const voiceLabel = (id?: string) => VOICES.find((v) => v.id === id)?.label ?? id ?? '';

/** Ready-made directions for how a character should sound. */
export const VOICE_STYLES = [
  'Gruff old dwarf, slow and gravelly',
  'Sinister villain, quiet and menacing',
  'Nervous goblin, fast and squeaky',
  'Regal queen, proud and commanding',
  'Cheerful tavern keeper, loud and welcoming',
  'Ghostly whisper, eerie and distant',
  'Pompous noble, snooty and dramatic',
  'Wise old wizard, kind and thoughtful',
  'Battle-hardened soldier, blunt and tired',
  'Flirty bard, playful and charming',
  'Gossiping neighbour, sweet but sly',
  'Narrator, calm and cinematic',
];

export const MAX_VOICE_TEXT = 800;
