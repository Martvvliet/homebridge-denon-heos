import type { API, Characteristic, DynamicPlatformPlugin, Logging, PlatformAccessory, PlatformConfig, Service } from 'homebridge';

import { lookup } from 'node:dns/promises';
import { join } from 'node:path';

import { AllZoneStereoAccessory } from './accessories/allZoneStereoAccessory.js';
import { setInformation } from './accessories/denonAccessory.js';
import { DynamicVolumeAccessory } from './accessories/dynamicVolumeAccessory.js';
import { HeosAccessory } from './accessories/heosAccessory.js';
import { QuickSelectAccessory } from './accessories/quickSelectAccessory.js';
import { homeKitName, NameStore } from './accessories/names.js';
import { SubwooferAccessory } from './accessories/subwooferAccessory.js';
import { SwitchAccessory } from './accessories/switchAccessory.js';
import { SleepTimerAccessory } from './accessories/sleepTimerAccessory.js';
import { TvAccessory } from './accessories/tvAccessory.js';
import { SoundModeAccessory } from './accessories/soundModeAccessory.js';
import { VolumeAccessory } from './accessories/volumeAccessory.js';
import { VolumeButtonAccessory } from './accessories/volumeButtonAccessory.js';
import { isConfigured, parseConfig, type DenonConfig } from './config.js';
import type { AudioDevice } from './denon/audioDevice.js';
import { discoverReceivers } from './denon/discovery.js';
import { Receiver } from './denon/receiver.js';
import { connectHeos } from './heos/connectHeos.js';
import type { HeosClient } from './heos/heosClient.js';
import { HeosSpeaker } from './heos/heosSpeaker.js';
import { createLog, errorMessage, type Log } from './log.js';
import { PLATFORM_NAME, PLUGIN_NAME } from './settings.js';

/**
 * Reads the config, and creates the receivers and their accessories.
 */
export class DenonPlatform implements DynamicPlatformPlugin {
  public readonly Service: typeof Service;
  public readonly Characteristic: typeof Characteristic;
  public readonly log: Log;

  /** Accessories that Homebridge restored from its cache */
  private readonly cachedAccessories = new Map<string, PlatformAccessory>();
  /** Accessories of this config, to find out which ones are not used anymore */
  private readonly usedUUIDs = new Set<string>();
  private readonly receivers = new Map<string, Receiver>();
  /** The receivers, and the HEOS speakers without one */
  private readonly devices = new Map<string, AudioDevice>();
  private readonly heosClients = new Map<string, HeosClient>();
  private stopped = false;

  constructor(
    log: Logging,
    config: PlatformConfig,
    public readonly api: API,
  ) {
    this.Service = api.hap.Service;
    this.Characteristic = api.hap.Characteristic;
    this.log = createLog(log, { debugToInfo: config?.debugToInfo === true, debugTrace: config?.debugTrace === true });

    if (!isConfigured(config)) {
      this.log.warn('No receivers are configured. Add one in the settings of this plugin.');
      return;
    }

    /* From this moment, Homebridge has restored all accessories from its cache */
    api.on('didFinishLaunching', () => this.start(parseConfig(config, this.log)));
    api.on('shutdown', () => this.stop());
  }

  /**
   * This function is invoked when Homebridge restores cached accessories from disk at startup.
   */
  configureAccessory(accessory: PlatformAccessory) {
    this.cachedAccessories.set(accessory.UUID, accessory);
  }

