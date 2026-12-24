import type { PlatformAccessory, Service } from 'homebridge';

import type { SwitchConfig } from '../config.js';
import { findInput } from '../denon/commands.js';
import type { ZoneState } from '../denon/control.js';
import type { Receiver } from '../denon/receiver.js';
import type { DenonPlatform } from '../platform.js';
import { DenonAccessory } from './denonAccessory.js';
import { homeKitName } from './names.js';

/** With keepPower, switching off does nothing. The switch then shows the real state again after this time. */
const RESTORE_DELAY = 1000;

/** A switch that is on while the receiver uses its input, or with pollAllInput while the receiver is on. With keepPower, it also shows its input in standby. */
export class SwitchAccessory extends DenonAccessory {
  private readonly service: Service;

  constructor(platform: DenonPlatform, receiver: Receiver, accessory: PlatformAccessory, private readonly config: SwitchConfig) {
    super(platform, receiver, accessory, config.zone);

    this.service = accessory.getService(platform.Service.Switch)
      ?? accessory.addService(platform.Service.Switch, homeKitName(config.name), 'legacyInput');
    this.service.getCharacteristic(platform.Characteristic.On)
      .onGet(() => this.isOn(this.state))
      .onSet(this.command(value => this.setOn(value === true || value === 1)));
  }

  protected updateState(state: Readonly<ZoneState>) {
    this.service.updateCharacteristic(this.platform.Characteristic.On, this.isOn(state));
  }

  private isOn(state: Readonly<ZoneState>): boolean {
    const { inputID, pollAllInput, keepPower } = this.config;
    return (state.power || keepPower) && (pollAllInput || !inputID || !!findInput([{ inputID }], state.input));
  }

  private async setOn(on: boolean) {
    if (this.config.keepPower) {
      await this.selectOnly(on);
      return;
    }
    /* The known state can be some seconds old, so always send off. Never an input with it, that could wake the receiver. */
    if (!on || !this.state.power) {
      await this.receiver.setPower(this.zone, on);
    }
    if (on && this.config.inputID) {
      await this.receiver.setInput(this.zone, this.config.inputID, this.config.defaultVolume);
    }
  }

  /** There is no command to deselect an input, so off sends nothing. */
  private async selectOnly(on: boolean) {
    if (on && this.config.inputID) {
      await this.receiver.setInput(this.zone, this.config.inputID, this.config.defaultVolume);
    } else {
      /* Later, because HomeKit still sets its own value when this function is done */
      setTimeout(() => this.updateState(this.state), RESTORE_DELAY);
    }
  }
}
