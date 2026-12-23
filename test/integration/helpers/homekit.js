/* A HomeKit controller: does what the Home app does, over the same encrypted connection. */
import hap from '@homebridge/hap-nodejs';
import hapController from 'hap-controller';

const { HttpClient } = hapController;
const { Service, Characteristic } = hap;

const shortType = uuid => uuid.replace(/^0*([0-9A-F]+)-0000-1000-8000-0026BB765291$/i, '$1').toUpperCase();

export class HomeKitDevice {
  /** Changes that HomeKit received without asking, by characteristic */
  events = new Map();
  failed = undefined;

  constructor(port, pairing) {
    this.client = new HttpClient('', '127.0.0.1', port, pairing, { usePersistentConnections: true });
    this.client.on('event', ({ characteristics }) => {
      /* The newest one comes first, as Apple reads them in reverse order */
      for (const { aid, iid, value } of characteristics.toReversed()) {
        this.events.set(`${aid}.${iid}`, value);
      }
    });
    this.client.on('event-disconnect', () => this.failed = 'HomeKit lost the connection');
  }

  static async pair(port, pin) {
    const device = new HomeKitDevice(port);
    await device.client.pairSetup(pin);
    await device.connect();
    return device;
  }

  /** Use the pairing again, on the port of another start */
  static async reconnect(previous, port) {
    const device = new HomeKitDevice(port, previous.client.getLongTermData());
    await device.connect();
    return device;
  }

  async connect() {
    this.accessories = (await this.client.getAccessories()).accessories;
    const ids = this.accessories.flatMap(({ aid, services }) => services.flatMap(({ characteristics }) =>
      characteristics.filter(({ perms }) => perms.includes('ev')).map(({ iid }) => `${aid}.${iid}`)));
    await this.client.subscribeCharacteristics(ids);
  }

  close() {
    this.client.removeAllListeners();
    this.client.close().catch(() => {});
  }

  /** The accessory with this name. A television is alone, and Homebridge adds characters to its name. */
  accessory(name) {
    if (this.accessories.length === 1) {
      return this.accessories[0];
    }
    const accessory = this.accessories.find(({ services }) => services.some(({ type, characteristics }) =>
      shortType(type) === shortType(Service.AccessoryInformation.UUID)
      && characteristics.some(entry => shortType(entry.type) === shortType(Characteristic.Name.UUID) && entry.value === name)));
    if (!accessory) {
      throw new Error(`HomeKit has no accessory "${name}"`);
    }
    return accessory;
  }

  /** All services of a kind, as they were when HomeKit connected */
  services(name, type) {
    return this.accessory(name).services.filter(service => shortType(service.type) === shortType(Service[type].UUID));
  }

  static value(service, type) {
    return service.characteristics.find(entry => shortType(entry.type) === shortType(Characteristic[type].UUID))?.value;
  }

  /** One thing that can be read and changed, like item('Volume', 'Lightbulb', 'Brightness') */
  item(name, serviceType, characteristicType) {
    const { aid } = this.accessory(name);
    const [service] = this.services(name, serviceType);
    const characteristic = service?.characteristics.find(entry => shortType(entry.type) === shortType(Characteristic[characteristicType].UUID));
    if (!characteristic) {
      throw new Error(`"${name}" has no ${serviceType} with ${characteristicType}`);
    }
    const id = `${aid}.${characteristic.iid}`;
    return {
      get: async () => (await this.client.getCharacteristics([id])).characteristics[0].value,
      /** Fails if the Home app would show "No Response" */
      set: async value => {
        const result = await this.client.setCharacteristics({ [id]: value });
        const status = result?.characteristics?.[0]?.status;
        if (status) {
          throw new Error(`HomeKit status ${status}`);
        }
      },
      /** The last value that HomeKit was told by itself */
      event: () => this.events.get(id),
    };
  }
}
