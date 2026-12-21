import { readFileSync } from 'node:fs';

/** The name of the platform in the Homebridge config.json. */
export const PLATFORM_NAME = 'DenonAVR';

/** Must match the name in package.json. */
export const PLUGIN_NAME = 'homebridge-denon-heos';

/** Without a part like -beta.1, as HomeKit only accepts numbers for a firmware version. */
export const PLUGIN_VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version.split('-')[0];
