import { EventEmitter } from 'node:events';

import type { Port } from '../config.js';
import { errorMessage, type Log } from '../log.js';
import { PLUGIN_NAME, PLUGIN_VERSION } from '../settings.js';
import type { AudioDevice } from './audioDevice.js';
import {
  inputCommand, limitVolume, muteCommand, REMOTE_KEYS, subwooferCommand, volumeCommand, volumeStepCommand, type RemoteKey, type Subwoofer, type Zone,
} from './commands.js';
import type { Control, SubwooferLevels, ZoneState } from './control.js';
import { HttpControl } from './httpControl.js';
import { quickSelectCommand } from './commands.js';
import { TelnetControl } from './telnetControl.js';
import { VolumeSteps } from './volumeSteps.js';

/** The receiver needs a moment to change its input before it accepts a volume */
const DEFAULT_VOLUME_DELAY = 2000;
/**
 * A default volume waits for a zone that seems to be off, this number of times. A receiver that
 * starts slowly, or that was just switched on by hand, is reported as on some seconds later.
 */
const DEFAULT_VOLUME_ATTEMPTS = 5;
/** The receiver needs some time to start before it accepts another input */
const DEFAULT_INPUT_DELAY = 8000;
/** Time between two searches for a way to control the receiver */
const DETECT_INTERVAL = 10000;
/** A receiver is shown as off after this number of failed polls */
const OFFLINE_AFTER = 3;

export interface DeviceInfo {
  manufacturer: string;
  model: string;
  serialNumber: string;
  firmware: string;
}

/** Keys that another player than the receiver itself can handle */
export type MediaKey = Extract<RemoteKey, 'playPause' | 'next' | 'previous'>;

export interface ReceiverEvents {
  /** The receiver reported its state, or a command changed it */
  state: [zone: Zone, state: Readonly<ZoneState>];
  /** The levels of the subwoofers for the selected input. Reported by the receiver, or else as a command set them */
  subwoofers: [levels: SubwooferLevels, reported: boolean];
  /** Details were found on the network, only the ones that are known */
  info: [info: Partial<DeviceInfo>];
  /**
   * A setting without a place in the state of a zone, as a line of Denon's protocol, like 'MSSTEREO'.
   * Reported by the receiver, only with Telnet, or else the command that was just sent.
   */
  line: [line: string, reported: boolean];
}

function unknownState(): ZoneState {
  return { power: false, input: undefined, volume: undefined, mute: false };
}

function isMediaKey(key: RemoteKey): key is MediaKey {
  return key === 'playPause' || key === 'next' || key === 'previous';
}

/**
 * One receiver on the network, shared by all its accessories. It knows the state of every zone,
 * keeps that up to date, and hides whether HTTP or Telnet is used.
 */
export class Receiver extends EventEmitter<ReceiverEvents> implements AudioDevice {
  /** Return true if the key is handled. If not, the receiver gets its normal command. */
  mediaKeyHandler?: (key: MediaKey, zone: Zone) => Promise<boolean>;

  private deviceInfo: DeviceInfo = { manufacturer: 'Denon', model: PLUGIN_NAME, serialNumber: 'MVV123', firmware: PLUGIN_VERSION };
  private readonly states: Record<Zone, ZoneState> = { 1: unknownState(), 2: unknownState(), 3: unknownState() };
  private readonly zones = new Set<Zone>();
  private usesSubwoofers = false;
  private readonly volumeTimers = new Map<Zone, NodeJS.Timeout>();
  /** Questions about settings, and the zone they belong to */
  private readonly questions = new Map<string, Zone>();
  /** Quick Selects that wait until their zone had time to start */
  private readonly quickSelectTimers = new Map<Zone, NodeJS.Timeout>();
  /** When a command switched the zone on */
  private readonly startedAt = new Map<Zone, number>();
  private readonly inputTimers = new Map<Zone, NodeJS.Timeout>();
  private readonly volumeSteps = new VolumeSteps((zone, up) => this.requireControl().send(volumeStepCommand(zone, up)));

  private control?: Control;
  private stopped = false;
  private timer?: NodeJS.Timeout;
  private polling = false;
  private readonly failedPolls = new Map<Zone, number>();
  /** Set by a command: what the receiver reports until the next poll can still be the old state */
  private ignoreReports = false;

  constructor(readonly host: string, private readonly port: Port, private readonly pollInterval: number, private readonly log: Log) {
    super();
    /* Every accessory listens */
    this.setMaxListeners(0);
  }

  get info(): DeviceInfo {
    return this.deviceInfo;
  }

