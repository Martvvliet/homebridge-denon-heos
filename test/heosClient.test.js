/*
 * HEOS CLI (TCP port 1255). What is expected comes from Denon's HEOS CLI Protocol Specification 1.14:
 * https://assets.denon.com/documentmaster/us/heos_cli_protocolspecification-version_04062020.pdf
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import FakeHeos from './helpers/fakeHeos.js';
import { HeosClient } from '../dist/heos/heosClient.js';

async function start(options = {}, clientOptions = {}) {
  const heos = Object.assign(await new FakeHeos(options).listen(), options.behaviour);
  const log = [];
  const write = level => message => log.push(level + ' ' + message);
  const client = new HeosClient({ host: heos.address, log: { info: write('info'), warn: write('warn'), debug: write('debug') }, ...clientOptions });
  client.start();
  return { heos, client, log };
}

async function ready(...args) {
  const all = await start(...args);
  await once(all.client, 'ready');
  /* Events are switched on after the player is found */
  for (let i = 0; i < 100 && ![...all.heos.sockets.values()].includes(true); i++) {
    await sleep(10);
  }
  return all;
}

const speaker = (name, pid, more) => ({ name, pid, model: 'HEOS 1', version: '1.505.140', network: 'wifi', lineout: 0, ...more });

describe('HEOS CLI', { concurrency: true }, () => {
  describe('starting', { concurrency: true }, () => {
    it('follows the order of 2.1.1: events off, read the state, events on', async () => {
      const { heos } = await ready();
      assert.deepEqual(heos.commands, [
        'heos://system/register_for_change_events?enable=off',
        'heos://player/get_players',
        'heos://player/get_play_state?pid=1',
        'heos://system/register_for_change_events?enable=on',
      ]);
    });

    it('tries again when HEOS has not found its players yet (2.1.1)', async () => {
      const { client } = await ready({ behaviour: { emptyPlayerLists: 1 } });
      assert.equal(client.ready, true);
    });

    it('reads what is playing already', async () => {
      const heos = await new FakeHeos().listen();
      heos.state[1].play = 'play';
      const client = new HeosClient({ host: heos.address, log: { info() {}, warn() {}, debug() {} } });
      client.start();
      await once(client, 'ready');
      assert.equal(client.playState, 'play');
    });
  });

  describe('finding the receiver between other HEOS devices', { concurrency: true }, () => {
    const cases = {
      'by address': [address => [speaker('Kitchen', 7, { ip: '192.0.2.250' }), speaker('Receiver', -8, { ip: address })], {}],
      'by serial number': [() => [speaker('Kitchen', 7, { serial: 'K1' }), speaker('Receiver', -8, { serial: 'R1' })], { serial: 'R1' }],
      'by model': [() => [speaker('Kitchen', 7), speaker('Receiver', -8, { model: 'Denon AVR-X1400H' })], { model: 'Denon AVR-X1400H' }],
    };
    for (const [name, [players, options]] of Object.entries(cases)) {
      it(name, async () => {
        const heos = await new FakeHeos().listen();
        heos.players = players(heos.address);
        heos.state = { 7: { play: 'stop' }, '-8': { play: 'stop' } };
        const client = new HeosClient({ host: heos.address, log: { info() {}, warn() {}, debug() {} }, device: () => options });
        client.start();
        await once(client, 'ready');
        await client.play();
        assert.equal(heos.state[-8].play, 'play');
        assert.equal(heos.state[7].play, 'stop');
      });
    }

    it('controls nothing if it is not clear which device is the receiver', async () => {
      const { client, heos, log } = await start({ players: [speaker('Kitchen', 7), speaker('Bathroom', 8)] });
      await sleep(500);
      assert.equal(client.ready, false);
      await assert.rejects(client.play());
      assert.ok(!heos.commands.some(command => command.includes('set_play_state')));
      assert.ok(log.some(line => line.startsWith('warn') && line.includes('Kitchen')));
    });
  });

  describe('commands', { concurrency: true }, () => {
    const commands = {
      'play (4.2.4)': [client => client.play(), 'heos://player/set_play_state?pid=1&state=play'],
      'pause (4.2.4)': [client => client.pause(), 'heos://player/set_play_state?pid=1&state=pause'],
      'next (4.2.21)': [client => client.next(), 'heos://player/play_next?pid=1'],
      'previous (4.2.22)': [client => client.previous(), 'heos://player/play_previous?pid=1'],
      'favorite 2 (4.4.8)': [client => client.playFavorite(2), 'heos://browse/play_preset?pid=1&preset=2'],
    };
    for (const [name, [action, expected]] of Object.entries(commands)) {
      it(name, async () => {
        const { heos, client } = await ready();
        await action(client);
        assert.equal(heos.commands.at(-1), expected);
        assert.deepEqual(heos.undocumented, []);
      });
    }

    it('play/pause switches between the two', async () => {
      const { heos, client } = await ready();
      await client.togglePlay();
      assert.equal(heos.state[1].play, 'play');
      await client.togglePlay();
      assert.equal(heos.state[1].play, 'pause');
    });

    it('stops a station that can not be paused (2.1.3)', async () => {
      const { heos, client } = await ready({ behaviour: { canPause: false } });
      await client.play();
      await client.pause();
      assert.equal(heos.state[1].play, 'stop');
      assert.equal(client.playState, 'stop');
    });

    it('waits for the real answer after "command under process" (3.2)', async () => {
      const { heos, client } = await ready({ behaviour: { slowPreset: true, favorites: 1 } });
      await client.playFavorite(1);
      await assert.rejects(client.playFavorite(2), { code: 9 });
      assert.equal(heos.state[1].play, 'play');
    });

    it('several commands at once all get their own answer', async () => {
      const { client } = await ready();
      const results = await Promise.allSettled([client.next(), client.playFavorite(99), client.play(), client.previous()]);
      assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected', 'fulfilled', 'fulfilled']);
    });
  });

  describe('responses', { concurrency: true }, () => {
    /* The document shows ' player/ set_play_state ' for some commands */
    it('accepts spaces in the name of a command', async () => {
      const { heos, client } = await ready();
      const write = heos.write.bind(heos);
      heos.write = (socket, fields, payload) => write(socket, { ...fields, command: ' ' + fields.command.replace('/', '/ ') + ' ' }, payload);
      await client.play();
      assert.equal(client.playState, 'play');
    });

    it('accepts a response that arrives in pieces, and two at once', async () => {
      const { heos, client } = await ready();
      const [socket] = heos.sockets.keys();
      const line = state => JSON.stringify({ heos: { command: 'event/player_state_changed', message: `pid=1&state=${state}` } }) + '\r\n';
      const states = [];
      client.on('playState', state => states.push(state));
      socket.write(line('play').slice(0, 30));
      await sleep(50);
      socket.write(line('play').slice(30) + line('pause'));
      await sleep(100);
      assert.deepEqual(states, ['play', 'pause']);
    });

    it('survives an unreadable line', async () => {
      const { heos, client } = await ready();
      const [socket] = heos.sockets.keys();
      socket.write('{"heos": \r\nnull\r\n[]\r\n');
      await client.play();
      assert.equal(client.playState, 'play');
    });
  });

  describe('change events', { concurrency: true }, () => {
    const events = {
      'volume or mute (5.9)': ['player_volume_changed', 'pid=1&level=20&mute=on'],
      'play state (5.4)': ['player_state_changed', 'pid=1&state=play'],
      'other music (5.5)': ['player_now_playing_changed', 'pid=1'],
    };
    for (const [name, event] of Object.entries(events)) {
      it('reports ' + name, async () => {
        const { heos, client } = await ready();
        const changed = once(client, 'changed', { signal: globalThis.AbortSignal.timeout(2000) });
        heos.event(...event);
        await changed;
      });
    }

    it('ignores other speakers', async () => {
      const { heos, client } = await ready();
      client.on('changed', () => assert.fail('event of another speaker was used'));
      heos.event('player_volume_changed', 'pid=11&level=20&mute=on');
      heos.event('player_state_changed', 'pid=2&state=play');
      await sleep(100);
      assert.equal(client.playState, 'stop');
    });

    it('uses the new player id after players_changed (5.2)', async () => {
      const { heos, client } = await ready();
      heos.players[0].pid = 5;
      heos.state = { 5: { play: 'pause' } };
      heos.event('players_changed');
      await once(client, 'playState');
      await client.play();
      assert.equal(heos.commands.at(-1), 'heos://player/set_play_state?pid=5&state=play');
    });
  });

  describe('connection', { concurrency: true }, () => {
    it('connects again after it was lost, and refuses commands in between', async () => {
      const { heos, client } = await ready();
      heos.dropConnections();
      await once(client, 'lost');
      await assert.rejects(client.play());
      await once(client, 'ready');
      await client.play();
      assert.equal(heos.connections, 2);
      assert.equal(heos.commands.filter(command => command.includes('state=play')).length, 1);
    });

    it('a command that gets no answer fails instead of waiting for ever', async () => {
      const { heos, client } = await ready();
      heos.silent = true;
      const start = Date.now();
      await assert.rejects(client.play(), /No answer/);
      /* HomeKit waits 9 seconds, and pause() can need two commands */
      assert.ok(Date.now() - start < 4500);
    });

    it('does not show music as playing without a connection', async () => {
      const { heos, client } = await ready();
      await client.play();
      const states = [];
      client.on('playState', state => states.push(state));
      heos.dropConnections();
      await once(client, 'lost');
      assert.equal(client.playState, 'stop');
      await once(client, 'ready');
      assert.equal(client.playState, 'play');
      assert.deepEqual(states, ['stop', 'play']);
    });

    it('notices a receiver that lost its power, with the heart beat (4.1.5)', async () => {
      const { heos, client } = await ready();
      heos.silent = true;
      await once(client, 'lost', { signal: globalThis.AbortSignal.timeout(45000) });
      assert.ok(heos.commands.includes('heos://system/heart_beat'));
    });

    it('a receiver without HEOS gives one warning', async () => {
      const { client, log } = await start();
      client.stop();
      const other = new HeosClient({ host: '192.0.2.251', log: { info() {}, warn: message => log.push('warn ' + message), debug() {} } });
      other.start();
      await sleep(33000);
      assert.equal(log.filter(line => line.startsWith('warn')).length, 1);
    });
  });
});
