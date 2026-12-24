import type { PlatformAccessory, Service } from 'homebridge';

import type { SubwooferConfig } from '../config.js';
import { MIN_SUBWOOFER_LEVEL, type Subwoofer } from '../denon/commands.js';
import type { SubwooferLevels, ZoneState } from '../denon/control.js';
import type { Receiver } from '../denon/receiver.js';
import { errorMessage } from '../log.js';
import type { DenonPlatform } from '../platform.js';
import { DenonAccessory } from './denonAccessory.js';
import { homeKitName } from './names.js';

/** After switching on, the receiver needs time to start, and a TV can select its default input after 8 seconds */
const START_DELAY = 10000;

/** Homebridge saves this with the accessory. The receiver has other levels for every input, so this has too. */
interface Memory {
  /** The levels before this switch turned them down, by input. Kept until the next time, as a receiver can ignore a command. */
  before: Record<string, SubwooferLevels>;
  /** Inputs with a subwoofer that is turned down, as far as known */
  down: Record<string, boolean>;
  /** What HomeKit asked while the zone was off. It is sent once, when the zone is on. */
  wish?: boolean;
}

/** A switch that turns the subwoofer down to -12 dB, and back to the level it had. It only changes the selected input. */
export class SubwooferAccessory extends DenonAccessory {
  private readonly service: Service;
  private readonly memory: Memory;

  private input?: string;
  /** Of the selected input, empty until the receiver tells them or a command sets them */
  private levels: SubwooferLevels = {};
  private startTimer?: NodeJS.Timeout;
  /** The zone is on, and had time to start */
  private ready = false;
  /** What the last command must have done, until the receiver tells its level */
  private expected?: { input: string; down: boolean };
  private warned = false;
  /** The last change, also if it failed */
  private changing: Promise<void> = Promise.resolve();

  constructor(platform: DenonPlatform, receiver: Receiver, accessory: PlatformAccessory, private readonly config: SubwooferConfig) {
    super(platform, receiver, accessory, config.zone);

    const saved = accessory.context.subwoofer as Partial<Memory> | undefined;
    this.memory = { ...saved, before: { ...saved?.before }, down: { ...saved?.down } };

    const { Service, Characteristic } = platform;
    this.service = accessory.getService(Service.Switch) ?? accessory.addService(Service.Switch, homeKitName(config.name), 'subwooferControl');
    this.service.getCharacteristic(Characteristic.On)
      .onGet(() => this.isOn())
      .onSet(this.command(value => this.setOn(!!value)));

    receiver.useSubwoofers();
    receiver.on('subwoofers', (levels, reported) => this.updateLevels(levels, reported));
  }

  protected updateState(state: Readonly<ZoneState>) {
    if (state.input !== this.input) {
      this.input = state.input;
      this.levels = {};
    }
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
    const { down, wish } = this.memory;
    if (!this.ready && wish !== undefined) {
      return wish;
    }
    return !down[this.input ?? ''];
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
        await this.sendLevels(wish);
      } catch (error) {
        this.platform.log.error(`${this.accessory.displayName}: ${errorMessage(error)}`);
      }
    }
    this.show();
  }

  private async setOn(on: boolean) {
    if (this.ready) {
      return this.sendLevels(on);
    }
    this.memory.wish = on;
    this.save();
    this.platform.log.info(`${this.accessory.displayName}: the receiver is off or just starting, so the subwoofer is turned ${on ? 'up' : 'down'} later.`);
  }

  /** One change at a time: turning up needs to know what turning down did, also if the receiver has not answered yet. */
  private sendLevels(on: boolean): Promise<void> {
    const change = this.changing.then(() => this.changeLevels(on));
    this.changing = change.catch(() => {});
    return change;
  }

  private async changeLevels(on: boolean) {
    const input = this.input ?? '';
    const { before, down } = this.memory;
    const isUp = ([, level]: [string, number]) => level > MIN_SUBWOOFER_LEVEL;
    if (!on) {
      /* Before sending, so the levels are not lost if the plugin stops now. -12 is never a level to go back to. */
      before[input] = { ...before[input], ...Object.fromEntries(Object.entries(this.levels).filter(isUp)) };
      this.save();
    }

    /* Only the first subwoofer always exists. The receiver tells if there are more. */
    const subwoofers = Object.keys({ SW: 0, ...this.levels, ...before[input] }) as Subwoofer[];
    const wanted: SubwooferLevels = {};
    for (const subwoofer of subwoofers) {
      if (!on) {
        wanted[subwoofer] = MIN_SUBWOOFER_LEVEL;
      } else if (down[input] || this.levels[subwoofer] === MIN_SUBWOOFER_LEVEL) {
        wanted[subwoofer] = before[input]?.[subwoofer] ?? this.config.normalLevel;
      }
    }
    if (Object.keys(wanted).length) {
      await this.receiver.setSubwoofers(wanted);
      this.expected = { input, down: !on };
    }
    delete this.memory.wish;
    this.save();
  }

  private updateLevels(levels: SubwooferLevels, reported: boolean) {
    if (this.input === undefined) {
      return;
    }
    Object.assign(this.levels, levels);
    const down = Object.values(this.levels).every(level => level <= MIN_SUBWOOFER_LEVEL);
    if (down) {
      this.memory.down[this.input] = true;
    } else {
      delete this.memory.down[this.input];
    }
    this.save();
    this.show();
    if (reported) {
      this.checkResult(down);
    }
    this.expected = undefined;
  }

  /** A receiver can accept a command and still ignore it. Only tell why, as sending it again would do the same. */
  private checkResult(down: boolean) {
    const { expected } = this;
    if (!this.warned && expected && expected.input === this.input && expected.down !== down) {
      this.warned = true;
      this.platform.log.warn(`${this.accessory.displayName}: the receiver did not change the level of the subwoofer. `
        + 'This can happen if nothing is playing, or if the sound mode or a setting in the menu of the receiver does not allow it.');
    }
  }

  /** Homebridge writes its cache to disk then, so only after a change. */
  private save() {
    const { context } = this.accessory;
    if (JSON.stringify(context.subwoofer) !== JSON.stringify(this.memory)) {
      context.subwoofer = structuredClone(this.memory);
      this.platform.api.updatePlatformAccessories([this.accessory]);
    }
  }
}