  setInfo(info: Partial<DeviceInfo>) {
    this.deviceInfo = { ...this.deviceInfo, ...info };
    this.emit('info', info);
  }

  state(zone: Zone): Readonly<ZoneState> {
    return this.states[zone];
  }

  /** Ask for a setting at every poll while its zone is on. The answers are in the event 'line'. Only Telnet can do this. */
  useSetting(zone: Zone, question: string) {
    this.questions.set(question, zone);
  }

  /** Change a setting without a place in the state of a zone, with a command of Denon's protocol. */
  async setSetting(command: string): Promise<void> {
    await this.send(command);
    this.emit('line', command, false);
  }

  /** Only zones that are used by an accessory are polled. */
  useZone(zone: Zone) {
    this.zones.add(zone);
  }

  /** The levels of the subwoofers are only read if an accessory uses them. */
  useSubwoofers() {
    this.usesSubwoofers = true;
  }

  start() {
    this.connect().catch((error: unknown) => this.log.error(`Could not start receiver ${this.host}: ${errorMessage(error)}`));
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.volumeSteps.clear();
    [...this.volumeTimers.values(), ...this.inputTimers.values()].forEach(timer => clearTimeout(timer));
    this.quickSelectTimers.forEach(timer => clearTimeout(timer));
    this.control?.stop();
  }

  /** Read the state right away, for example after another source reported a change. */
  async pollNow(): Promise<void> {
    if (!this.control || this.polling || this.ignoreReports) {
      return;
    }
    this.polling = true;
    for (const zone of [...this.zones].sort()) {
      await this.pollZone(this.control, zone);
      if (zone === 1) {
        await this.pollSubwoofers(this.control);
      }
    }
    await this.askSettings(this.control);
    this.polling = false;
  }

  async setPower(zone: Zone, on: boolean): Promise<void> {
    /* On keeps a waiting Quick Select: a scene can switch on the zone that it is already starting */
    if (!on) {
      this.cancelQuickSelect(zone);
    } else if (!this.states[zone].power) {
      this.startedAt.set(zone, Date.now());
    }
    clearTimeout(this.inputTimers.get(zone));
    if (!on) {
      this.volumeSteps.clear(zone);
    }
    await this.execute(control => control.setPower(zone, on));
    if (!on) {
      clearTimeout(this.volumeTimers.get(zone));
    }
    this.update(zone, { power: on });
  }

  /** Select an input, and set its volume a moment later if that is more than 0 and the zone is on. */
  async setInput(zone: Zone, input: string, defaultVolume = 0): Promise<void> {
    /* A chosen input goes before the default one */
    clearTimeout(this.inputTimers.get(zone));
    this.cancelQuickSelect(zone);
    await this.send(inputCommand(zone, input));
    this.update(zone, { input });

    clearTimeout(this.volumeTimers.get(zone));
    if (defaultVolume > 0) {
      this.scheduleVolume(zone, defaultVolume, DEFAULT_VOLUME_ATTEMPTS);
    }
  }

  /** Never sent to a zone in standby: only its input was chosen, and a volume could wake the receiver. */
  private scheduleVolume(zone: Zone, volume: number, attempts: number) {
    this.volumeTimers.set(zone, setTimeout(() => {
      if (this.states[zone].power) {
        this.setVolume(zone, volume)
          .catch((error: unknown) => this.log.error(`Could not set the default volume: ${errorMessage(error)}`));
      } else if (attempts > 1) {
        this.scheduleVolume(zone, volume, attempts - 1);
      }
    }, DEFAULT_VOLUME_DELAY));
  }

  /** Select an input when the receiver had time to start, unless somebody uses the zone before that. */
  scheduleDefaultInput(zone: Zone, input: string, defaultVolume: number) {
    if (this.quickSelectTimers.has(zone)) {
      return;
    }
    clearTimeout(this.inputTimers.get(zone));
    this.inputTimers.set(zone, setTimeout(() => {
      if (this.states[zone].power) {
        this.setInput(zone, input, defaultVolume)
          .catch((error: unknown) => this.log.error(`Could not select the default input: ${errorMessage(error)}`));
      }
    }, DEFAULT_INPUT_DELAY));
  }

