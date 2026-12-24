/*
 * Reads from receivers and HEOS speakers for the settings screen. Homebridge runs this only while the screen is open.
 */
import { HomebridgePluginUiServer, RequestError } from '@homebridge/plugin-ui-utils';

import { findDevices, readReceiverOptions } from '../dist/denon/receiverOptions.js';

const nothing = () => {};
const log = { info: nothing, warn: console.warn, error: console.error, debug: nothing, trace: nothing };

class SettingsServer extends HomebridgePluginUiServer {
  constructor() {
    super();
    this.onRequest('/receivers', () => findDevices(log));
    this.onRequest('/options', async ({ host }) => {
      try {
        return await readReceiverOptions(host);
      } catch (error) {
        throw new RequestError(error.message, { status: 404 });
      }
    });
    this.ready();
  }
}

new SettingsServer();
