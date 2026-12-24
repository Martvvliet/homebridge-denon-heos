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
/** Always three digits, 5 minutes is SLP005. 0 cancels the timer. */
export function sleepTimerCommand(zone: Zone, minutes: number): string {
  return `${prefix(zone, '')}SLP${minutes ? String(minutes).padStart(3, '0') : 'OFF'}`;
}

export function sleepTimerQuestion(zone: Zone): string {
  return `${prefix(zone, '')}SLP?`;
}

/** The minutes in a line like SLP030 or Z2SLPOFF, 0 is no timer. Undefined if it is about something else. */
export function sleepTimerMinutes(zone: Zone, line: string): number | undefined {
  const start = `${prefix(zone, '')}SLP`;
  const value = line.startsWith(start) ? line.slice(start.length) : '';
  return value === 'OFF' ? 0 : /^\d{3}$/.test(value) ? Number(value) : undefined;
}

/* Dynamic Volume */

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
