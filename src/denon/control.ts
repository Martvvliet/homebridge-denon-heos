import type { Zone } from './commands.js';

export interface ZoneState {
  power: boolean;
  /** Undefined until the receiver reports it */
  input: string | undefined;
  /** 0 to 98, undefined until the receiver reports it */
  volume: number | undefined;
  mute: boolean;
}

/** Called with everything that is known about a zone after a response of the receiver. */
export type ReportState = (zone: Zone, state: Partial<ZoneState>) => void;

/** A way to control a receiver. The promises fail if the receiver did not get the command. */
export interface Control {
  readonly name: string;
  /** Ask for the state of a zone. The answers arrive through ReportState. */
  poll(zone: Zone): Promise<void>;
  setPower(zone: Zone, on: boolean): Promise<void>;
  /**
   * Ask for a setting, like 'MS?'. The answer arrives through onLine. HTTP has no documented way to
   * read these settings, so nothing happens there.
   */
  ask(question: string): Promise<void>;
  /** Every line that the receiver reports, also the ones that nobody asked for. Never called with HTTP. */
  onLine?: (line: string) => void;
  /** Send a command of Denon's protocol, see commands.ts. */
  send(command: string): Promise<void>;
  stop(): void;
}
