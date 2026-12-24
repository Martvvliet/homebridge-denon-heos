/**
 * The commands of Denon's "AVR control protocol". HTTP and Telnet use the same ones, except for
 * the power of a zone.
 */

export type Zone = 1 | 2 | 3;

/** Highest volume of a receiver, +18 dB. Older receivers use 99 for no sound at all. */
export const MAX_VOLUME = 98;

export type RemoteKey = keyof typeof REMOTE_KEYS;

export const REMOTE_KEYS = {
  up: 'MNCUP',
  down: 'MNCDN',
  left: 'MNCLT',
  right: 'MNCRT',
  select: 'MNENT',
  back: 'MNRTN',
  playPause: 'NS94',
  next: 'NS9D',
  previous: 'NS9E',
  fastForward: 'NS9F',
  rewind: 'NS9G',
  info: 'MNINF',
  settings: 'MNMEN ON',
} as const;

export function isZone(value: number): value is Zone {
  return value === 1 || value === 2 || value === 3;
}

/** Zone 2 and 3 start every command with their name, the main zone uses a different one for each. */
function prefix(zone: Zone, mainZone: string): string {
  return zone === 1 ? mainZone : `Z${zone}`;
}

export function inputCommand(zone: Zone, inputID: string): string {
  return prefix(zone, 'SI') + inputID;
}

/** Always two digits, 5 is '05' */
export function volumeCommand(zone: Zone, volume: number): string {
  return prefix(zone, 'MV') + String(volume).padStart(2, '0');
}

export function volumeStepCommand(zone: Zone, up: boolean): string {
  return prefix(zone, 'MV') + (up ? 'UP' : 'DOWN');
}

export function muteCommand(zone: Zone, mute: boolean): string {
  return `${prefix(zone, '')}MU${mute ? 'ON' : 'OFF'}`;
}

export function limitVolume(volume: number): number {
  return Math.min(MAX_VOLUME, Math.max(0, Math.round(volume)));
}

/* Quick Select */

/* Sound modes */

/* Sleep timer */

/* Dynamic Volume */
/** Receivers from before 2012 have other names for the strengths, and no documented way to switch it off. */
const DYNAMIC_VOLUME = { light: 'LIT', medium: 'MED', heavy: 'HEV' } as const;

export const DYNAMIC_VOLUME_QUESTION = 'PSDYNVOL ?';

/** Without a strength it goes off. */
export function dynamicVolumeCommand(strength?: keyof typeof DYNAMIC_VOLUME): string {
  return `PSDYNVOL ${strength ? DYNAMIC_VOLUME[strength] : 'OFF'}`;
}

/** True if this line says that Dynamic Volume is on, with any strength. Undefined if it is about something else. */
export function parseDynamicVolume(line: string): boolean | undefined {
  const match = /^PSDYNVOL (\w+)$/.exec(line);
  return match ? match[1] !== 'OFF' : undefined;
}

/* All Zone Stereo */

/**
 * The code that selects an input, or undefined if there is none. Codes have no spaces, and the
 * status page can show a name instead of the code.
 */
export function inputCode(input: unknown): string | undefined {
  if (typeof input !== 'string' && typeof input !== 'number') {
    return undefined;
  }
  const code = String(input).replace(/\s/g, '');
  return code.toLowerCase() === 'internetradio' ? 'IRADIO' : code || undefined;
}

/**
 * Find the input that the receiver reports. Models from 2022 on accept GAME, but report it as
 * GAME1. An input that is set up as GAME1 itself goes first.
 */
export function findInput<T extends { inputID: string }>(inputs: readonly T[], reported: string | undefined): T | undefined {
  return inputs.find(input => input.inputID === reported)
    ?? (reported === 'GAME1' ? inputs.find(input => input.inputID === 'GAME') : undefined);
}
