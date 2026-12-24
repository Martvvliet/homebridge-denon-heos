import type { EventEmitter } from 'node:events';

import type { Zone } from './commands.js';
import type { ZoneState } from './control.js';
import type { DeviceInfo, ReceiverEvents } from './receiver.js';

/** What a receiver and a stand-alone HEOS speaker have in common. The commands fail if the device did not get them. */
export interface AudioDevice extends Pick<EventEmitter<ReceiverEvents>, 'on'> {
  readonly host: string;
  readonly info: DeviceInfo;
  setInfo(info: Partial<DeviceInfo>): void;
  state(zone: Zone): Readonly<ZoneState>;
  useZone(zone: Zone): void;
  setVolume(zone: Zone, volume: number): Promise<void>;
  setMute(zone: Zone, mute: boolean): Promise<void>;
}
