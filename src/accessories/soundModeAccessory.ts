import type { PlatformAccessory, Service } from 'homebridge';

import type { SoundModeConfig } from '../config.js';
import type { Receiver } from '../denon/receiver.js';
import { soundModeCommand } from '../denon/soundModes.js';
import type { DenonPlatform } from '../platform.js';
import { DenonAccessory } from './denonAccessory.js';
import { homeKitName } from './names.js';

/** The switch goes off again this time after the command */
const BUTTON_TIME = 1000;

/**
 * A button that chooses a sound mode. It does not show which mode is on: after MOVIE, the receiver
 * reports what it made of it for this sound, like DOLBY ATMOS.
 */
export class SoundModeAccessory extends DenonAccessory {
  private readonly service: Service;
  private buttonTimer?: NodeJS.Timeout;

  constructor(platform: DenonPlatform, receiver: Receiver, accessory: PlatformAccessory, private readonly config: SoundModeConfig) {
    super(platform, receiver, accessory, config.zone);

    const { Service, Characteristic } = platform;
    this.service = accessory.getService(Service.Switch) ?? accessory.addService(Service.Switch, homeKitName(config.name), 'soundMode');
    this.service.getCharacteristic(Characteristic.On)
      .onGet(() => false)
      .onSet(this.command(value => this.press(!!value)));
    this.showOff();
  }

  /** A button has no state to show. */
  protected updateState() {}

  private showOff() {
    this.service.updateCharacteristic(this.platform.Characteristic.On, false);
  }

  private async press(on: boolean) {
    if (!on) {
      return;
    }
    try {
      if (this.state.power) {
        await this.receiver.setSetting(soundModeCommand(this.config.mode));
      } else {
        this.platform.log.info(`${this.accessory.displayName}: the receiver is off, so the sound mode is not changed.`);
      }
    } finally {
      /* Not earlier: HomeKit shows the switch as on when this command ends, so it would stay on */
      clearTimeout(this.buttonTimer);
      this.buttonTimer = setTimeout(() => this.showOff(), BUTTON_TIME);
    }
  }
}
