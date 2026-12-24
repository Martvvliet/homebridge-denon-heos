import type { Zone } from './commands.js';

/** Rest between two steps. Telnet has the same, but over HTTP every step is a new connection. */
const STEP_INTERVAL = 50;
/** More waiting steps than this are left out, so a stuck button can not make the sound very loud */
const MAX_STEPS = 20;
/** A press fails if its steps still wait after this time. HomeKit waits 9 seconds, and one step can take 4. */
const MAX_WAIT = 4000;

interface Press {
  /** Steps to send before this press is done */
  left: number;
  since: number;
  resolve: () => void;
  reject: (error: unknown) => void;
}

interface Queue {
  /** Above 0 is up, below 0 is down */
  steps: number;
  presses: Press[];
}

/**
 * Sends the volume steps of one receiver one at a time, as fast presses would otherwise open many
 * connections at once. Steps that wait are added up for each zone, so up and down cancel out.
 */
export class VolumeSteps {
  private readonly queues = new Map<Zone, Queue>();
  private running = false;

  constructor(private readonly send: (zone: Zone, up: boolean) => Promise<void>) {}

  /** Done when the steps are sent, or not needed anymore. Fails if the receiver did not get one. */
  add(zone: Zone, steps: number): Promise<void> {
    const queue = this.queues.get(zone) ?? { steps: 0, presses: [] };
    this.queues.set(zone, queue);
    queue.steps = Math.max(-MAX_STEPS, Math.min(MAX_STEPS, queue.steps + steps));
    return new Promise((resolve, reject) => {
      queue.presses.push({ left: Math.abs(queue.steps), since: Date.now(), resolve, reject });
      if (!this.running) {
        void this.run();
      }
    });
  }

  /** Forget the steps that wait, for one zone or for all of them. */
  clear(zone?: Zone) {
    for (const [key, queue] of this.queues) {
      if (zone === undefined || key === zone) {
        queue.steps = 0;
      }
    }
  }

  /** Never fails, the presses get the errors. The zones take turns. */
  private async run(): Promise<void> {
    this.running = true;
    while ([...this.queues.values()].some(queue => queue.presses.length)) {
      for (const [zone, queue] of this.queues) {
        if (queue.presses.length) {
          await this.next(zone, queue);
        }
      }
    }
    this.running = false;
  }

  private async next(zone: Zone, queue: Queue): Promise<void> {
    const { steps } = queue;
    try {
      if (steps) {
        if (Date.now() - queue.presses[0].since > MAX_WAIT) {
          throw new Error(`The receiver is too slow. Volume steps that are not sent: ${Math.abs(steps)}`);
        }
        queue.steps -= Math.sign(steps);
        queue.presses.forEach(press => press.left--);
        await this.send(zone, steps > 0);
      }
      const isDone = ({ left }: Press) => left <= 0 || !queue.steps;
      queue.presses.filter(isDone).forEach(press => press.resolve());
      queue.presses = queue.presses.filter(press => !isDone(press));
    } catch (error) {
      queue.presses.forEach(press => press.reject(error));
      queue.presses = [];
      queue.steps = 0;
    }
    if (steps) {
      await new Promise(resolve => setTimeout(resolve, STEP_INTERVAL));
    }
  }
}
