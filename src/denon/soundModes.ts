/**
 * The sound modes that a receiver can be told to use, with the codes of Denon's documents from 2005
 * to 2022. No receiver has all of them.
 */
export const SOUND_MODES = [
  'MOVIE', 'MUSIC', 'GAME', 'STEREO', 'MCH STEREO', 'DIRECT', 'PURE DIRECT', 'AUTO',
  'DOLBY DIGITAL', 'DTS SURROUND', 'AURO3D', 'AURO2DSURR', 'VIRTUAL', 'ROCK ARENA', 'JAZZ CLUB', 'MONO MOVIE', 'MATRIX',
  'VIDEO GAME', 'STANDARD', 'WIDE SCREEN', 'SUPER STADIUM', 'CLASSIC CONCERT', '5CH STEREO', '7CH STEREO',
] as const;

export type SoundMode = typeof SOUND_MODES[number];

export function isSoundMode(mode: string | undefined): mode is SoundMode {
  return SOUND_MODES.some(known => known === mode);
}

/** Only the main zone has sound modes. */
export function soundModeCommand(mode: SoundMode): string {
  return `MS${mode}`;
}