  private start(config: DenonConfig) {
    if (!config.receivers.size && !config.heosSpeakers.size) {
      /* Accessories of a receiver that was just removed from the settings must still go */
      this.log.warn('There is nothing to show in HomeKit yet. Set up a receiver in the settings of this plugin.');
      this.removeUnusedAccessories();
      return;
    }

    for (const [host, port] of config.receivers) {
      this.receivers.set(host, new Receiver(host, port, config.pollInterval, this.log));
    }
    this.receivers.forEach((receiver, host) => {
      this.devices.set(host, receiver);
      if (config.heosReceivers.has(host)) {
        this.heosClients.set(host, connectHeos(receiver, this.log));
      }
    });

    for (const host of config.heosSpeakers) {
      const speaker = new HeosSpeaker(host, this.log);
      this.devices.set(host, speaker);
      this.heosClients.set(host, speaker.client);
    }

    /* These do not wait for the receiver, so they keep working in HomeKit if it is not reachable */
    this.addSwitches(config);
    /* Quick Select */
    this.addQuickSelects(config);
    /* Sound modes */
    this.addSoundModes(config);
    /* Sleep timer */
    this.addSleepTimers(config);
    /* Dynamic Volume */
    this.addDynamicVolumeSwitches(config);
    /* All Zone Stereo */
    this.addAllZoneStereoSwitches(config);
    this.addVolumeControls(config);
    this.addVolumeButtons(config);
    this.addHeosSwitches(config);
    this.addSubwooferSwitches(config);
    this.removeUnusedAccessories();

    /* A television is published once, so first try to find its model and serial number */
    const addresses = this.findAddresses();
    discoverReceivers(this.log, (ip, info) => void addresses.then(hosts => hosts.get(ip)?.setInfo(info)))
      .catch((error: unknown) => this.log.warn(`Could not search the network for receivers: ${errorMessage(error)}`))
      .then(() => this.addTelevisions(config))
      .catch((error: unknown) => this.log.error(`Could not add the televisions: ${errorMessage(error)}`));

    this.receivers.forEach(receiver => receiver.start());
    this.heosClients.forEach(client => client.start());
  }

  /** The network search only knows IP addresses, so look up the ones of devices with a hostname. */
  private async findAddresses(): Promise<Map<string, AudioDevice>> {
    const found = await Promise.all([...this.devices].map(async ([host, device]) => {
      try {
        return [(await lookup(host, { family: 4 })).address, device] as const;
      } catch (error) {
        this.log.warn(`Can't find "${host}" in the network: ${errorMessage(error)}. Check the name, or use the IP address.`);
        return [host, device] as const;
      }
    }));
    return new Map(found);
  }

  private stop() {
    this.stopped = true;
    this.heosClients.forEach(client => client.stop());
    this.receivers.forEach(receiver => receiver.stop());
  }

  private addSwitches(config: DenonConfig) {
    for (const entry of config.switches) {
      /* '[object Undefined]' is a mistake of an old version. Without it, all switches of existing users would be new ones. */
      this.addAccessory(`${entry.idName}${entry.idAddress}[object Undefined]switch`, entry,
        (receiver, accessory) => new SwitchAccessory(this, receiver, accessory, entry));
    }
  }

  /* Quick Select */
  private addQuickSelects(config: DenonConfig) {
    for (const entry of config.quickSelects) {
      this.addAccessory(`${entry.idName}${entry.idAddress}quickSelect`, entry,
        (receiver, accessory) => new QuickSelectAccessory(this, receiver, accessory, entry));
    }
  }

  /* Sound modes */
  private addSoundModes(config: DenonConfig) {
    for (const entry of config.soundModes) {
      this.addAccessory(`${entry.idName}${entry.idAddress}soundMode`, entry,
        (receiver, accessory) => new SoundModeAccessory(this, receiver, accessory, entry));
    }
  }

  /* Sleep timer */
  private addSleepTimers(config: DenonConfig) {
    for (const entry of config.sleepTimers) {
      this.addAccessory(`${entry.name}${entry.idAddress}sleepTimer`, entry,
        (receiver, accessory) => new SleepTimerAccessory(this, receiver, accessory, entry));
    }
  }

  /* Dynamic Volume */
  private addDynamicVolumeSwitches(config: DenonConfig) {
    for (const entry of config.dynamicVolumes) {
      this.addAccessory(`${entry.name}${entry.idAddress}dynamicVolume`, entry,
        (receiver, accessory) => new DynamicVolumeAccessory(this, receiver, accessory, entry));
    }
  }

  /* All Zone Stereo */
  private addAllZoneStereoSwitches(config: DenonConfig) {
    for (const entry of config.allZoneStereos) {
      this.addAccessory(`${entry.name}${entry.idAddress}allZoneStereo`, entry,
        (receiver, accessory) => new AllZoneStereoAccessory(this, receiver, accessory, entry));
    }
  }

  private addVolumeControls(config: DenonConfig) {
    for (const entry of config.volumeControls) {
      let id = `${entry.idName}${entry.controlType}volumeControl`;
      /* The id has no address, so the same name on a second receiver needs one that does */
      const first = config.volumeControls.find(other => other.idName === entry.idName && other.controlType === entry.controlType);
      if (first && first.idAddress !== entry.idAddress) {
        id += entry.idAddress;
      }
      this.addTo(this.devices, id, entry,
        (device, accessory) => new VolumeAccessory(this, device, accessory, entry));
    }
  }

