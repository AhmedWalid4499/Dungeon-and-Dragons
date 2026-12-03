/** Background moods the DM can set for the table. The sound is made live in each browser. */
export const MOODS = [
  { id: 'suburb', label: 'Sunny cul-de-sac', emoji: '🏡', group: 'Places' },
  { id: 'kitchen', label: 'Cosy kitchen', emoji: '🫖', group: 'Places' },
  { id: 'tavern', label: 'Busy tavern', emoji: '🍺', group: 'Places' },
  { id: 'forest', label: 'Forest', emoji: '🌲', group: 'Places' },
  { id: 'fire', label: 'Campfire', emoji: '🔥', group: 'Places' },
  { id: 'cellar', label: 'Creepy cellar', emoji: '🕯️', group: 'Places' },
  { id: 'rain', label: 'Rainy night', emoji: '🌧️', group: 'Weather' },
  { id: 'storm', label: 'Thunderstorm', emoji: '⛈️', group: 'Weather' },
  { id: 'wind', label: 'Howling wind', emoji: '🌬️', group: 'Weather' },
  { id: 'calm', label: 'Gentle harp', emoji: '🎶', group: 'Music' },
  { id: 'mystery', label: 'Music box mystery', emoji: '🎁', group: 'Music' },
  { id: 'tense', label: 'Something’s wrong', emoji: '😰', group: 'Music' },
  { id: 'battle', label: 'Battle drums', emoji: '⚔️', group: 'Music' },
] as const;
export type MoodId = (typeof MOODS)[number]['id'];
export const MOOD_IDS: string[] = MOODS.map((m) => m.id);
export const moodInfo = (id: string) => MOODS.find((m) => m.id === id);
