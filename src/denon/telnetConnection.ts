import { EventEmitter } from 'node:events';
import { createConnection, type Socket } from 'node:net';

const CONNECT_TIMEOUT = 5000;
const RECONNECT_DELAY = 2000;
/** Time between two commands. Denon's protocol asks for a second of rest after switching on. */
const COMMAND_INTERVAL = 50;
const POWER_ON_INTERVAL = 1000;

interface TelnetEvents {
  connect: [];
  /** An existing connection is lost, with the commands that were not sent anymore */
  disconnect: [lost: string[]];
  /** A connection attempt failed */
  unreachable: [error: Error | undefined];
  /** One complete response of the receiver */
  line: [line: string];
}

/** Telnet connection with a receiver. Reconnects by itself until it is stopped. */
export class TelnetConnection extends EventEmitter<TelnetEvents> {
  private socket?: Socket;
  private connected = false;
  private stopped = false;
  /** Time of the first question (like 'PW?') that is not answered yet */
  private askedSince?: number;
  private queue: string[] = [];
  private sendTimer?: NodeJS.Timeout;
  private reconnectTimer?: NodeJS.Timeout;

  constructor(private readonly host: string, private readonly port: number) {
    super();
  }

  connect() {
    const socket = createConnection({ host: this.host, port: this.port });
    this.socket = socket;
    let lastError: Error | undefined;
    let buffer = '';

    const timer = setTimeout(() => socket.destroy(new Error('Connection timed out')), CONNECT_TIMEOUT);
    socket.setEncoding('utf8');

    socket.on('connect', () => {
      clearTimeout(timer);
      this.connected = true;
      this.askedSince = undefined;
      this.emit('connect');
    });

    /* Responses end with a carriage return. One data event can hold several of them, or only a part of one. */
    socket.on('data', data => {
      this.askedSince = undefined;
      const lines = (buffer + data).split(/[\r\n]+/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line) {
          this.emit('line', line);
        }
      }
    });

    socket.on('error', error => {
      lastError = error;
    });

    /* Is always called after an error too, so this is the only place to reconnect */
    socket.on('close', () => {
      clearTimeout(timer);
      clearTimeout(this.sendTimer);
      this.sendTimer = undefined;
      const lost = this.queue.filter(command => !command.endsWith('?'));
      this.queue = [];
      const wasConnected = this.connected;
      this.connected = false;
      if (this.stopped) {
        return;
      }

      this.reconnectTimer = setTimeout(() => this.connect(), RECONNECT_DELAY);
      if (wasConnected) {
        this.emit('disconnect', lost);
      } else {
        this.emit('unreachable', lastError);
      }
    });
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    this.socket?.destroy();
  }

  /**
   * Queue a command. Returns false if there is no connection. The command is dropped then, as it
   * should not be executed at a later moment.
   */
  send(command: string): boolean {
    if (!this.connected) {
      return false;
    }
    this.queue.push(command);
    if (!this.sendTimer) {
      this.sendNext();
    }
    return true;
  }

  private sendNext() {
    this.sendTimer = undefined;
    const command = this.queue.shift();
    if (command === undefined) {
      return;
    }
    this.socket?.write(`${command}\r`);
    if (command.endsWith('?')) {
      this.askedSince ??= Date.now();
    }
    this.sendTimer = setTimeout(() => this.sendNext(), command === 'PWON' || command === 'ZMON' ? POWER_ON_INTERVAL : COMMAND_INTERVAL);
  }

  /**
   * Drop the connection if a question is not answered within the given time. Without this, a
   * receiver that lost its power or network is not noticed, as it never closes the connection.
   * Only questions count, as the receiver does not respond to every command.
   */
  checkAlive(maxSilence: number) {
    if (this.connected && this.askedSince && Date.now() - this.askedSince > maxSilence) {
      this.socket?.destroy();
    }
  }
}
