import type { PlatformAccessory, Service } from 'homebridge';

import type { QuickSelectConfig } from '../config.js';
import type { Receiver } from '../denon/receiver.js';
import type { DenonPlatform } from '../platform.js';
import { DenonAccessory } from './denonAccessory.js';
import { homeKitName } from './names.js';

/** The switch goes off again this time after the command */
const BUTTON_TIME = 500;

/** A Quick Select button of the receiver, as a switch. It does not show which one is active. */
export class QuickSelectAccessory extends DenonAccessory {
  private readonly service: Service;
  private buttonTimer?: NodeJS.Timeout;

  constructor(platform: DenonPlatform, receiver: Receiver, accessory: PlatformAccessory, private readonly config: QuickSelectConfig) {
    super(platform, receiver, accessory, config.zone);

    const { Service, Characteristic } = platform;
    this.service = accessory.getService(Service.Switch) ?? accessory.addService(Service.Switch, homeKitName(config.name), 'quickSelect');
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
      await this.receiver.quickSelect(this.zone, this.config.number);
    } finally {
      /* Not earlier: HomeKit shows the switch as on when this command ends, so it would stay on */
      clearTimeout(this.buttonTimer);
      this.buttonTimer = setTimeout(() => this.showOff(), BUTTON_TIME);
    }
  }
}
