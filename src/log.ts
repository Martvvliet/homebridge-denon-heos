import type { Logging } from 'homebridge';

/** What the rest of the plugin needs to write to the log. */
export interface Log {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  debug(message: string): void;
  /** Every single step, only written with the option debugTrace. */
  trace(message: string): void;
}

export function createLog(log: Logging, options: { debugToInfo: boolean; debugTrace: boolean }): Log {
  const debug = (message: string) => options.debugToInfo ? log.info(`[debug] ${message}`) : log.debug(message);
  return {
    info: message => log.info(message),
    warn: message => log.warn(message),
    error: message => log.error(message),
    debug,
    trace: message => {
      if (options.debugTrace) {
        debug(message);
      }
    },
  };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
