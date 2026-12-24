/*
 * Connection with the HEOS part of a receiver or with a HEOS speaker, over the HEOS CLI on TCP port 1255.
 * Source: HEOS CLI Protocol Specification 1.14, the paragraph numbers below refer to it.
 * https://assets.denon.com/documentmaster/us/heos_cli_protocolspecification-version_04062020.pdf
 */
import { EventEmitter } from 'node:events';
import net from 'node:net';

const heosPort = 1255;
const connectTimeout = 5_000;
const commandTimeout = 10_000;
/* HomeKit stops waiting after 9 seconds, and pause() can need two commands */
const userCommandTimeout = 4_000;
const heartbeatInterval = 30_000;
const findPlayerInterval = 5_000;
const firstReconnectDelay = 2_000;
const lastReconnectDelay = 60_000;
/* Failed attempts before it is reported, a receiver that restarts is not worth a message */
const attemptsBeforeWarning = 5;

export type PlayState = 'play' | 'pause' | 'stop';

export interface HeosLog {
  info(message: string): void;
  warn(message: string): void;
  debug(message: string): void;
}

export interface HeosClientOptions {
  /** Address of the receiver */
  host: string;
  /** A HEOS speaker without a receiver. Its volume is read here too, as nothing else can tell it. */
  speaker?: boolean;
  /** Used to recognise the receiver between other HEOS devices, if they do not report their address */
  device?: () => { serial?: string; model?: string };
  log: HeosLog;
}

interface HeosEvents {
  /** The player of this receiver is found, commands are possible */
  ready: [];
  /** The connection or the player is lost, it looks for it by itself */
  lost: [];
  playState: [state: PlayState];
  /** Volume or mute is known, see `volume` and `mute`. The scale is not the one of a receiver. */
  volume: [];
  /** Volume, mute, play state or music changed: a good moment to read the receiver */
  changed: [];
}

interface Player {
  name?: string;
  pid: number | string;
  model?: string;
  serial?: string;
  /** Sent by receivers, but not in the specification */
  ip?: string;
}

interface Response {
  command: string;
  success: boolean;
  attributes: Map<string, string>;
  payload: unknown;
}

interface PendingCommand {
  name: string;
  line: string;
  timeout: number;
  /** The receiver said that the answer takes longer */
  extended?: boolean;
  resolve(response: Response): void;
  reject(error: Error): void;
}

/** The receiver answered that it can not do what was asked */
export class HeosError extends Error {
  constructor(command: string, readonly code: number, text: string) {
    super(`HEOS command ${command} failed: ${text} (error ${code})`);
    this.name = 'HeosError';
  }
}

/* 3.1 and 3.2: only these three characters are encoded, so decodeURIComponent would be wrong */
const encoded: Record<string, string> = { '%': '%25', '&': '%26', '=': '%3D' };
const decoded: Record<string, string> = { '%25': '%', '%26': '&', '%3D': '=' };
const encode = (value: string) => value.replace(/[%&=]/g, character => encoded[character]);
export const decode = (value: string) => value.replace(/%25|%26|%3D/gi, code => decoded[code.toUpperCase()]);

function parseAttributes(message: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const pair of message.split('&')) {
    const separator = pair.indexOf('=');
    if (separator === -1) {
      attributes.set(decode(pair), '');
    } else {
      attributes.set(decode(pair.slice(0, separator)), decode(pair.slice(separator + 1)));
    }
  }
  return attributes;
}

function isPlayState(state: string | undefined): state is PlayState {
  return state === 'play' || state === 'pause' || state === 'stop';
}

export class HeosClient extends EventEmitter<HeosEvents> {
  private readonly log: HeosLog;
  private socket?: net.Socket;
  private started = false;
  private connected = false;
  private playerId?: string;
  private state: PlayState = 'stop';
  private level?: number;
  private muted = false;

  private queue: PendingCommand[] = [];
  private active?: PendingCommand;
  private activeTimer?: NodeJS.Timeout;

  private failedAttempts = 0;
  private reportedMissingPlayer = false;
  private reconnectTimer?: NodeJS.Timeout;
  private heartbeatTimer?: NodeJS.Timeout;
  private findPlayerTimer?: NodeJS.Timeout;

  constructor(private readonly options: HeosClientOptions) {
    super();
    this.log = options.log;
  }

