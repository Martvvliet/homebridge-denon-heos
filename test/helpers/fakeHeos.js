/*
 * The HEOS side of a simulated receiver, or a HEOS speaker without a receiver, TCP port 1255. It follows Denon's HEOS CLI Protocol
 * Specification 1.14 and knows nothing about the plugin. Paragraph numbers refer to that document.
 *
 * Commands that are not in the document are collected in 'undocumented' and get error 1.
 */
import net from 'node:net';
import { newAddress, serve } from './network.js';

const decode = value => value.replace(/%(25|26|3D)/g, (code, hex) => String.fromCharCode(parseInt(hex, 16)));

export default class FakeHeos {
  constructor({ address = newAddress(), players } = {}) {
    this.address = address;
    /* 4.2.1. The 'ip' field is not in the document, real devices do send it. */
    this.players = players ?? [{ name: 'Living room', pid: 1, model: 'Denon AVR-X1400H', version: '1.505.140',
      ip: address, network: 'wired', lineout: 1, serial: 'ABC123' }];
    this.state = {};
    for (const { pid } of this.players) {
      this.state[pid] = { play: 'stop', volume: 30, mute: 'off' };
    }
    this.favorites = 3;
    /* 4.4.4: the stations of the HEOS Favorites, music source 1028. Undefined without a HEOS account. */
    this.stations = undefined;
    /* 2.1.3: stations such as TuneIn support Play and Stop, but not Pause */
    this.canPause = true;
    /* 2.1.1: after waking up, the first get_players can miss players */
    this.emptyPlayerLists = 0;
    /* 3.2: first answer with 'command under process' */
    this.slowPreset = false;
    /* Milliseconds before the answer to play_preset */
    this.presetDelay = 0;
    /* Assumed: a device without its own volume refuses these commands */
    this.hasVolume = true;
    this.silent = false;

    this.commands = [];
    this.undocumented = [];
    this.connections = 0;
    this.sockets = new Map();     /* socket -> receives change events */
  }

  async listen() {
    this.server = net.createServer(socket => {
      let buffer = '';
      this.connections++;
      this.sockets.set(socket, false);
      socket.setEncoding('utf8');
      socket.on('error', () => {});
      socket.on('close', () => this.sockets.delete(socket));
      socket.on('data', data => {
        const lines = (buffer + data).split('\r\n');
        buffer = lines.pop();
        lines.forEach(line => this.receive(socket, line));
      });
    });
    await serve(this.server, this.address, 1255);
    return this;
  }

  write(socket, heos, payload) {
    socket.write(JSON.stringify(payload === undefined ? { heos } : { heos, payload }) + '\r\n');
  }

  /* Chapter 5. Only connections that asked for events get them (4.1.1). */
  event(name, message) {
    for (const [socket, enabled] of this.sockets) {
      if (enabled) {
        this.write(socket, message === undefined ? { command: 'event/' + name } : { command: 'event/' + name, message });
      }
    }
  }

  setPlay(pid, play) {
    this.state[pid].play = play;
    this.event('player_state_changed', `pid=${pid}&state=${play}`);
  }

  /* 5.9. Assumed: only sent if something changed. */
  setSound(pid, change) {
    const { volume, mute } = this.state[pid];
    Object.assign(this.state[pid], change);
    const now = this.state[pid];
    if (now.volume !== volume || now.mute !== mute) {
      this.event('player_volume_changed', `pid=${pid}&level=${now.volume}&mute=${now.mute}`);
    }
  }

  dropConnections() {
    for (const socket of this.sockets.keys()) {
      socket.destroy();
    }
  }

  receive(socket, line) {
    this.commands.push(line);
    if (this.silent) {
      return;
    }
    const match = /^heos:\/\/([a-z_]+\/[a-z_]+)(?:\?(.*))?$/.exec(line);
    const command = match ? match[1] : line;
    const query = (match && match[2]) || '';
    const args = Object.fromEntries(query.split('&').filter(Boolean).map(pair => pair.split('=').map(decode)));
    const success = (message = query, payload) => this.write(socket, { command, result: 'success', message }, payload);
    /* 6.1 and 6.2 */
    const fail = (eid, text) => this.write(socket, { command, result: 'fail', message: `eid=${eid}&text=${text}&${query}` });

    if (command === 'system/register_for_change_events' && /^(on|off)$/.test(args.enable)) {
      this.sockets.set(socket, args.enable === 'on');
      return success();
    }
    if (command === 'system/heart_beat') {
      return success('');
    }
    if (command === 'player/get_players') {
      if (this.emptyPlayerLists > 0) {
        this.emptyPlayerLists--;
        return success('', []);
      }
      return success('', this.players);
    }

    const player = this.state[args.pid];
    if (command === 'browse/browse' && args.sid === '1028') {
      if (!this.stations) {
        return fail(8, 'User not logged in.');
      }
      this.write(socket, { command, result: 'success', message: 'command under process' });
      return this.write(socket, { command, result: 'success', message: `sid=1028&returned=${this.stations.length}&count=${this.stations.length}` },
        this.stations.map((name, index) => ({ container: 'no', mid: `s${index}`, type: 'station', playable: 'yes', name, image_url: '' })));
    }
    if (/^(player|browse)\//.test(command) && !player) {
      return args.pid === undefined ? fail(3, 'Command arguments not correct.') : fail(2, 'ID not valid');
    }
    if (!this.hasVolume && /volume|mute/.test(command)) {
      return fail(15, 'Option not supported');
    }
    switch (command) {
    case 'player/get_play_state':
      return success(`pid=${args.pid}&state=${player.play}`);
    case 'player/set_play_state':
      if (!/^(play|pause|stop)$/.test(args.state)) {
        return fail(9, 'Out of range');
      }
      if (args.state === 'pause' && !this.canPause) {
        return fail(15, 'Option not supported');
      }
      success();
      return this.setPlay(args.pid, args.state);
    /* 4.2.6 to 4.2.11 */
    case 'player/get_volume':
      return success(`pid=${args.pid}&level=${player.volume}`);
    case 'player/set_volume':
      if (!/^\d+$/.test(args.level) || Number(args.level) > 100) {
        return fail(9, 'Out of range');
      }
      success();
      return this.setSound(args.pid, { volume: Number(args.level) });
    case 'player/volume_up':
    case 'player/volume_down': {
      const step = Number(args.step ?? 5);
      if (!(step >= 1 && step <= 10)) {
        return fail(9, 'Out of range');
      }
      success();
      return this.setSound(args.pid, { volume: Math.min(100, Math.max(0, player.volume + (command.endsWith('up') ? step : -step))) });
    }
    case 'player/get_mute':
      return success(`pid=${args.pid}&state=${player.mute}`);
    case 'player/set_mute':
      if (!/^(on|off)$/.test(args.state)) {
        return fail(9, 'Out of range');
      }
      success();
      return this.setSound(args.pid, { mute: args.state });
    case 'player/play_next':
    case 'player/play_previous':
      return success();
    case 'browse/play_preset':
      if (!(Number(args.preset) >= 1 && Number(args.preset) <= this.favorites)) {
        return fail(9, 'Out of range');
      }
      if (this.slowPreset) {
        this.write(socket, { command, result: 'success', message: 'command under process' });
      }
      setTimeout(() => {
        success();
        this.setPlay(args.pid, 'play');
        /* 4.4.8 */
        this.event('player_now_playing_changed', `pid=${args.pid}`);
      }, this.presetDelay);
      return;
    }
    this.undocumented.push(line);
    return fail(1, 'Command not recognized.');
  }
}
