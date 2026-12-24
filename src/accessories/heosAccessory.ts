import type { PlatformAccessory, Service } from 'homebridge';

import type { HeosConfig } from '../config.js';
import type { AudioDevice } from '../denon/audioDevice.js';
import type { HeosClient } from '../heos/heosClient.js';
import type { DenonPlatform } from '../platform.js';
import { DenonAccessory } from './denonAccessory.js';
import { homeKitName } from './names.js';

/** A favorite is a button: its switch goes off again after this time */
const BUTTON_TIME = 1000;

/** A switch that plays and pauses HEOS music, or one that starts a station from the HEOS Favorites. */
export class HeosAccessory extends DenonAccessory<AudioDevice> {
  private readonly service: Service;
  private buttonTimer?: NodeJS.Timeout;

  constructor(
    platform: DenonPlatform,
    receiver: AudioDevice,
    accessory: PlatformAccessory,
    private readonly heos: HeosClient,
    private readonly config: HeosConfig,
  ) {
    super(platform, receiver, accessory, config.zone);

    const { Service, Characteristic } = platform;
    this.service = accessory.getService(Service.Switch) ?? accessory.addService(Service.Switch, homeKitName(config.name), 'heosControl');
    this.service.getCharacteristic(Characteristic.On)
      .onGet(() => this.isOn())
      .onSet(this.command(value => this.setOn(!!value)));
    heos.on('playState', () => this.show());
    this.show();
  }

  /** The state of HEOS counts here, not the one of the receiver. */
  protected updateState() {}

  private isOn(): boolean {
    return this.config.favorite === undefined && this.heos.playState === 'play';
  }

  private show() {
    this.service.updateCharacteristic(this.platform.Characteristic.On, this.isOn());
  }

  private async setOn(on: boolean) {
    const { favorite } = this.config;
    if (favorite === undefined) {
      await (on ? this.heos.play() : this.heos.pause());
    } else if (on) {
      try {
        await this.heos.playFavorite(favorite);
      } finally {
        /* Not earlier: HomeKit shows the switch as on when this command ends, so it would stay on */
        clearTimeout(this.buttonTimer);
        this.buttonTimer = setTimeout(() => this.show(), BUTTON_TIME);
      }
    }
  }
}