  /** True if commands can be sent */
  get ready(): boolean {
    return this.playerId !== undefined;
  }

  private get kind(): string {
    return this.options.speaker ? 'speaker' : 'receiver';
  }

  get playState(): PlayState {
    return this.state;
  }

  /** 0 to 100, undefined until HEOS reports it. For a receiver, that is only after a change. */
  get volume(): number | undefined {
    return this.level;
  }

  get mute(): boolean {
    return this.muted;
  }

  start(): void {
    if (!this.started) {
      this.started = true;
      this.connect();
    }
  }

  stop(): void {
    this.started = false;
    clearTimeout(this.reconnectTimer);
    this.socket?.destroy();
  }

  play(): Promise<void> {
    return this.setPlayState('play');
  }

  /** Radio stations can only be stopped, not paused (2.1.3) */
  async pause(): Promise<void> {
    try {
      await this.setPlayState('pause');
    } catch (error) {
      if (!(error instanceof HeosError)) {
        throw error;
      }
      await this.setPlayState('stop');
    }
  }

  togglePlay(): Promise<void> {
    return this.state === 'play' ? this.pause() : this.play();
  }

  async next(): Promise<void> {
    await this.sendToPlayer('player/play_next');
  }

  async previous(): Promise<void> {
    await this.sendToPlayer('player/play_previous');
  }

  /** Plays a station from the HEOS Favorites, 1 is the first in the HEOS app (4.4.8) */
  async playFavorite(position: number): Promise<void> {
    await this.sendToPlayer('browse/play_preset', { preset: String(position) });
  }

  /** From 0 to 100 (4.2.7) */
  async setVolume(volume: number): Promise<void> {
    const level = String(Math.min(100, Math.max(0, Math.round(volume))));
    await this.sendToPlayer('player/set_volume', { level });
    this.updateVolume(level);
  }

  async setMute(mute: boolean): Promise<void> {
    const state = mute ? 'on' : 'off';
    await this.sendToPlayer('player/set_mute', { state });
    this.updateVolume(undefined, state);
  }

  private async setPlayState(state: PlayState): Promise<void> {
    await this.sendToPlayer('player/set_play_state', { state });
    this.updatePlayState(state);
  }

  private updatePlayState(state: PlayState): void {
    if (state !== this.state) {
      this.state = state;
      this.emit('playState', state);
    }
  }

  /** Without a usable value, the known one stays. */
  private updateVolume(level?: string, mute?: string): void {
    if (level && Number(level) >= 0 && Number(level) <= 100) {
      this.level = Math.round(Number(level));
    }
    if (mute === 'on' || mute === 'off') {
      this.muted = mute === 'on';
    }
    this.emit('volume');
  }

  /* ---- Connection ---- */