  /**
   * Load a Quick Select: an input, and what else is saved with it. What that is, only the receiver knows, so the next
   * poll reads it. A zone that is off is switched on first.
   */
  async quickSelect(zone: Zone, number: number): Promise<void> {
    this.cancelQuickSelect(zone);
    /* A default input, or the volume of an earlier choice, must not replace what is saved */
    clearTimeout(this.inputTimers.get(zone));
    clearTimeout(this.volumeTimers.get(zone));

    const isOn = this.states[zone].power;
    const wait = isOn ? (this.startedAt.get(zone) ?? 0) + DEFAULT_INPUT_DELAY - Date.now() : DEFAULT_INPUT_DELAY;
    if (wait <= 0) {
      await this.sendQuickSelect(zone, number);
      return;
    }
    /* Before switching on, so a TV that goes on in the same scene does not select its default input */
    const timer = setTimeout(() => {
      this.quickSelectTimers.delete(zone);
      if (this.states[zone].power) {
        this.sendQuickSelect(zone, number)
          .catch((error: unknown) => this.log.error(`Could not load Quick Select ${number}: ${errorMessage(error)}`));
      }
    }, wait);
    this.quickSelectTimers.set(zone, timer);
    if (!isOn) {
      try {
        await this.setPower(zone, true);
      } catch (error) {
        if (this.quickSelectTimers.get(zone) === timer) {
          this.cancelQuickSelect(zone);
        }
        throw error;
      }
    }
  }

  private sendQuickSelect(zone: Zone, number: number): Promise<void> {
    return this.requireControl().send(quickSelectCommand(zone, number, /marantz/i.test(this.deviceInfo.manufacturer)));
  }

  private cancelQuickSelect(zone: Zone) {
    clearTimeout(this.quickSelectTimers.get(zone));
    this.quickSelectTimers.delete(zone);
  }

  async setVolume(zone: Zone, volume: number): Promise<void> {
    /* Older steps must not change the volume that is chosen now */
    this.volumeSteps.clear(zone);
    const level = limitVolume(volume);
    await this.send(volumeCommand(zone, level));
    this.update(zone, { volume: level });
  }

  /** Above 0 is up, below 0 is down. The new volume is not known here, the next poll reads it. */
  async stepVolume(zone: Zone, steps: number): Promise<void> {
    if (this.states[zone].power) {
      await this.volumeSteps.add(zone, steps);
    }
  }

  async setMute(zone: Zone, mute: boolean): Promise<void> {
    await this.send(muteCommand(zone, mute));
    this.update(zone, { mute });
  }

  /** The levels belong to the selected input of the main zone. */
  async setSubwoofers(levels: SubwooferLevels): Promise<void> {
    for (const [subwoofer, level] of Object.entries(levels) as [Subwoofer, number][]) {
      await this.send(subwooferCommand(subwoofer, level));
    }
    this.emit('subwoofers', levels, false);
  }

  /** The menu and the player belong to the whole receiver, but only react if the zone is on. */
  async sendKey(zone: Zone, key: RemoteKey): Promise<void> {
    if (!this.states[zone].power) {
      return;
    }
    if (isMediaKey(key) && await this.handleMediaKey(key, zone)) {
      return;
    }
    await this.requireControl().send(REMOTE_KEYS[key]);
  }

  /** Never fails. A zone that the receiver does not have must not disturb the other ones. */
  private async pollZone(control: Control, zone: Zone): Promise<void> {
    const failures = this.failedPolls.get(zone) ?? 0;
    try {
      await control.poll(zone);
      this.failedPolls.set(zone, 0);
      if (failures > 1) {
        this.log.info(`Zone ${zone} of receiver ${this.host} can be reached again`);
      }
    } catch (error) {
      /* A single failure happens now and then. Report a real problem once, not at every poll. */
      this.failedPolls.set(zone, failures + 1);
      const message = `Can't read the state of receiver ${this.host} zone ${zone}: ${errorMessage(error)}`;
      if (failures + 1 === 2) {
        this.log.error(`${message}. It will keep trying.`);
      } else {
        this.log.debug(message);
      }
      if (failures + 1 === OFFLINE_AFTER) {
        /* Many receivers switch off their network in standby, so this is not shown as an error */
        this.update(zone, { power: false });
      }
    }
  }

  /** Never fails. The levels are an extra, so they do not count for whether the receiver can be reached. */
  private async pollSubwoofers(control: Control): Promise<void> {
    if (!this.usesSubwoofers || !this.states[1].power) {
      return;
    }
    try {
      await control.pollSubwoofers();
    } catch (error) {
      this.log.debug(`Can't read the subwoofer level of receiver ${this.host}: ${errorMessage(error)}`);
    }
  }

  private async handleMediaKey(key: MediaKey, zone: Zone): Promise<boolean> {
    try {
      return await this.mediaKeyHandler?.(key, zone) ?? false;
    } catch (error) {
      this.log.debug(`Key ${key} is sent to the receiver instead: ${errorMessage(error)}`);
      return false;
    }
  }

