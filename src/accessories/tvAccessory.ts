import type { PlatformAccessory, Service } from 'homebridge';

import type { InputConfig, TvConfig } from '../config.js';
import type { RemoteKey } from '../denon/commands.js';
import type { ZoneState } from '../denon/control.js';
import type { Receiver } from '../denon/receiver.js';
import type { DenonPlatform } from '../platform.js';
import { DenonAccessory } from './denonAccessory.js';
import { homeKitName, type NameStore } from './names.js';

/** The order of the inputs, as in the settings. Without it, the Home app chooses one itself. */
function displayOrder(inputs: InputConfig[]): string {
  /* A list in the TLV8 format of HomeKit: every number is item 1, with an empty item 0 between them */
  const items = inputs.map(({ identifier }) => {
    const item = Buffer.from([1, 4, 0, 0, 0, 0]);
    item.writeUInt32LE(identifier, 2);
    return item;
  });
  return Buffer.concat(items.flatMap((item, index) => index ? [Buffer.from([0, 0]), item] : [item])).toString('base64');
}

/** The receiver as a television, with its inputs, its volume and the remote in Control Center. */
export class TvAccessory extends DenonAccessory {
  private readonly tv: Service;
  private readonly speaker: Service;

  constructor(
    platform: DenonPlatform,
    receiver: Receiver,
    accessory: PlatformAccessory,
    private readonly config: TvConfig,
    private readonly names: NameStore,
  ) {
    super(platform, receiver, accessory, config.zone);
    this.tv = this.createTv();
    this.speaker = this.createSpeaker();
    for (const input of config.inputs) {
      this.addInput(input);
    }
    this.tv.setCharacteristic(platform.Characteristic.DisplayOrder, displayOrder(config.inputs));
    this.updateState(this.state);
  }

  protected updateState(state: Readonly<ZoneState>) {
    const { Characteristic } = this.platform;
    this.tv.updateCharacteristic(Characteristic.Active, state.power ? 1 : 0);
    if (state.input) {
      this.tv.updateCharacteristic(Characteristic.ActiveIdentifier, this.activeIdentifier(state));
    }
    if (state.volume !== undefined) {
      this.speaker.updateCharacteristic(Characteristic.Volume, state.volume);
    }
    this.speaker.updateCharacteristic(Characteristic.Mute, state.power && state.mute);
  }

  /** The number of the current input. An input that is not in the list gets a number that no input has. */
  private activeIdentifier(state: Readonly<ZoneState>): number {
    const { inputs } = this.config;
    const active = inputs.find(input => input.inputID === state.input);
    return active?.identifier ?? Math.max(-1, ...inputs.map(input => input.identifier)) + 1;
  }

  private createTv(): Service {
    const { Service, Characteristic } = this.platform;
    const { switchInfoMenu, name } = this.config;

    const tv = this.accessory.addService(Service.Television, homeKitName(name), 'tvService');
    this.setupName(tv, 'television', name);
    tv.setCharacteristic(Characteristic.SleepDiscoveryMode, Characteristic.SleepDiscoveryMode.ALWAYS_DISCOVERABLE);
    tv.getCharacteristic(Characteristic.Active)
      .onGet(() => this.state.power ? 1 : 0)
      .onSet(this.command(value => this.setActive(value === 1 || value === true)));
    tv.getCharacteristic(Characteristic.ActiveIdentifier)
      .onGet(() => this.activeIdentifier(this.state))
      .onSet(this.command(value => this.selectInput(Number(value))));
    tv.getCharacteristic(Characteristic.PowerModeSelection)
      .onSet(this.command(() => this.receiver.sendKey(this.zone, switchInfoMenu ? 'info' : 'settings')));

    const { RemoteKey } = Characteristic;
    const keys = new Map<number, RemoteKey>([
      [RemoteKey.REWIND, 'rewind'],
      [RemoteKey.FAST_FORWARD, 'fastForward'],
      [RemoteKey.NEXT_TRACK, 'next'],
      [RemoteKey.PREVIOUS_TRACK, 'previous'],
      [RemoteKey.ARROW_UP, 'up'],
      [RemoteKey.ARROW_DOWN, 'down'],
      [RemoteKey.ARROW_LEFT, 'left'],
      [RemoteKey.ARROW_RIGHT, 'right'],
      [RemoteKey.SELECT, 'select'],
      [RemoteKey.BACK, 'back'],
      [RemoteKey.EXIT, 'back'],
      [RemoteKey.PLAY_PAUSE, 'playPause'],
      [RemoteKey.INFORMATION, switchInfoMenu ? 'settings' : 'info'],
    ]);
    tv.getCharacteristic(RemoteKey).onSet(this.command(async value => {
      const key = keys.get(Number(value));
      if (key) {
        await this.receiver.sendKey(this.zone, key);
      }
    }));
    return tv;
  }

