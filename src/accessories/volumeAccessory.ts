import type { Characteristic, PlatformAccessory, Service, WithUUID } from 'homebridge';

import type { VolumeConfig } from '../config.js';
import type { AudioDevice } from '../denon/audioDevice.js';
import type { ZoneState } from '../denon/control.js';
import type { DenonPlatform } from '../platform.js';
import { DenonAccessory } from './denonAccessory.js';
import { homeKitName } from './names.js';

/** The volume of a receiver or HEOS speaker as a light bulb, fan or speaker. A muted one is a bulb or fan that is off. */
export class VolumeAccessory extends DenonAccessory<AudioDevice> {
  private readonly service: Service;
  private readonly sound: WithUUID<new () => Characteristic>;
  private readonly level: WithUUID<new () => Characteristic>;

  constructor(platform: DenonPlatform, receiver: AudioDevice, accessory: PlatformAccessory, private readonly config: VolumeConfig) {
    super(platform, receiver, accessory, config.zone);

    const { Service, Characteristic } = platform;
    const [type, sound, level] = {
      bulb: [Service.Lightbulb, Characteristic.On, Characteristic.Brightness] as const,
      fan: [Service.Fanv2, Characteristic.Active, Characteristic.RotationSpeed] as const,
      speaker: [Service.Speaker, Characteristic.Mute, Characteristic.Volume] as const,
    }[config.controlType];
    this.sound = sound;
    this.level = level;

    this.service = accessory.getService(type) ?? accessory.addService(type, homeKitName(config.name), 'volumeInput');
    this.service.getCharacteristic(sound)
      .onGet(() => this.soundValue(this.state))
      .onSet(this.command(value => receiver.setMute(this.zone, config.controlType === 'speaker' ? !!value : !value)));
    this.service.getCharacteristic(level)
      .onGet(() => this.state.volume ?? 0)
      .onSet(this.command(value => receiver.setVolume(this.zone, Math.min(Number(value), config.volumeLimit))));
  }

  protected updateState(state: Readonly<ZoneState>) {
    if (state.volume !== undefined) {
      this.service.updateCharacteristic(this.level, state.volume);
    }
    this.service.updateCharacteristic(this.sound, this.soundValue(state));
  }

  private soundValue(state: Readonly<ZoneState>): boolean | number {
    const audible = state.power && !state.mute;
    switch (this.config.controlType) {
    case 'bulb':
      return audible;
    case 'fan':
      return audible ? 1 : 0;
    case 'speaker':
      return state.power && state.mute;
    }
  }
}