  private connect(): void {
    const socket = net.createConnection({ host: this.options.host, port: heosPort });
    this.socket = socket;
    let buffer = '';
    let lastError: Error | undefined;

    const timer = setTimeout(() => socket.destroy(new Error('Connection timed out')), connectTimeout);
    socket.setEncoding('utf8');

    socket.on('connect', () => {
      clearTimeout(timer);
      this.connected = true;
      this.failedAttempts = 0;
      this.heartbeatTimer = setInterval(() => this.heartbeat(socket), heartbeatInterval);
      void this.initialise(socket);
    });

    socket.on('data', (data: string) => {
      const lines = (buffer + data).split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line.trim()) {
          this.receive(line);
        }
      }
    });

    socket.on('error', error => {
      lastError = error;
    });

    /* Always follows an error too, so this is the only place to reconnect */
    socket.on('close', () => {
      clearTimeout(timer);
      this.disconnected(lastError);
    });
  }

  private disconnected(error?: Error): void {
    const wasConnected = this.connected;
    this.connected = false;
    this.playerId = undefined;
    clearInterval(this.heartbeatTimer);
    clearTimeout(this.findPlayerTimer);
    clearTimeout(this.activeTimer);

    const pending = this.active ? [this.active, ...this.queue] : this.queue;
    this.active = undefined;
    this.queue = [];
    for (const command of pending) {
      command.reject(new Error('The HEOS connection was lost'));
    }

    if (wasConnected) {
      this.log.debug(`Lost the HEOS connection with ${this.options.host}`);
      /* Most of the time the receiver is switched off then. The real state is read after reconnecting. */
      this.updatePlayState('stop');
      this.emit('lost');
    } else {
      this.failedAttempts++;
      this.log.debug(`No HEOS connection with ${this.options.host}: ${error?.message ?? 'closed'}`);
      if (this.failedAttempts === attemptsBeforeWarning) {
        this.log.warn(`Can't connect to HEOS on ${this.options.host}. ${this.options.speaker
          ? 'Check the address, and if the speaker is connected to the network.' : 'Check if this receiver has HEOS.'} It will keep trying.`);
      }
    }

    if (this.started) {
      const delay = Math.min(firstReconnectDelay * 2 ** Math.max(0, this.failedAttempts - 1), lastReconnectDelay);
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
    }
  }

  /** A receiver that lost its power never closes the connection, so ask for a sign of life (4.1.5) */
  private heartbeat(socket: net.Socket): void {
    this.send('system/heart_beat').catch(() => socket.destroy());
  }

  /** The order that 2.1.1 asks for: events off, read the state, events on */
  private async initialise(socket: net.Socket): Promise<void> {
    try {
      await this.send('system/register_for_change_events', { enable: 'off' });
      await this.findPlayer();
      await this.send('system/register_for_change_events', { enable: 'on' });
    } catch (error) {
      this.log.debug(`Could not start HEOS on ${this.options.host}: ${String(error)}`);
      socket.destroy();
    }
  }

  /**
   * HEOS starts when the first controller connects and then needs time to find the players (2.1.1).
   * So it is normal that the receiver is not in the list at first.
   */
  private async findPlayer(): Promise<void> {
    clearTimeout(this.findPlayerTimer);
    const { payload } = await this.send('player/get_players');
    const players = Array.isArray(payload) ? payload as Player[] : [];
    const player = this.selectPlayer(players);

    if (!player) {
      const wasReady = this.ready;
      this.playerId = undefined;
      if (wasReady) {
        this.emit('lost');
      }
      if (players.length && !this.reportedMissingPlayer) {
        this.reportedMissingPlayer = true;
        this.log.warn(`HEOS on ${this.options.host} does not tell which player is this ${this.kind}. It found: `
          + players.map(({ name = 'unknown', model }) => `${decode(name)} (${model})`).join(', '));
      }
      this.findPlayerLater();
      return;
    }

    const playerId = String(player.pid);
    const { attributes } = await this.send('player/get_play_state', { pid: playerId });
    const wasReady = this.ready;
    this.playerId = playerId;
    const state = attributes.get('state');
    if (isPlayState(state)) {
      this.updatePlayState(state);
    }
    if (this.options.speaker) {
      await this.readVolume(playerId);
    }
    if (!wasReady) {
      this.log.info(`Using HEOS with ${this.kind}: ${this.options.host} (${decode(player.name ?? 'unknown')})`);
      this.emit('ready');
    }
  }

  /** Each value is used at once, so it never replaces a newer one from an event */
  private async readVolume(pid: string): Promise<void> {
    try {
      this.updateVolume((await this.send('player/get_volume', { pid })).attributes.get('level'));
      this.updateVolume(undefined, (await this.send('player/get_mute', { pid })).attributes.get('state'));
    } catch (error) {
      if (!(error instanceof HeosError)) {
        throw error;
      }
      /* Music and favorites can still work */
      this.log.debug(`HEOS on ${this.options.host} does not tell its volume: ${error.message}`);
    }
  }

  private findPlayerLater(): void {
    clearTimeout(this.findPlayerTimer);
    this.findPlayerTimer = setTimeout(() => this.refreshPlayer(), findPlayerInterval);
  }

  private refreshPlayer(): void {
    this.findPlayer().catch(error => {
      this.log.debug(`Could not read the HEOS players: ${String(error)}`);
      if (this.connected) {
        this.findPlayerLater();
      }
    });
  }

  /** The list holds every HEOS device in the network. Rather none than the speaker in another room. */
  private selectPlayer(players: Player[]): Player | undefined {
    const { host } = this.options;
    const { serial, model } = this.options.device?.() ?? {};
    if (players.some(player => player.ip)) {
      const address = this.socket?.remoteAddress?.replace(/^::ffff:/, '');
      const atAddress = players.filter(player => player.ip === host || player.ip === address);
      /* Some HEOS amplifiers have several rooms at one address */
      return this.options.speaker && atAddress.length > 1 ? undefined : atAddress[0];
    }

    const bySerial = players.find(player => player.serial && player.serial === serial);
    if (bySerial) {
      return bySerial;
    }
    const byModel = players.filter(player => player.model && model && player.model.replace(/^\*/, '') === model.replace(/^\*/, ''));
    if (byModel.length === 1) {
      return byModel[0];
    }
    return players.length === 1 ? players[0] : undefined;
  }

  /* ---- Commands ---- */

  private sendToPlayer(name: string, attributes: Record<string, string> = {}): Promise<Response> {
    if (this.playerId === undefined) {
      return Promise.reject(new Error(`HEOS on ${this.options.host} is not ready`));
    }
    return this.send(name, { pid: this.playerId, ...attributes }, userCommandTimeout);
  }

  /** One command at a time: a response has no number, only the name of its command */
  private send(name: string, attributes: Record<string, string> = {}, timeout = commandTimeout): Promise<Response> {
    if (!this.connected) {
      return Promise.reject(new Error(`No HEOS connection with ${this.options.host}`));
    }
    const query = Object.entries(attributes).map(([key, value]) => `${key}=${encode(value)}`).join('&');
    const line = `heos://${name}${query ? '?' + query : ''}`;
    return new Promise((resolve, reject) => {
      this.queue.push({ name, line, timeout, resolve, reject });
      this.sendNext();
    });
  }

  private sendNext(): void {
    if (this.active) {
      return;
    }
    this.active = this.queue.shift();
    if (this.active) {
      this.socket?.write(this.active.line + '\r\n');
      this.startCommandTimer(this.active.timeout);
    }
  }

  private startCommandTimer(timeout: number): void {
    clearTimeout(this.activeTimer);
    this.activeTimer = setTimeout(() => {
      const command = this.finishCommand();
      command?.reject(new Error(`No answer to HEOS command ${command.name}`));
    }, timeout);
  }

  private finishCommand(): PendingCommand | undefined {
    const command = this.active;
    clearTimeout(this.activeTimer);
    this.active = undefined;
    this.sendNext();
    return command;
  }

  private receive(line: string): void {
    let response: Response;
    let message: string;
    try {
      const { heos, payload } = JSON.parse(line);
      message = String(heos.message ?? '');
      response = {
        /* The specification shows spaces in some names, like 'player/ get_volume ' */
        command: String(heos.command).replace(/\s/g, ''),
        success: heos.result !== 'fail',
        attributes: parseAttributes(message),
        payload,
      };
    } catch {
      this.log.debug(`HEOS sent something unreadable: ${line.slice(0, 200)}`);
      return;
    }

    if (response.command.startsWith('event/')) {
      this.handleEvent(response);
      return;
    }
    if (response.command !== this.active?.name) {
      return;
    }
    /* 3.2: the real response follows later. Wait longer only once, for HomeKit. */
    if (message.startsWith('command under process')) {
      if (!this.active.extended) {
        this.active.extended = true;
        this.startCommandTimer(this.active.timeout);
      }
      return;
    }

    const command = this.finishCommand();
    if (response.success) {
      command?.resolve(response);
    } else {
      const code = Number(response.attributes.get('eid'));
      command?.reject(new HeosError(response.command, code, response.attributes.get('text') ?? 'unknown reason'));
    }
  }

  /** Events of all HEOS devices arrive here (chapter 5) */
  private handleEvent({ command, attributes }: Response): void {
    if (command === 'event/players_changed') {
      this.refreshPlayer();
      return;
    }
    if (this.playerId === undefined || attributes.get('pid') !== this.playerId) {
      return;
    }
    switch (command) {
    case 'event/player_state_changed': {
      const state = attributes.get('state');
      if (isPlayState(state)) {
        this.updatePlayState(state);
      }
      this.emit('changed');
      break;
    }
    case 'event/player_volume_changed':
      this.updateVolume(attributes.get('level'), attributes.get('mute'));
      this.emit('changed');
      break;
    case 'event/player_now_playing_changed':
      this.emit('changed');
      break;
    }
  }
}
