/*
 * The test home: one fake receiver for every way in which the plugin has to work and a HEOS speaker, for the Home app.
 * They run in Docker, each with its own hostname, next to a Homebridge that also runs in Docker.
 *
 *     node home.js start [homebridge container]   start the receivers, and let that Homebridge reach them
 *     node home.js config <config.json>           set up all of them in the plugin, and keep a copy of the old config
 *     node home.js stop                           stop the receivers
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { FAKE_DENON, homeReceivers, homeSpeaker, readModels, receiverConfig, speakerConfig } from './receivers.js';

const NETWORK = 'denon-test';
const [action, argument] = process.argv.slice(2);

function docker(args, input) {
  const { status, stderr, error } = spawnSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', 'inherit', 'pipe'] });
  if (error) {
    throw new Error(`Docker does not start: ${error.message}`);
  }
  return { ok: status === 0, message: stderr.trim() };
}

function required({ ok, message }) {
  if (!ok) {
    console.error(message);
    process.exit(1);
  }
}

function composeFile(receivers) {
  return JSON.stringify({
    name: 'denon-test-home',
    services: Object.fromEntries(receivers.map(({ host, model, telnetOnly, panelPort }) => [host, {
      image: 'python:3-alpine',
      container_name: host,
      hostname: host,
      init: true,
      restart: 'unless-stopped',
      command: ['python3', '-u', '/fake_denon.py', '--model', model, '--serial', `HOME-${panelPort}`, '--panel-host', '0.0.0.0', '--no-browser',
        ...(telnetOnly ? ['--telnet-only'] : [])],
      volumes: [`${FAKE_DENON}:/fake_denon.py:ro`],
      /* Only this computer can open the front panel */
      ports: [`127.0.0.1:${panelPort}:8090`],
      networks: [NETWORK],
    }])),
    networks: { [NETWORK]: { name: NETWORK } },
  });
}

function writeConfig(file, receivers, speaker) {
  const old = readFileSync(file, 'utf8');
  const config = JSON.parse(old);
  config.platforms ??= [];
  let platform = config.platforms.find(entry => entry.platform === 'DenonAVR');
  if (!platform) {
    platform = { platform: 'DenonAVR', name: 'Denon AVR' };
    config.platforms.push(platform);
  }
  let backup = `${file}.before-test-home`;
  for (let number = 2; existsSync(backup); number++) {
    backup = `${file}.before-test-home-${number}`;
  }
  writeFileSync(backup, old);
  for (const list of ['devices', 'switches', 'volumeControl', 'heosControl', 'heos']) {
    delete platform[list];
  }
  platform.receivers = [...receivers.map(receiver => receiverConfig(receiver)), speakerConfig(speaker)];
  writeFileSync(file, JSON.stringify(config, null, 4));
  console.log(`Set up ${receivers.length} receivers and a HEOS speaker in ${file}. The old config is in ${backup}. Restart Homebridge to use it.`);
}

const models = readModels(process.env.PYTHON);
const receivers = homeReceivers(models);
const speaker = homeSpeaker(models);
const all = [...receivers, speaker];
if (action === 'start') {
  required(docker(['compose', '-f', '-', 'up', '--detach'], composeFile(all)));
  if (argument) {
    const result = docker(['network', 'connect', NETWORK, argument]);
    required({ ...result, ok: result.ok || result.message.includes('already exists') });
  }
  for (const { name, host, model, panelPort } of all) {
    console.log(`${name.padEnd(16)} ${model.padEnd(12)} ${host.padEnd(20)} front panel: http://localhost:${panelPort}`);
  }
} else if (action === 'stop') {
  /* Homebridge can still be in the network, so that stays */
  required(docker(['compose', '-f', '-', 'stop'], composeFile(all)));
} else if (action === 'config' && argument) {
  writeConfig(argument, receivers, speaker);
} else {
  console.error('Use: node home.js start [homebridge container] | config <config.json> | stop');
  process.exit(1);
}