  private createSpeaker(): Service {
    const { Service, Characteristic } = this.platform;
    const speaker = this.accessory.addService(Service.TelevisionSpeaker, `${homeKitName(this.config.name)} Volume`, 'tvSpeakerService');
    speaker
      .setCharacteristic(Characteristic.Active, Characteristic.Active.ACTIVE)
      .setCharacteristic(Characteristic.VolumeControlType, Characteristic.VolumeControlType.ABSOLUTE);
    speaker.getCharacteristic(Characteristic.VolumeSelector)
      .onSet(this.command(value => this.receiver.stepVolume(this.zone, value === Characteristic.VolumeSelector.INCREMENT)));
    speaker.getCharacteristic(Characteristic.Volume)
      .onGet(() => this.state.volume ?? 0)
      .onSet(this.command(value => this.receiver.setVolume(this.zone, Number(value))));
    speaker.getCharacteristic(Characteristic.Mute)
      .onGet(() => this.state.power && this.state.mute)
      .onSet(this.command(value => this.receiver.setMute(this.zone, !!value)));
    this.tv.addLinkedService(speaker);
    return speaker;
  }

  private addInput({ identifier, inputID, name }: InputConfig) {
    const { Service, Characteristic } = this.platform;
    const input = this.accessory.addService(Service.InputSource, homeKitName(inputID), `inputSource${identifier}`);
    input
      .setCharacteristic(Characteristic.Identifier, identifier)
      .setCharacteristic(Characteristic.IsConfigured, Characteristic.IsConfigured.CONFIGURED)
      .setCharacteristic(Characteristic.InputSourceType, Characteristic.InputSourceType.APPLICATION)
      .setCharacteristic(Characteristic.CurrentVisibilityState, Characteristic.CurrentVisibilityState.SHOWN);
    this.setupName(input, `input ${inputID}`, name);
    this.tv.addLinkedService(input);
  }

  /** Show the name from the config, or the one that somebody gave it in the Home app. */
  private setupName(service: Service, key: string, name: string) {
    service.getCharacteristic(this.platform.Characteristic.ConfiguredName)
      .updateValue(this.names.get(key, name))
      .onSet(value => this.names.set(key, name, String(value)));
  }

  private async setActive(on: boolean) {
    const wasOn = this.state.power;
    await this.receiver.setPower(this.zone, on);
    const { defaultInputID, inputs } = this.config;
    if (on && !wasOn && defaultInputID) {
      const defaultVolume = inputs.find(input => input.inputID === defaultInputID)?.defaultVolume ?? 0;
      this.receiver.scheduleDefaultInput(this.zone, defaultInputID, defaultVolume);
    }
  }

  private async selectInput(identifier: number) {
    const input = this.config.inputs.find(input => input.identifier === identifier);
    if (!input) {
      throw new Error(`Input ${identifier} does not exist`);
    }
    await this.receiver.setInput(this.zone, input.inputID, input.defaultVolume);
  }
}
