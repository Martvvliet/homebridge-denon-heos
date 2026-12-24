import type { PlatformAccessory, Service } from 'homebridge';

import type { DynamicVolumeConfig } from '../config.js';
import { dynamicVolumeCommand, DYNAMIC_VOLUME_QUESTION, parseDynamicVolume } from '../denon/commands.js';
import type { ZoneState } from '../denon/control.js';
import type { Receiver } from '../denon/receiver.js';
import { errorMessage } from '../log.js';
import type { DenonPlatform } from '../platform.js';
import { DenonAccessory } from './denonAccessory.js';
import { homeKitName } from './names.js';

/** After switching on, the receiver needs time to start, and a TV can select its default input after 8 seconds */
const START_DELAY = 10000;

/** Homebridge saves this with the accessory. */
interface Memory {
  /** On or off for every input, as the receiver has a setting for each. With HTTP, this is what was chosen in HomeKit. */
  on: Record<string, boolean>;
  /** What HomeKit asked while the zone was off. It is sent once, when the zone is on. */
  wish?: boolean;
}

/** A switch for Audyssey Dynamic Volume, with the strength of the config. It only changes the selected input. */
export class DynamicVolumeAccessory extends DenonAccessory {
  private readonly service: Service;
  private readonly memory: Memory;

  private input?: string;
  private startTimer?: NodeJS.Timeout;
  /** The zone is on, and had time to start */
  private ready = false;

  constructor(platform: DenonPlatform, receiver: Receiver, accessory: PlatformAccessory, private readonly config: DynamicVolumeConfig) {
    super(platform, receiver, accessory, config.zone);

    const saved = accessory.context.dynamicVolume as Partial<Memory> | undefined;
    this.memory = { ...saved, on: { ...saved?.on } };

    const { Service, Characteristic } = platform;
    this.service = accessory.getService(Service.Switch) ?? accessory.addService(Service.Switch, homeKitName(config.name), 'dynamicVolume');
    this.service.getCharacteristic(Characteristic.On)
      .onGet(() => this.isOn())
      .onSet(this.command(value => this.setOn(!!value)));

    receiver.useSetting(config.zone, DYNAMIC_VOLUME_QUESTION);
    receiver.on('line', line => {
      const on = parseDynamicVolume(line);
      if (on !== undefined) {
        this.updateDynamicVolume(on);
      }
    });
  }

  protected updateState(state: Readonly<ZoneState>) {
    this.input = state.input;
    if (!state.power || state.input === undefined) {
      clearTimeout(this.startTimer);
      this.startTimer = undefined;
      this.ready = false;
    } else {
      this.startTimer ??= setTimeout(() => void this.start(), START_DELAY);
    }
    this.show();
  }

  private isOn(): boolean {
    const { on, wish } = this.memory;
    if (!this.ready && wish !== undefined) {
      return wish;
    }
    return on[this.input ?? ''] ?? false;
  }

  private show() {
    this.service.updateCharacteristic(this.platform.Characteristic.On, this.isOn());
  }

  /** Send what HomeKit asked while the zone was off. Not again if it fails, only the next time that the zone goes on. */
  private async start() {
    this.ready = true;
    const { wish } = this.memory;
    if (wish !== undefined) {
      try {
        await this.send(wish);
      } catch (error) {
        this.platform.log.error(`${this.accessory.displayName}: ${errorMessage(error)}`);
      }
    }
    this.show();
  }

  private async setOn(on: boolean) {
    if (this.ready) {
      return this.send(on);
    }
    this.memory.wish = on;
    this.save();
    this.platform.log.info(`${this.accessory.displayName}: the receiver is off or just starting, so Dynamic Volume goes ${on ? 'on' : 'off'} later.`);
  }

  private async send(on: boolean) {
    await this.receiver.setSetting(dynamicVolumeCommand(on ? this.config.strength : undefined));
    delete this.memory.wish;
    this.save();
  }

  private updateDynamicVolume(on: boolean) {
    if (this.state.power && this.input !== undefined) {
      this.memory.on[this.input] = on;
      this.save();
      this.show();
    }
  }

  /** Homebridge writes its cache to disk then, so only after a change. */
  private save() {
    const { context } = this.accessory;
    if (JSON.stringify(context.dynamicVolume) !== JSON.stringify(this.memory)) {
      context.dynamicVolume = structuredClone(this.memory);
      this.platform.api.updatePlatformAccessories([this.accessory]);
    }
  }
}
