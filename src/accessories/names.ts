import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { errorMessage, type Log } from '../log.js';

/** What Homebridge 2 accepts without a warning */
const VALID_NAME = /^[\p{L}\p{N}](?:[\p{L}\p{N}\p{Zs}\u2019'&!._:;()/,-]*[\p{L}\p{N}])?$/u;

/** Change a name only if HomeKit does not accept it: "Living Room (AVR)" becomes "Living Room AVR". */
export function homeKitName(name: string): string {
  if (VALID_NAME.test(name)) {
    return name;
  }
  return name
    .replace(/[^\p{L}\p{N}\u2019'&._:/,-]+/gu, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') || 'Denon';
}

interface SavedName {
  name: string;
  /** The name in the config at that moment. If that changes later, the config goes first again. */
  config: string;
}

/**
 * Remembers the names that somebody gave a television and its inputs in the Home app. Homebridge
 * does not save televisions, so without this they get the names of the config at every start.
 * Every television has its own file, as Homebridge can run this plugin more than once.
 */
export class NameStore {
  private readonly file: string;
  private readonly names = new Map<string, SavedName>();

  constructor(private readonly directory: string, uuid: string, private readonly log: Log) {
    this.file = join(directory, `${uuid}.json`);
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, Partial<SavedName> | null>;
      for (const [key, entry] of Object.entries(saved)) {
        if (typeof entry?.name === 'string' && typeof entry.config === 'string') {
          this.names.set(key, { name: entry.name, config: entry.config });
        }
      }
    } catch (error) {
      /* There is no file until somebody changes a name */
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        log.warn(`Could not read the names in ${this.file}: ${errorMessage(error)}`);
      }
    }
  }

  get(key: string, config: string): string {
    const saved = this.names.get(key);
    return saved?.config === config ? saved.name : config;
  }

  set(key: string, config: string, name: string) {
    if (!name.trim() || name === this.get(key, config)) {
      return;
    }
    if (name === config) {
      this.names.delete(key);
    } else {
      this.names.set(key, { name, config });
    }
    try {
      mkdirSync(this.directory, { recursive: true });
      /* First a temporary file, so a crash never leaves half a file */
      writeFileSync(`${this.file}.tmp`, JSON.stringify(Object.fromEntries(this.names), null, 2));
      renameSync(`${this.file}.tmp`, this.file);
    } catch (error) {
      this.log.warn(`Could not save the name "${name}": ${errorMessage(error)}`);
    }
  }
}
