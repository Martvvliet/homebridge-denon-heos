/*
 * A receiver, or a HEOS speaker without a receiver. The type is always in the config: a receiver that
 * is off, with only its HEOS part awake, must never become a speaker by itself.
 */
const RECEIVER_ONLY = ['devices', 'switches', 'port', 'heos'];

/** What a receiver had before it became a speaker, for when that was a mistake */
const removed = new WeakMap();

const typeOf = entry => String(entry.type ?? '').trim().toLowerCase();

export const isSpeaker = entry => typeOf(entry) === 'heos';

/** A TV or a switch only makes sense for a receiver */
const needsReceiver = entry => ['devices', 'switches'].some(key => Array.isArray(entry[key]) && entry[key].length > 0);

/** A speaker keeps its volume controls and HEOS switches, with the same ids in HomeKit. */
export function setType(entry, type) {
  if (type === 'heos' && !isSpeaker(entry)) {
    const memory = {};
    for (const key of RECEIVER_ONLY.filter(key => key in entry)) {
      memory[key] = entry[key];
      delete entry[key];
    }
    removed.set(entry, memory);
  } else if (type !== 'heos' && isSpeaker(entry)) {
    Object.assign(entry, removed.get(entry));
    removed.delete(entry);
  }
  if (type) {
    entry.type = type;
  } else {
    delete entry.type;
  }
}

/**
 * Compare the config with what the network tells: 'receiver', 'speaker', or 'unsure' if only HEOS answers.
 * Returns 'speaker' if that is certain and nothing is lost, 'ask' if the user has to choose, or undefined.
 */
export function adviseType(entry, kind) {
  const type = typeOf(entry);
  if (type) {
    return (type === 'heos' && kind === 'receiver') || (type !== 'heos' && kind === 'speaker') ? 'ask' : undefined;
  }
  if (kind === 'speaker') {
    return needsReceiver(entry) ? 'ask' : 'speaker';
  }
  /* With a TV or switch it is a receiver, which can be in standby now */
  return kind === 'unsure' && !needsReceiver(entry) ? 'ask' : undefined;
}
