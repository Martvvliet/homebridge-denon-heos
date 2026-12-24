import type { Characteristic, PlatformAccessory, Service, WithUUID } from 'homebridge';

import type { SleepTimerConfig } from '../config.js';
import { sleepTimerCommand, sleepTimerMinutes, sleepTimerQuestion } from '../denon/commands.js';
import type { ZoneState } from '../denon/control.js';
import type { Receiver } from '../denon/receiver.js';
import { errorMessage } from '../log.js';
import type { DenonPlatform } from '../platform.js';
import { DenonAccessory } from './denonAccessory.js';
import { homeKitName } from './names.js';

/** The slider has 100 steps. The receiver itself goes to 120 minutes. */
const MAX_MINUTES = 100;
const DEFAULT_MINUTES = 30;
const MINUTE = 60000;
/** The Home app can send on and the percentage as two separate values */
const COLLECT_TIME = 100;
/** After switching on, the receiver needs time to start. After a start of the plugin it can also have been switched on just now. */
const START_DELAY = 10000;
/** A scene can switch on the receiver and start the timer at the same time, in any order */
const WAIT_FOR_POWER = 10000;

/** The sleep timer of a zone as a fan or light bulb: 1% is 1 minute, and off is no timer. */
export class SleepTimerAccessory extends DenonAccessory {
  private readonly service: Service;
  private readonly on: WithUUID<new () => Characteristic>;
  private readonly level: WithUUID<new () => Characteristic>;

  /** Of the running timer, 0 if there is none. Reported by the receiver, or else as a command set it. */
  private minutes = 0;
  private endTimer?: NodeJS.Timeout;
  /** What HomeKit sent in the last moment */
  private asked: { on?: boolean; level?: number } = {};
  private sending?: Promise<void>;
  /** Minutes to start with when the zone is on, and had time to start */
  private wish?: number;
  private power?: boolean;
  private ready = false;
  private startTimer?: NodeJS.Timeout;
  private giveUpTimer?: NodeJS.Timeout;

  constructor(platform: DenonPlatform, receiver: Receiver, accessory: PlatformAccessory, private readonly config: SleepTimerConfig) {
    super(platform, receiver, accessory, config.zone);

    const { Service, Characteristic } = platform;
    const [type, other, on, level] = config.controlType === 'fan'
      ? [Service.Fanv2, Service.Lightbulb, Characteristic.Active, Characteristic.RotationSpeed] as const
      : [Service.Lightbulb, Service.Fanv2, Characteristic.On, Characteristic.Brightness] as const;
    this.on = on;
    this.level = level;

    /* The type can change in the settings */
    const old = accessory.getService(other);
    if (old) {
      accessory.removeService(old);
    }
    this.service = accessory.getService(type) ?? accessory.addService(type, homeKitName(config.name), 'sleepTimer');
    this.service.getCharacteristic(on)
      .onGet(() => this.onValue())
      .onSet(this.command(value => this.ask({ on: !!value })));
    this.service.getCharacteristic(level)
      .onGet(() => this.levelValue())
      .onSet(this.command(value => this.ask({ level: Math.round(Number(value)) })));

    receiver.useSetting(config.zone, sleepTimerQuestion(config.zone));
    receiver.on('line', (line, reported) => {
      const minutes = sleepTimerMinutes(config.zone, line);
      if (minutes !== undefined && (this.state.power || !reported)) {
        this.setMinutes(minutes);
      }
    });
  }

  protected updateState({ power }: Readonly<ZoneState>) {
    if (power !== this.power) {
      clearTimeout(this.startTimer);
      if (power) {
        clearTimeout(this.giveUpTimer);
        this.startTimer = setTimeout(() => void this.start(), START_DELAY);
      } else {
        this.ready = false;
        this.setMinutes(0);
        this.waitForPower();
      }
      this.power = power;
    }
    this.show();
  }

  /** The minutes that were chosen last. The slider keeps them while it is off, and switching on uses them. */
  private get chosen(): number {
    const saved = Number(this.accessory.context.sleepTimer);
    return saved >= 1 && saved <= MAX_MINUTES ? saved : DEFAULT_MINUTES;
  }

  private onValue(): boolean | number {
    const running = (this.wish ?? this.minutes) > 0;
    return this.config.controlType === 'fan' ? Number(running) : running;
  }

  private levelValue(): number {
    return Math.min(MAX_MINUTES, (this.wish ?? this.minutes) || this.chosen);
  }

  private show() {
    this.service.updateCharacteristic(this.on, this.onValue());
    this.service.updateCharacteristic(this.level, this.levelValue());
  }

  /** Wait a moment for the other value, so the receiver gets one command. */
  private ask(value: { on?: boolean; level?: number }): Promise<void> {
    Object.assign(this.asked, value);
    this.sending ??= new Promise(resolve => setTimeout(resolve, COLLECT_TIME)).then(() => {
      const { on, level } = this.asked;
      this.asked = {};
      this.sending = undefined;
      return this.choose(on === false ? 0 : level ?? this.chosen);
    });
    return this.sending;
  }

  private async choose(minutes: number) {
    this.wish = undefined;
    clearTimeout(this.giveUpTimer);
    if (minutes > 0 && minutes !== this.accessory.context.sleepTimer) {
      this.accessory.context.sleepTimer = minutes;
      this.platform.api.updatePlatformAccessories([this.accessory]);
    }
    if (minutes > 0 && !this.ready) {
      this.wish = minutes;
      this.waitForPower();
    } else if (this.state.power) {
      await this.receiver.setSetting(sleepTimerCommand(this.zone, minutes));
    }
    this.show();
  }

  /** The zone is on for a while. Send what HomeKit asked before that. */
  private async start() {
    this.ready = true;
    const { wish } = this;
    this.wish = undefined;
    if (wish !== undefined) {
      try {
        await this.receiver.setSetting(sleepTimerCommand(this.zone, wish));
      } catch (error) {
        this.platform.log.error(`${this.accessory.displayName}: ${errorMessage(error)}`);
      }
    }
    this.show();
  }

  /** A sleep timer is of no use for a zone that stays off. */
  private waitForPower() {
    clearTimeout(this.giveUpTimer);
    if (this.wish !== undefined && !this.state.power) {
      this.giveUpTimer = setTimeout(() => {
        this.wish = undefined;
        this.platform.log.info(`${this.accessory.displayName}: not started, because the receiver is off.`);
        this.show();
      }, WAIT_FOR_POWER);
    }
  }

  private setMinutes(minutes: number) {
    this.minutes = minutes;
    clearTimeout(this.endTimer);
    if (minutes > 0) {
      /* If the zone is still on after this time, the timer was cancelled on the receiver */
      this.endTimer = setTimeout(() => this.setMinutes(0), (minutes + 1) * MINUTE);
    }
    this.show();
  }
}
