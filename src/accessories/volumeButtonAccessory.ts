import type { PlatformAccessory, Service } from 'homebridge';

import type { VolumeButtonConfig } from '../config.js';
import type { Receiver } from '../denon/receiver.js';
import type { DenonPlatform } from '../platform.js';
import { DenonAccessory } from './denonAccessory.js';

/** The switch goes off again this time after the command */
const BUTTON_TIME = 500;

/** A button that changes the volume a few steps up or down, as a switch, so automations can use it. */
export class VolumeButtonAccessory extends DenonAccessory {
  private readonly service: Service;
  private buttonTimer?: NodeJS.Timeout;

  constructor(
    platform: DenonPlatform,
    receiver: Receiver,
    accessory: PlatformAccessory,
    private readonly config: VolumeButtonConfig,
    private readonly up: boolean,
  ) {
    super(platform, receiver, accessory, config.zone);

    const { Service, Characteristic } = platform;
    this.service = accessory.getService(Service.Switch) ?? accessory.addService(Service.Switch, accessory.displayName, 'volumeButton');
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
      await this.receiver.stepVolume(this.zone, this.up ? this.config.step : -this.config.step);
    } finally {
      /* Not earlier: HomeKit shows the switch as on when this command ends, so it would stay on */
      clearTimeout(this.buttonTimer);
      this.buttonTimer = setTimeout(() => this.showOff(), BUTTON_TIME);
    }
  }
}
