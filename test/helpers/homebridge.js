/*
 * Runs the plugin in a minimal Homebridge, with the real HomeKit library. Reading and writing goes
 * through the same calls HomeKit uses, so the tests do not depend on how the plugin is written.
 */
import './network.js';
import plugin from '../../dist/index.js';
import EventEmitter from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import hap from '@homebridge/hap-nodejs';

const { Service, Characteristic } = hap;

const sleep = time => new Promise(resolve => setTimeout(resolve, time));

/* Retry until the check passes. The plugin polls, so a change takes a moment to arrive. */
async function eventually(check, timeout = 6000) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > end) {
        throw error;
      }
    }
    await sleep(50);
  }
}

/* A folder that is shared by all starts of one test file, like the one of Homebridge */
const storage = mkdtempSync(join(tmpdir(), 'homebridge-denon-heos-'));
process.on('exit', () => rmSync(storage, { recursive: true, force: true }));

class Homebridge extends EventEmitter {
  constructor(config, cached = [], startupTime = 0) {
    super();
    this.hap = hap;
    this.user = { storagePath: () => storage };
    /* The one of Homebridge also has a context, which is saved with the accessory */
    this.platformAccessory = class extends hap.Accessory {
      context = {};
    };
    this.accessories = [];
    this.removed = [];
    this.log = [];

    const write = level => (message, ...values) => this.log.push(level + ' ' + message + ' ' + values.join(' '));
    const log = Object.assign(write('info'), { info: write('info'), warn: write('warn'), error: write('error'), debug: write('debug') });

    plugin(this);
    this.platform = new this.Platform(log, Object.assign({ platform: 'DenonAVR', pollInterval: 1 }, config), this);
    cached.forEach(accessory => this.platform.configureAccessory(accessory));
    if (startupTime) {
      setTimeout(() => this.emit('didFinishLaunching'), startupTime);
    } else {
      this.emit('didFinishLaunching');
    }
  }

  registerPlatform(...args) {
    this.Platform = args.find(arg => typeof arg === 'function');
  }
  publishExternalAccessories(plugin, accessories) {
    this.accessories.push(...accessories);
  }
  registerPlatformAccessories(plugin, platform, accessories) {
    this.accessories.push(...accessories);
  }
  unregisterPlatformAccessories(plugin, platform, accessories) {
    this.removed.push(...accessories);
  }
  updatePlatformAccessories() {}

  find(name) {
    return this.accessories.find(accessory => accessory.displayName === name);
  }

  /* The service of an accessory that a person sees, wrapped to read and write by name */
  device(name, serviceType) {
    const characteristic = type => {
      const accessory = this.find(name);
      if (!accessory) {
        throw new Error('Accessory ' + name + ' does not exist');
      }
      return accessory.getService(serviceType).getCharacteristic(type);
    };
    return {
      get: type => characteristic(type).handleGetRequest(),
      set: (type, value) => characteristic(type).handleSetRequest(value),
    };
  }
  tv(name) {
    return this.device(name, Service.Television);
  }
  speaker(name) {
    return this.device(name, Service.TelevisionSpeaker);
  }
  bulb(name) {
    return this.device(name, Service.Lightbulb);
  }

  async waitForAccessories(count) {
    await eventually(() => {
      if (this.accessories.length < count) {
        throw new Error('Only ' + this.accessories.length + ' of ' + count + ' accessories appeared\n' + this.log.slice(-10).join('\n'));
      }
    }, 15000);
  }
}

export { Homebridge, Service, Characteristic, eventually, sleep };