  private addVolumeButtons(config: DenonConfig) {
    for (const entry of config.volumeButtons) {
      for (const [direction, label] of [['up', 'Up'], ['down', 'Down']] as const) {
        this.addAccessory(`${entry.idName}${entry.idAddress}${direction}volumeButton`, { name: `${entry.name} ${label}`, host: entry.host },
          (receiver, accessory) => new VolumeButtonAccessory(this, receiver, accessory, entry, direction === 'up'));
      }
    }
  }

  private addHeosSwitches(config: DenonConfig) {
    for (const entry of config.heosControls) {
      const heos = this.heosClients.get(entry.host);
      if (heos) {
        this.addTo(this.devices, `${entry.name}${entry.idAddress}heosControl`, entry,
          (device, accessory) => new HeosAccessory(this, device, accessory, heos, entry));
      }
    }
  }

  private addSubwooferSwitches(config: DenonConfig) {
    for (const entry of config.subwooferControls) {
      this.addAccessory(`${entry.name}${entry.idAddress}subwooferControl`, entry,
        (receiver, accessory) => new SubwooferAccessory(this, receiver, accessory, entry));
    }
  }

  private addTelevisions(config: DenonConfig) {
    if (this.stopped) {
      return;
    }
    for (const entry of config.devices) {
      this.create(this.receivers, `${entry.idAddress}${entry.idName}tvService`, entry, (receiver, uuid) => {
        const accessory = this.newAccessory(receiver, entry.name, uuid);
        accessory.category = this.api.hap.Categories.AUDIO_RECEIVER;
        const names = new NameStore(join(this.api.user.storagePath(), PLUGIN_NAME), uuid, this.log);
        new TvAccessory(this, receiver, accessory, entry, names);
        /* HomeKit shows one television per bridge, so each one is published on its own */
        this.api.publishExternalAccessories(PLUGIN_NAME, [accessory]);
      });
    }
    /* The first poll was before this, without the zones of the televisions */
    this.receivers.forEach(receiver => void receiver.pollNow());
  }

  /** An accessory that only a receiver can have */
  private addAccessory(id: string, entry: { name: string; host: string }, setup: (receiver: Receiver, accessory: PlatformAccessory) => void) {
    this.addTo(this.receivers, id, entry, setup);
  }

  /** Use the accessory from the cache, or register a new one. */
  private addTo<Device extends AudioDevice>(
    devices: Map<string, Device>,
    id: string,
    entry: { name: string; host: string },
    setup: (device: Device, accessory: PlatformAccessory) => void,
  ) {
    this.create(devices, id, entry, (device, uuid) => {
      const cached = this.cachedAccessories.get(uuid);
      const accessory = cached ?? this.newAccessory(device, entry.name, uuid);
      setup(device, accessory);
      if (cached) {
        this.api.updatePlatformAccessories([accessory]);
      } else {
        this.log.info(`Adding new accessory: ${entry.name}`);
        this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
      }
    });
  }

  private newAccessory(device: AudioDevice, name: string, uuid: string): PlatformAccessory {
    const accessory = new this.api.platformAccessory(homeKitName(name), uuid);
    setInformation(this, accessory, device.info);
    return accessory;
  }

  /** Never change the ids: HomeKit would see all accessories of existing users as new ones. */
  private create<Device extends AudioDevice>(
    devices: Map<string, Device>,
    id: string,
    { name, host }: { name: string; host: string },
    add: (device: Device, uuid: string) => void,
  ) {
    const uuid = this.api.hap.uuid.generate(id);
    const device = devices.get(host);
    if (!device) {
      return;
    }
    if (this.usedUUIDs.has(uuid)) {
      this.log.warn(`An accessory of the same kind with the name "${name}" is already added. This one will be ignored.`);
      return;
    }
    this.usedUUIDs.add(uuid);
    try {
      add(device, uuid);
    } catch (error) {
      this.log.error(`Could not add accessory "${name}": ${errorMessage(error)}`);
    }
  }

  private removeUnusedAccessories() {
    const unused = [...this.cachedAccessories.values()].filter(accessory => !this.usedUUIDs.has(accessory.UUID));
    if (unused.length) {
      this.log.info(`Removing accessories that are not in the config anymore: ${unused.map(accessory => accessory.displayName).join(', ')}`);
      this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, unused);
    }
  }
}
