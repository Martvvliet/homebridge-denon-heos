import type { PlatformAccessory, Service } from 'homebridge';

import type { AllZoneStereoConfig } from '../config.js';
import { allZoneStereoCommand } from '../denon/commands.js';
import type { ZoneState } from '../denon/control.js';
import type { Receiver } from '../denon/receiver.js';
import { errorMessage } from '../log.js';
import type { DenonPlatform } from '../platform.js';
import { DenonAccessory } from './denonAccessory.js';
import { homeKitName } from './names.js';

/** After switching on, the receiver needs time to start, and a TV can select its default input after 8 seconds */
const START_DELAY = 10000;
/** How long the main zone may stay off after the switch went on, for a scene that also switches the receiver on */
const WAIT_FOR_POWER = 30000;
/** HomeKit shows the switch as on when a command ends, so going off again must be a moment later */
const SWITCH_BACK_DELAY = 500;

/**
 * A switch for All Zone Stereo: the other zones play what the main zone plays. It only sends that
 * command, and never switches on a zone.
 */
export class AllZoneStereoAccessory extends DenonAccessory {
  private readonly service: Service;

  /** What the receiver told last. If it does not tell, what HomeKit chose last. */
  private active: boolean;
  /** HomeKit switched it on, but the main zone is off or still starting */
  private waiting = false;
  private waitTimer?: NodeJS.Timeout;
  private showTimer?: NodeJS.Timeout;
  private startTimer?: NodeJS.Timeout;
  /** The main zone is on, and had time to start */
  private ready = false;
  /** What the last command must have done, until the receiver tells it */
  private expected?: boolean;
  private warned = false;

  constructor(platform: DenonPlatform, receiver: Receiver, accessory: PlatformAccessory, config: AllZoneStereoConfig) {
    super(platform, receiver, accessory, config.zone);

    /* Over HTTP, the receiver can't tell it after a restart of Homebridge */
    this.active = accessory.context.allZoneStereo === true;

    const { Service, Characteristic } = platform;
    this.service = accessory.getService(Service.Switch) ?? accessory.addService(Service.Switch, homeKitName(config.name), 'allZoneStereo');
    this.service.getCharacteristic(Characteristic.On)
      .onGet(() => this.isOn())
      .onSet(this.command(value => this.setOn(!!value)));

    /* The question is not in the documents of 2012 and 2013. Those models only tell a change. */
    receiver.useSetting(1, 'MNZST?');
    receiver.on('line', (line, reported) => this.handleLine(line, reported));
  }

  protected updateState(state: Readonly<ZoneState>) {
    if (state.power) {
      this.startTimer ??= setTimeout(() => void this.start(), START_DELAY);
    } else {
      clearTimeout(this.startTimer);
      this.startTimer = undefined;
      this.ready = false;
      this.expected = undefined;
      /* The receiver ends All Zone Stereo when its main zone goes off */
      this.setActive(false);
    }
    this.show();
  }

  private isOn(): boolean {
    return this.waiting || (this.active && this.state.power);
  }

  private show() {
    this.service.updateCharacteristic(this.platform.Characteristic.On, this.isOn());
  }

  private async setOn(on: boolean) {
    this.stopWaiting();
    if (on && !this.ready) {
      this.waiting = true;
      this.waitTimer = setTimeout(() => this.giveUp(), WAIT_FOR_POWER);
    } else if (this.state.power) {
      try {
        await this.sendCommand(on);
      } finally {
        /* HomeKit keeps its own value after a failure */
        clearTimeout(this.showTimer);
        this.showTimer = setTimeout(() => this.show(), SWITCH_BACK_DELAY);
      }
    }
  }

  private stopWaiting() {
    this.waiting = false;
    clearTimeout(this.waitTimer);
  }

  /** Not later: music in other rooms would be a surprise if somebody switches the receiver on after hours. */
  private giveUp() {
    if (this.waiting && !this.state.power) {
      this.stopWaiting();
      this.platform.log.info(`${this.accessory.displayName}: the receiver is off, so All Zone Stereo is not started.`);
      this.show();
    }
  }

  private async start() {
    this.ready = true;
    if (!this.waiting) {
      return;
    }
    this.stopWaiting();
    try {
      await this.sendCommand(true);
    } catch (error) {
      this.platform.log.error(`${this.accessory.displayName}: ${errorMessage(error)}`);
    }
    this.show();
  }

  private async sendCommand(on: boolean) {
    await this.receiver.setSetting(allZoneStereoCommand(on));
    this.expected = on;
  }

  private handleLine(line: string, reported: boolean) {
    const on = line === allZoneStereoCommand(true);
    if ((on || line === allZoneStereoCommand(false)) && this.state.power) {
      this.updateActive(on, reported);
    }
  }

  private updateActive(on: boolean, reported: boolean) {
    this.setActive(on);
    this.show();
    if (reported) {
      if (this.expected && !on && !this.warned) {
        this.warned = true;
        this.platform.log.warn(`${this.accessory.displayName}: the receiver did not start All Zone Stereo. `
          + 'It is not possible if "HDMI Audio Out" is set to TV in the menu of the receiver, and not every model has it.');
      }
      this.expected = undefined;
    }
  }

  private setActive(on: boolean) {
    this.active = on;
    /* Homebridge writes its cache to disk then, so only after a change */
    if ((this.accessory.context.allZoneStereo === true) !== on) {
      this.accessory.context.allZoneStereo = on;
      this.platform.api.updatePlatformAccessories([this.accessory]);
    }
  }
}
