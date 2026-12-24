import type { CharacteristicValue, PlatformAccessory } from 'homebridge';

import type { AudioDevice } from '../denon/audioDevice.js';
import type { Zone } from '../denon/commands.js';
import type { ZoneState } from '../denon/control.js';
import type { DeviceInfo, Receiver } from '../denon/receiver.js';
import { errorMessage } from '../log.js';
import type { DenonPlatform } from '../platform.js';

/** Only changes the details that are given, so a restored accessory keeps what was found before. */
export function setInformation(platform: DenonPlatform, accessory: PlatformAccessory, info: Partial<DeviceInfo>) {
  const { Service, Characteristic } = platform;
  const service = accessory.getService(Service.AccessoryInformation);
  for (const [characteristic, value] of [
    [Characteristic.Manufacturer, info.manufacturer],
    [Characteristic.Model, info.model],
    [Characteristic.SerialNumber, info.serialNumber],
    [Characteristic.FirmwareRevision, info.firmware],
  ] as const) {
    if (value) {
      service?.setCharacteristic(characteristic, value);
    }
  }
}

/** What all accessories share: device information, following the receiver or speaker, and reporting errors. */
export abstract class DenonAccessory<Device extends AudioDevice = Receiver> {
  constructor(
    protected readonly platform: DenonPlatform,
    protected readonly receiver: Device,
    protected readonly accessory: PlatformAccessory,
    protected readonly zone: Zone,
  ) {
    receiver.useZone(zone);
    receiver.on('state', (changedZone, state) => {
      if (changedZone === zone) {
        this.updateState(state);
      }
    });
    receiver.on('info', info => setInformation(platform, accessory, info));
  }

  /** Show the state of the receiver in HomeKit. */
  protected abstract updateState(state: Readonly<ZoneState>): void;

  protected get state(): Readonly<ZoneState> {
    return this.receiver.state(this.zone);
  }

  /** Make a handler for HomeKit that shows 'No Response' if the receiver did not get the command. */
  protected command(execute: (value: CharacteristicValue) => Promise<void>) {
    return async (value: CharacteristicValue) => {
      this.platform.log.trace(`${this.accessory.displayName}: set to ${value}`);
      try {
        await execute(value);
      } catch (error) {
        this.platform.log.error(`${this.accessory.displayName}: ${errorMessage(error)}`);
        const { HapStatusError, HAPStatus } = this.platform.api.hap;
        throw new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
      }
    };
  }
}
