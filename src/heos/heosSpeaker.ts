import { EventEmitter } from 'node:events';

import type { AudioDevice } from '../denon/audioDevice.js';
import type { Zone } from '../denon/commands.js';
import type { ZoneState } from '../denon/control.js';
import type { DeviceInfo, ReceiverEvents } from '../denon/receiver.js';
import type { Log } from '../log.js';
import { PLUGIN_VERSION } from '../settings.js';
import { HeosClient } from './heosClient.js';

/** HomeKit keeps the value it asked for, also if the limit made it lower. So show the real one a moment later. */
const CONFIRM_DELAY = 500;

/**
 * A HEOS speaker without a receiver. Everything goes through HEOS: it never uses HTTP or Telnet,
 * and needs no polling, because HEOS reports every change. It has one zone, and no inputs.
 */
export class HeosSpeaker extends EventEmitter<ReceiverEvents> implements AudioDevice {
  readonly client: HeosClient;
  private deviceInfo: DeviceInfo = { manufacturer: 'Denon', model: 'HEOS speaker', serialNumber: 'MVV123', firmware: PLUGIN_VERSION };
  private confirmTimer?: NodeJS.Timeout;

  constructor(readonly host: string, log: Log) {
    super();
    /* Every accessory listens */
    this.setMaxListeners(0);
    this.client = new HeosClient({
      host,
      speaker: true,
      device: () => ({ serial: this.info.serialNumber, model: this.info.model }),
      log,
    });
    this.client.on('ready', () => this.report());
    this.client.on('lost', () => this.report());
    this.client.on('volume', () => this.report());
  }

  get info(): DeviceInfo {
    return this.deviceInfo;
  }

  setInfo(info: Partial<DeviceInfo>) {
    this.deviceInfo = { ...this.deviceInfo, ...info };
    this.emit('info', info);
  }

  /** HEOS has no power. Like a receiver, a speaker that can not be reached is shown as off. */
  state(): Readonly<ZoneState> {
    return { power: this.client.ready, input: undefined, volume: this.client.volume, mute: this.client.mute };
  }

  useZone() {
    /* There is only one */
  }

  async setVolume(_zone: Zone, volume: number): Promise<void> {
    await this.client.setVolume(volume);
    this.confirm();
  }

  async setMute(_zone: Zone, mute: boolean): Promise<void> {
    await this.client.setMute(mute);
    this.confirm();
  }

  private confirm() {
    clearTimeout(this.confirmTimer);
    this.confirmTimer = setTimeout(() => this.report(), CONFIRM_DELAY);
  }

  private report() {
    this.emit('state', 1, this.state());
  }
}