  /** Never fails. These are an extra, so they do not count for whether the receiver can be reached. */
  private async askSettings(control: Control): Promise<void> {
    for (const [question, zone] of this.questions) {
      if (this.states[zone].power) {
        await control.ask(question)
          .catch((error: unknown) => this.log.debug(`Can't ask ${question} to receiver ${this.host}: ${errorMessage(error)}`));
      }
    }
  }

  private send(command: string): Promise<void> {
    return this.execute(control => control.send(command));
  }

  /** Run a command that changes the state. */
  private async execute(command: (control: Control) => Promise<void>): Promise<void> {
    const control = this.requireControl();
    this.ignoreReports = true;
    await command(control);
    /* Again, as a poll can have ended in the meantime */
    this.ignoreReports = true;
  }

  private requireControl(): Control {
    if (!this.control) {
      throw new Error(`No connection with receiver ${this.host} yet`);
    }
    return this.control;
  }

  private handleLine(line: string) {
    if (!this.ignoreReports && !this.stopped) {
      this.emit('line', line, true);
    }
  }

  private handleReport(zone: Zone, state: Partial<ZoneState>) {
    if (!this.ignoreReports && !this.stopped) {
      this.update(zone, state);
    }
  }

  private handleSubwoofers(levels: SubwooferLevels) {
    if (this.usesSubwoofers && this.states[1].power && !this.ignoreReports && !this.stopped) {
      this.log.trace(`Receiver ${this.host} subwoofers: ${JSON.stringify(levels)}`);
      this.emit('subwoofers', levels, true);
    }
  }

  /**
   * Always tell the accessories, also without a change: HomeKit can still show a value that the
   * receiver did not accept, like a volume above the limit.
   */
  private update(zone: Zone, state: Partial<ZoneState>) {
    Object.assign(this.states[zone], state);
    if (!this.states[zone].power) {
      this.volumeSteps.clear(zone);
    }
    this.log.trace(`Receiver ${this.host} zone ${zone}: ${JSON.stringify(this.states[zone])}`);
    this.emit('state', zone, this.states[zone]);
  }

  /** Find out how to control the receiver. Keeps trying, as it can be switched off or unplugged. */
  private async connect(): Promise<void> {
    let attempts = 0;
    while (!this.stopped) {
      const control = await this.findControl();
      if (this.stopped) {
        control?.stop();
        return;
      }
      if (control) {
        this.control = control;
        control.onLine = line => this.handleLine(line);
        this.log.info(`Using ${control.name} to control receiver ${this.host}`);
        this.schedulePoll(0);
        return;
      }
      if (++attempts === 1) {
        this.log.error(`Can't connect to receiver ${this.host} through HTTP or Telnet. It will keep trying.`);
      }
      await new Promise(resolve => {
        this.timer = setTimeout(resolve, DETECT_INTERVAL);
      });
    }
  }

  private async findControl(): Promise<Control | undefined> {
    const report = this.handleReport.bind(this);
    const levels = this.handleSubwoofers.bind(this);
    const telnet = () => new TelnetControl(this.host, this.pollInterval, report, levels, () => void this.pollNow(), this.log);

    if (this.port === 'telnet') {
      const control = telnet();
      control.start();
      return control;
    }
    if (this.port !== 'auto') {
      if (this.port !== 80 && this.port !== 8080) {
        this.log.warn(`Port ${this.port} of receiver ${this.host} is unusual. Most receivers use 80 or 8080.`);
      }
      return new HttpControl(this.host, this.port, report, levels);
    }

    const candidates = [80, 8080].map(port => new HttpControl(this.host, port, report, levels));
    const supported = await Promise.all(candidates.map(control => control.isSupported()));
    const http = candidates.find((_, index) => supported[index]);
    if (http || this.stopped) {
      return http;
    }

    this.log.debug(`Receiver ${this.host} can not be controlled through HTTP. Trying Telnet.`);
    const control = telnet();
    if (await control.isSupported()) {
      return control;
    }
    control.stop();
    return undefined;
  }

  private schedulePoll(delay: number) {
    this.timer = setTimeout(async () => {
      if (this.ignoreReports) {
        /* Skip one poll, to give the receiver time to execute the command */
        this.ignoreReports = false;
      } else {
        await this.pollNow();
      }
      if (!this.stopped) {
        this.schedulePoll(this.pollInterval);
      }
    }, delay);
  }
}
