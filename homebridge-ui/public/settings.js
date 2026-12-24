/*
 * The settings screen: add a receiver once, then choose what it shows in HomeKit. The receiver
 * itself tells which inputs and zones it has. Without an answer, everything can still be filled in.
 * A HEOS speaker without a receiver is in the same list, with fewer choices.
 */
import { convertConfig } from './convert.js';
import { adviseType, isSpeaker, setType } from './deviceType.js';

import { COMMON_SOUND_MODES, OTHER_SOUND_MODES } from './soundModes.js';

const homebridge = window.homebridge;

/** Offered if a receiver does not tell its inputs. These are on most receivers. */
const COMMON_INPUTS = {
  'SAT/CBL': 'CBL/SAT', 'MPLAY': 'Media Player', 'BD': 'Blu-ray', 'DVD': 'DVD', 'GAME': 'Game', 'TV': 'TV Audio', 'AUX1': 'AUX1', 'CD': 'CD',
  'TUNER': 'Tuner', 'NET': 'Network',
};
const OTHER_INPUTS = {
  'GAME1': 'Game 1', 'GAME2': 'Game 2', 'AUX2': 'AUX2', 'V.AUX': 'V.AUX', 'PHONO': 'Phono', 'BT': 'Bluetooth', 'NET/USB': 'Network and USB',
  'USB/IPOD': 'iPod and USB', 'DVR': 'DVR', 'DOCK': 'Dock', 'IPOD': 'iPod', 'HDRADIO': 'HD Radio', 'IRADIO': 'Internet Radio',
  'SERVER': 'Media Server', 'FAVORITES': 'Favorites', 'SPOTIFY': 'Spotify', 'PANDORA': 'Pandora', 'LASTFM': 'Last.fm', 'RHAPSODY': 'Rhapsody',
  'IRP': 'Internet Radio (IRP)',
};
/** Sources within the network input, so a new TV starts without them. 'SOURCE' lets a zone follow the main zone. */
const NOT_PRESELECTED = [
  'FAVORITES', 'IRADIO', 'SERVER', 'SPOTIFY', 'PANDORA', 'SIRIUSXM', 'LASTFM', 'FLICKR', 'RHAPSODY', 'NAPSTER', 'IRP', 'FVP', 'IPD', 'USB', 'SOURCE',
];
const ZONES = { 1: 'Main zone', 2: 'Zone 2', 3: 'Zone 3' };
const PORTS = [['auto', 'Automatic'], ['80', 'HTTP, port 80 (before 2016)'], ['8080', 'HTTP, port 8080 (from 2016)'], ['telnet', 'Telnet']];
const VOLUME_TYPES = [['bulb', 'Light bulb'], ['fan', 'Fan'], ['speaker', 'Speaker (not in the Home app)']];
/** The highest volume of a receiver. It is the same as no limit. */
const MAX_VOLUME = 98;
/** HEOS has its own scale, up to 100 */
const MAX_SPEAKER_VOLUME = 100;
const TYPES = [['receiver', 'Receiver'], ['heos', 'HEOS speaker without a receiver']];
const DEFAULT_NAME = 'Denon Receiver';
const DEFAULT_SPEAKER_NAME = 'HEOS Speaker';

let blocks = [];
let config = {};
let fieldCount = 0;
const knownKeys = new Set();

/** Receivers on the network, undefined while searching */
let found;
/** What each receiver told: { loading }, { error } or { data } */
const answers = new WeakMap();
/** Entries whose name was filled in by this screen, so it may follow another choice */
const autoNamed = new WeakSet();
/** Entries that became a speaker because the network said so. Another address can change that again. */
const autoTyped = new WeakSet();
/** Entries that were switched off by mistake come back as they were */
const removed = new WeakMap();
/** The function that draws each receiver again */
const cards = new Map();

const isTrue = value => String(value).trim().toLowerCase() === 'true' || value === 1;
const isPower = entry => isTrue(entry.pollAllInput);
const zoneOf = entry => Number(entry.zone) || 1;
const listOf = (entry, key) => Array.isArray(entry[key]) ? entry[key] : [];

/** Saving is only possible if everything that is required is filled in. */
function check() {
  const fields = [...document.querySelectorAll('#settings input, #settings select')];
  for (const element of fields) {
    element.classList.toggle('is-invalid', !element.validity.valid);
    if (!element.validity.valid && element.closest('details')) {
      element.closest('details').open = true;
    }
  }
  if (fields.every(element => element.validity.valid)) {
    homebridge.enableSaveButton?.();
  } else {
    homebridge.disableSaveButton?.();
  }
}

/** Give the settings to Homebridge. They are written when the user presses Save. */
function save() {
  /* Homebridge keeps a setting that is left out, so removed ones are sent as undefined */
  Object.keys(config).forEach(key => knownKeys.add(key));
  const block = Object.fromEntries([...knownKeys].map(key => [key, config[key]]));
  homebridge.updatePluginConfig([block, ...blocks.slice(1)]).catch(error => homebridge.toast.error(error.message));
  check();
}

function set(entry, key, value) {
  if (value === '' || value === undefined) {
    delete entry[key];
  } else {
    entry[key] = value;
  }
  save();
}

/** Fill in a name, unless the user has typed one. */
function suggestName(entry, name) {
  if (!entry.name || autoNamed.has(entry)) {
    entry.name = name;
    autoNamed.add(entry);
  }
}

/* Building the page. Texts of the user and of receivers are only ever set as text or value, never as HTML. */

function h(tag, properties = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(properties)) {
    if (key.startsWith('on')) {
      element.addEventListener(key.slice(2), value);
    } else if (key in element) {
      element[key] = value;
    } else {
      element.setAttribute(key, value);
    }
  }
  for (const child of children.flat(Infinity).filter(value => value !== undefined)) {
    /* Not append() with a text: some browser extensions watch what is added to a page, and fail if it is not an element */
    element.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return element;
}

const hint = text => h('div', { className: 'hint' }, text);

const button = (text, onclick, style = 'btn-secondary') => h('button', { type: 'button', className: `btn btn-sm ${style} m-0`, onclick }, text);

const addButton = (text, onclick) => button(`+ ${text}`, onclick, 'btn-link p-0');

const removeButton = (label, onclick) => h('button', {
  type: 'button', className: 'btn btn-sm btn-danger m-0', title: label, 'aria-label': label, onclick,
}, '✕');

function input(entry, key, { label, type = 'text', ...properties }) {
  const element = h('input', {
    className: 'form-control', type, value: entry[key] ?? '', 'aria-label': label, title: label, autocomplete: 'off', ...properties,
    oninput: () => {
      if (key === 'name') {
        autoNamed.delete(entry);
      }
      set(entry, key, type === 'number' && element.value !== '' ? Number(element.value) : element.value);
    },
  });
  return element;
}

/** A dropdown. `options` is a list of [value, text]. */
function dropdown(label, options, current, onchange, properties = {}) {
  /* Keep a value that somebody wrote in the JSON config */
  const list = options.some(([value]) => value === current) ? options : [...options, [current, current]];
  return h('select', { className: 'form-select', 'aria-label': label, title: label, ...properties, onchange: event => onchange(event.target.value) },
    list.map(([value, text]) => h('option', { value, selected: value === current }, text)));
}

function field(label, element, explanation) {
  element.id = `field${++fieldCount}`;
  return h('div', {}, h('label', { htmlFor: element.id }, label), element, explanation ? hint(explanation) : undefined);
}

function checkbox(label, checked, onchange, explanation) {
  const element = h('input', {
    type: 'checkbox', className: 'form-check-input', id: `field${++fieldCount}`, 'aria-label': label, checked, onchange: () => onchange(element.checked),
  });
  return h('div', { className: 'form-check' }, element, h('label', { className: 'form-check-label', htmlFor: element.id },
    label, explanation ? hint(explanation) : undefined));
}

function volumeSlider(entry, highest) {
  const describe = value => value >= highest ? 'no limit' : String(value);
  const current = Math.min(highest, Number(entry.volumeLimit ?? highest));
  const shown = h('output', {}, describe(current));
  const slider = h('input', {
    type: 'range', className: 'form-range', min: 0, max: highest, 'aria-label': 'Highest volume',
    oninput: () => {
      const value = Number(slider.value);
      shown.textContent = describe(value);
      set(entry, 'volumeLimit', value >= highest ? undefined : value);
    },
  });
  slider.value = String(current);
  const row = field('Highest volume: ', slider);
  row.firstChild.appendChild(shown);
  return row;
}

const startVolume = entry => input(entry, 'defaultVolume', { label: 'Start volume', type: 'number', min: 0, max: 100, placeholder: 'Start volume' });

const homeKitName = (entry, required) => input(entry, 'name', { label: 'Name in HomeKit', placeholder: 'Name in HomeKit', required });

/* What the receiver has */

const dataOf = receiver => answers.get(receiver)?.data;

const tellsInputs = receiver => !!dataOf(receiver)?.zones.length;

const zonesOf = receiver => isSpeaker(receiver) ? [1] : dataOf(receiver)?.allZones ? dataOf(receiver).zones.map(({ zone }) => zone) : [1, 2, 3];

/** The inputs of a zone, or a standard list if the receiver does not tell them. */
function inputsOf(receiver, zone) {
  if (tellsInputs(receiver)) {
    const { zones } = dataOf(receiver);
    /* Some receivers only have codes, no names */
    return (zones.find(entry => entry.zone === zone && entry.inputs.length) ?? zones[0]).inputs.map(option => option.name === option.inputID
      ? { ...option, name: COMMON_INPUTS[option.inputID] ?? OTHER_INPUTS[option.inputID] ?? option.name } : option);
  }
  const standard = (list, hidden) => Object.entries(list).map(([inputID, name]) => ({ inputID, name, hidden }));
  return [...standard(COMMON_INPUTS, false), ...standard(OTHER_INPUTS, true)];
}

/** The code that this receiver uses for a saved input. Models from 2022 on call GAME "GAME1", but still accept GAME. */
function codeOnReceiver(options, { inputID }) {
  const code = String(inputID).replace(/\s/g, '');
  const offers = wanted => options.some(option => option.inputID === wanted);
  return code === 'GAME' && !offers('GAME') && offers('GAME1') ? 'GAME1' : code;
}

const inputLabel = ({ inputID, name }) => name.replace(/\s/g, '').toUpperCase() === inputID ? name : `${name} (${inputID})`;

/** Two accessories of a list with the same name would be one accessory in HomeKit. */
function freeName(entries, name) {
  let free = name;
  for (let number = 2; entries.some(entry => entry.name === free); number++) {
    free = `${name} ${number}`;
  }
  return free;
}

/** Start with the first zone that has no accessory of this kind yet. */
function inFreeZone(receiver, entries, name) {
  const zone = zonesOf(receiver).find(option => !entries.some(entry => zoneOf(entry) === option)) ?? 1;
  return zone > 1 ? { name: freeName(entries, `${name} Zone ${zone}`), zone } : { name: freeName(entries, name) };
}

/** Choose a zone, if the receiver has more than one. */
function zoneSelect(receiver, entry, redraw) {
  const zones = zonesOf(receiver);
  if (zones.length === 1 && zoneOf(entry) === zones[0]) {
    return undefined;
  }
  return dropdown('Zone', zones.map(zone => [String(zone), ZONES[zone] ?? `Zone ${zone}`]), String(zoneOf(entry)), value => {
    set(entry, 'zone', value === '1' ? undefined : Number(value));
    redraw();
  });
}

function zoneField(receiver, entry, redraw) {
  const select = zoneSelect(receiver, entry, redraw);
  return select && field('Zone', select);
}

/** Choose an input of the receiver, or type another code. */
function inputSelect(receiver, entry, key, { label, empty, required = false, onchoice }, redraw) {
  const other = 'another code';
  const current = String(entry[key] ?? '');
  const inputs = inputsOf(receiver, zoneOf(entry));
  const visible = inputs.filter(({ hidden, inputID }) => !hidden || inputID === current);
  const rest = inputs.filter(option => !visible.includes(option));
  const select = dropdown(label, [['', empty], ...visible.map(option => [option.inputID, inputLabel(option)])], current, value => {
    if (value === other) {
      const text = input(entry, key, { label, required, placeholder: 'Code, like MPLAY', id: select.id });
      select.replaceWith(text);
      text.focus();
      check();
      return;
    }
    onchoice?.(inputs.find(({ inputID }) => inputID === value));
    set(entry, key, value);
    redraw();
  }, { required });
  if (rest.length) {
    select.appendChild(h('optgroup', { label: tellsInputs(receiver) ? 'Hidden on the receiver' : 'Other models' },
      rest.map(option => h('option', { value: option.inputID }, inputLabel(option)))));
  }
  select.appendChild(h('option', { value: other }, 'Another code…'));
  return select;
}

/* What can be chosen for a receiver */

/**
 * One tick box, with its accessories below it.
 * `mine` selects the entries of the list, as switches for power and for inputs share one list.
 */
function choice(receiver, redraw, { label, explanation, key, mine = () => true, create, draw, more }) {
  const all = () => listOf(receiver, key);
  const entries = all().filter(mine);
  const change = list => {
    set(receiver, key, list.length ? list : undefined);
    redraw();
  };
  const remove = entry => change(all().filter(other => other !== entry));

  return h('div', { className: 'choice' },
    checkbox(label, entries.length > 0, on => {
      const memory = removed.get(receiver) ?? {};
      removed.set(receiver, memory);
      if (on) {
        change([...all(), ...(memory[label] ?? [create()])]);
      } else {
        memory[label] = entries;
        change(all().filter(entry => !mine(entry)));
      }
    }, explanation),
    entries.map(entry => draw(entry, () => remove(entry), entries.length > 1)),
    entries.length && more ? h('div', { className: 'indent mt-1' }, addButton(more, () => change([...all(), create()]))) : undefined);
}

function item(remove, removable, ...content) {
  return h('div', { className: 'item' }, content,
    removable ? h('div', { className: 'mt-2' }, button('Remove', remove, 'btn-danger')) : undefined);
}

/** Tick the inputs of a television. */
function inputList(receiver, entry, redraw) {
  const inputs = listOf(entry, 'inputs').map(value => value && typeof value === 'object' ? value : { inputID: value });
  if (inputs.length) {
    entry.inputs = inputs;
  }
  const options = inputsOf(receiver, zoneOf(entry));
  const change = list => {
    set(entry, 'inputs', list);
    redraw();
  };
  /* HomeKit remembers inputs by number. Without one it is the position, so set it before the list changes. */
  const keepNumbers = () => inputs.forEach((source, index) => {
    source.identifier ??= index;
  });
  const remove = source => {
    keepNumbers();
    /* With its name and number, for when it is ticked again */
    removed.set(entry, { ...removed.get(entry), [codeOnReceiver(options, source)]: source });
    change(inputs.filter(other => other !== source));
  };
  const add = source => {
    keepNumbers();
    const before = removed.get(entry) ?? {};
    /* New numbers start at 1, because the Home app shows an input with number 0 as the last one */
    const numbers = [...inputs, ...Object.values(before)].map(({ identifier }) => Number(identifier) || 0);
    change([...inputs, before[source.inputID] ?? { ...source, identifier: Math.max(0, ...numbers) + 1 }]);
  };

  const matched = new Set();
  const rows = options.map(option => {
    const free = inputs.filter(other => !matched.has(other));
    const source = free.find(other => String(other.inputID).replace(/\s/g, '') === option.inputID)
      ?? free.find(other => codeOnReceiver(options, other) === option.inputID);
    matched.add(source);
    return { shown: !option.hidden || !!source, row: h('div', { className: 'row-fields' },
      checkbox(inputLabel(option), !!source, on => on ? add({ inputID: option.inputID, name: option.name }) : remove(source)),
      source ? [homeKitName(source), startVolume(source)] : undefined) };
  });
  /* Inputs in the config that the receiver does not tell, for example because of another code */
  const others = inputs.filter(source => !matched.has(source)).map(source => h('div', { className: 'row-fields' },
    input(source, 'inputID', { label: 'Input', required: true, placeholder: 'Code, like MPLAY' }),
    homeKitName(source), startVolume(source), removeButton('Remove input', () => remove(source))));
  const hidden = rows.filter(({ shown }) => !shown).map(({ row }) => row);

  return [
    h('div', { className: 'mt-2' }, 'Inputs'),
    h('div', { className: 'inputs' }, rows.filter(({ shown }) => shown).map(({ row }) => row), others),
    hidden.length ? h('details', {}, h('summary', {}, tellsInputs(receiver) ? 'Hidden on the receiver' : 'Inputs of other models'),
      h('div', { className: 'inputs' }, hidden)) : undefined,
    h('div', { className: 'mt-1' }, addButton('Add an input with another code', () => add({}))),
  ];
}

function newTelevision(receiver) {
  const entry = inFreeZone(receiver, listOf(receiver, 'devices'), receiver.name || DEFAULT_NAME);
  const inputs = tellsInputs(receiver)
    ? inputsOf(receiver, zoneOf(entry)).filter(({ inputID, hidden }) => !hidden && !NOT_PRESELECTED.includes(inputID)) : [];
  return { ...entry, inputs: inputs.map(({ inputID, name }, index) => ({ inputID, name, identifier: index + 1 })) };
}

/** What a HEOS switch does */
function favoriteSelect(receiver, entry, redraw) {
  const favorites = dataOf(receiver)?.favorites ?? [];
  return favorites.length
    ? dropdown('HEOS Favorite', [['', 'Play and pause'], ...favorites.map((title, index) => [String(index + 1), `Start ${title}`])],
      String(entry.favorite ?? ''), value => {
        suggestName(entry, favorites[Number(value) - 1] ?? 'HEOS Music');
        set(entry, 'favorite', value ? Number(value) : undefined);
        redraw();
      })
    : input(entry, 'favorite', { label: 'HEOS Favorite', type: 'number', min: 1, placeholder: 'Favorite number, or empty' });
}

function newHeosSwitch(switches) {
  const entry = {};
  suggestName(entry, freeName(switches, 'HEOS Music'));
  return entry;
}

function heosChoice(receiver, redraw) {
  const switches = listOf(receiver, 'heosControl');
  const enabled = isTrue(receiver.heos) || switches.length > 0;
  if (dataOf(receiver)?.heos === false && !enabled) {
    return undefined;
  }
  const change = list => {
    /* HEOS stays on without switches */
    receiver.heos = true;
    set(receiver, 'heosControl', list.length ? list : undefined);
    redraw();
  };

  return h('div', { className: 'choice' },
    checkbox('HEOS', enabled, on => {
      if (on) {
        set(receiver, 'heos', true);
      } else {
        delete receiver.heosControl;
        set(receiver, 'heos', undefined);
      }
      redraw();
    }, 'Changes show up right away, and the remote controls HEOS music.'),
    switches.map(entry => h('div', { className: 'indent mt-1 row-fields' }, favoriteSelect(receiver, entry, redraw), homeKitName(entry, true),
      removeButton('Remove switch', () => change(switches.filter(other => other !== entry))))),
    enabled ? h('div', { className: 'indent mt-1' }, addButton('Add HEOS music switch',
      () => change([...switches, newHeosSwitch(switches)]))) : undefined);
}

/* Quick Select */
/** Tick the Quick Select buttons to show. Receivers do not tell which ones they have. */
function quickSelectChoice(receiver, redraw) {
  const buttons = listOf(receiver, 'quickSelect');
  const change = list => {
    set(receiver, 'quickSelect', list.length ? list : undefined);
    redraw();
  };
  const rows = zonesOf(receiver).flatMap(zone => [1, 2, 3, 4, 5].map(number => {
    const label = `Quick Select ${number}${zone === 1 ? '' : `, ${ZONES[zone].toLowerCase()}`}`;
    const entries = buttons.filter(entry => zoneOf(entry) === zone && Number(entry.number) === number);
    const add = () => {
      const zoneName = zone === 1 ? '' : ` ${ZONES[zone]}`;
      const name = freeName(buttons, `${receiver.name || DEFAULT_NAME}${zoneName} Quick Select ${number}`);
      change([...buttons, ...(removed.get(receiver)?.[label] ?? [{ name, number, ...(zone === 1 ? {} : { zone }) }])]);
    };
    const remove = () => {
      /* With their names, for when they are ticked again */
      removed.set(receiver, { ...removed.get(receiver), [label]: entries });
      change(buttons.filter(entry => !entries.includes(entry)));
    };
    return { shown: zone === 1 || entries.length > 0, row: h('div', { className: 'row-fields' },
      checkbox(label, entries.length > 0, on => on ? add() : remove()), entries.map(entry => homeKitName(entry, true))) };
  }));
  const others = rows.filter(({ shown }) => !shown).map(({ row }) => row);

  return h('div', { className: 'choice' }, h('div', {}, 'Quick Select buttons'),
    hint('Loads the input, volume and sound mode that you saved under that button of the receiver. Marantz calls it Smart Select.'),
    h('div', { className: 'inputs' }, rows.filter(({ shown }) => shown).map(({ row }) => row)),
    others.length ? h('details', {}, h('summary', {}, 'Quick Select in other zones'), h('div', { className: 'inputs' }, others)) : undefined);
}

/* Sound modes */
/** Receivers with the list of sound modes open, also without a chosen one */
const choosingModes = new WeakSet();

/** Tick the sound modes that get a button. */
function soundModeChoice(receiver, redraw) {
  const entries = listOf(receiver, 'soundModes');
  const modeOf = entry => String(entry.mode ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  const memory = removed.get(receiver) ?? {};
  removed.set(receiver, memory);
  const change = list => {
    set(receiver, 'soundModes', list.length ? list : undefined);
    redraw();
  };
  const remove = entry => {
    /* With its name, for when it is ticked again */
    memory[`sound ${modeOf(entry)}`] = entry;
    change(entries.filter(other => other !== entry));
  };
  const extraRow = entry => h('div', { className: 'row-fields' }, h('span', {}, modeOf(entry) || 'No mode'), homeKitName(entry, true),
    removeButton('Remove button', () => remove(entry)));
  const matched = new Set();
  const rows = modes => Object.entries(modes).map(([mode, label]) => {
    const entry = entries.find(other => modeOf(other) === mode);
    matched.add(entry);
    return { chosen: !!entry, row: h('div', { className: 'row-fields' }, checkbox(label, !!entry, on => on
      ? change([...entries, memory[`sound ${mode}`] ?? { name: freeName(entries, `${label} Sound`), mode }])
      : remove(entry)), entry ? homeKitName(entry, true) : undefined) };
  });
  const common = rows(COMMON_SOUND_MODES);
  const others = rows(OTHER_SOUND_MODES);
  /* Written by hand: a second button for the same mode, or a mode that does not exist */
  const rest = entries.filter(entry => !matched.has(entry));
  const enabled = entries.length > 0 || choosingModes.has(receiver);

  return h('div', { className: 'choice' },
    checkbox('Sound mode buttons', enabled, on => {
      if (on) {
        choosingModes.add(receiver);
        change(memory.soundModes ?? []);
      } else {
        choosingModes.delete(receiver);
        memory.soundModes = entries;
        change([]);
      }
    }, 'A switch for each sound mode you choose, like Movie or Stereo. They go off by themselves.'),
    enabled ? h('div', { className: 'indent' },
      hint('Not every receiver has all modes.'),
      h('div', { className: 'inputs' }, [...common, ...others.filter(({ chosen }) => chosen)].map(({ row }) => row), rest.map(extraRow)),
      h('details', {}, h('summary', {}, 'More sound modes'),
        h('div', { className: 'inputs' }, others.filter(({ chosen }) => !chosen).map(({ row }) => row)))) : undefined);
}

/* Sleep timer */
const SLEEP_TIMER_TYPES = [['fan', 'Fan'], ['bulb', 'Light bulb']];

function sleepTimerChoice(receiver, redraw, name) {
  return choice(receiver, redraw, {
    label: 'Sleep timer', explanation: 'A slider that switches the receiver off after 1 to 100 minutes. 30% is 30 minutes, and off cancels it. '
      + 'It shows what you chose last in HomeKit. To see the real timer of the receiver, choose Telnet at Connection.',
    key: 'sleepTimer', create: () => inFreeZone(receiver, listOf(receiver, 'sleepTimer'), `${name} Sleep Timer`), more: 'Add sleep timer',
    draw: (entry, remove, removable) => item(remove, removable, h('div', { className: 'fields' },
      field('Name', input(entry, 'name', { label: 'Name', required: true })), zoneField(receiver, entry, redraw),
      field('Show as', dropdown('Show as', SLEEP_TIMER_TYPES, String(entry.controlType ?? 'fan').toLowerCase(),
        value => set(entry, 'controlType', value === 'fan' ? undefined : value)),
      'As a light bulb, "turn off all lights" also cancels the timer.'))),
  });
}

/* Dynamic Volume */
const STRENGTHS = [['light', 'Light'], ['medium', 'Medium'], ['heavy', 'Heavy']];

function dynamicVolumeChoice(receiver, redraw, name) {
  return choice(receiver, redraw, {
    label: 'Dynamic Volume switch', explanation: 'On softens loud peaks, for example at night. For receivers with Audyssey from 2012 on. '
      + 'With HTTP, the switch shows what was last chosen in HomeKit. To see the real state, choose Telnet as the port of this receiver.',
    key: 'dynamicVolume', create: () => ({ name: `${name} Dynamic Volume` }),
    draw: (entry, remove, removable) => item(remove, removable, h('div', { className: 'fields' },
      field('Name', input(entry, 'name', { label: 'Name', required: true })),
      field('Strength', dropdown('Strength', STRENGTHS, String(entry.strength ?? 'medium').toLowerCase(),
        value => set(entry, 'strength', value === 'medium' ? undefined : value))))),
  });
}

/* All Zone Stereo */

function drawChoices(receiver, redraw) {
  const speaker = isSpeaker(receiver);
  const name = receiver.name || (speaker ? DEFAULT_SPEAKER_NAME : DEFAULT_NAME);
  const nameField = entry => field('Name', input(entry, 'name', { label: 'Name', required: true }));
  const startInput = (entry, key) => field('Input when switched on',
    inputSelect(receiver, entry, key, { label: 'Input when switched on', empty: 'Last used' }, redraw));
  const freeZone = zonesOf(receiver).some(zone => !listOf(receiver, 'devices').some(entry => zoneOf(entry) === zone));

  const volumeControl = choice(receiver, redraw, {
    label: 'Volume control', explanation: 'A light bulb or fan that sets the volume, also with Siri.', key: 'volumeControl',
    create: () => ({ ...inFreeZone(receiver, listOf(receiver, 'volumeControl'), `${name} Volume`), volumeLimit: 60 }), more: 'Add volume control',
    draw: (entry, remove, removable) => item(remove, removable, h('div', { className: 'fields' },
      nameField(entry), speaker ? undefined : zoneField(receiver, entry, redraw),
      field('Show as', dropdown('Show as', VOLUME_TYPES, String(entry.controlType ?? 'bulb').toLowerCase(),
        value => set(entry, 'controlType', value === 'bulb' ? undefined : value))),
      volumeSlider(entry, speaker ? MAX_SPEAKER_VOLUME : MAX_VOLUME))),
  });
  if (speaker) {
    return [
      choice(receiver, redraw, {
        label: 'Music switches', key: 'heosControl',
        explanation: 'A switch that plays and pauses the music, or starts a station from your HEOS Favorites.',
        create: () => newHeosSwitch(listOf(receiver, 'heosControl')), more: 'Add HEOS music switch',
        draw: (entry, remove) => h('div', { className: 'indent mt-1 row-fields' },
          favoriteSelect(receiver, entry, redraw), homeKitName(entry, true), removeButton('Remove switch', remove)),
      }),
      volumeControl,
    ];
  }

  return [
    choice(receiver, redraw, {
      label: 'TV with remote', explanation: 'Power, inputs, volume and the remote in one tile. Add it separately in the Home app.', key: 'devices',
      create: () => newTelevision(receiver), more: freeZone ? 'Add TV for another zone' : undefined,
      draw: (entry, remove, removable) => item(remove, removable,
        h('div', { className: 'fields' }, nameField(entry), zoneField(receiver, entry, redraw), startInput(entry, 'defaultInputID')),
        inputList(receiver, entry, redraw),
        h('div', { className: 'mt-2' }, checkbox('Open the settings menu with the ⓘ button', entry.switchInfoMenu === true,
          on => set(entry, 'switchInfoMenu', on), 'Swaps the info and menu buttons of the remote.'))),
    }),
    volumeControl,
    choice(receiver, redraw, {
      label: 'Power switch', explanation: 'On if the receiver is on, with any input.', key: 'switches', mine: isPower,
      create: () => ({ ...inFreeZone(receiver, listOf(receiver, 'switches').filter(isPower), `${name} Power`), pollAllInput: true }),
      more: 'Add power switch',
      draw: (entry, remove, removable) => item(remove, removable, h('div', { className: 'fields' },
        nameField(entry), zoneField(receiver, entry, redraw), startInput(entry, 'inputID'), field('Start volume', startVolume(entry)))),
    }),
    choice(receiver, redraw, {
      label: 'Volume buttons', explanation: 'Two switches, up and down, for automations with a button or remote. They go off by themselves.',
      key: 'volumeButtons', create: () => inFreeZone(receiver, listOf(receiver, 'volumeButtons'), `${name} Volume`), more: 'Add volume buttons',
      draw: (entry, remove, removable) => item(remove, removable, h('div', { className: 'fields' },
        field('Name', input(entry, 'name', { label: 'Name', required: true }), '"Up" and "Down" are added to it.'), zoneField(receiver, entry, redraw),
        field('Steps for one press', input(entry, 'step', { label: 'Steps for one press', type: 'number', min: 1, max: 10, placeholder: '2' }),
          '1 to 10. In the main zone, a step is usually 0.5.'))),
    }),
    choice(receiver, redraw, {
      label: 'Input switches', explanation: 'A switch for each input you choose.', key: 'switches', mine: entry => !isPower(entry),
      create: () => ({}), more: 'Add input switch',
      draw: (entry, remove) => h('div', { className: 'indent mt-1' }, h('div', { className: 'row-fields' },
        inputSelect(receiver, entry, 'inputID', {
          label: 'Input', empty: 'Choose an input', required: true,
          onchoice: option => option && suggestName(entry, freeName(listOf(receiver, 'switches').filter(other => other !== entry), option.name)),
        }, redraw),
        homeKitName(entry, true), startVolume(entry), zoneSelect(receiver, entry, redraw), removeButton('Remove switch', remove)),
      checkbox('Do not switch the receiver on or off', isTrue(entry.keepPower), on => set(entry, 'keepPower', on || undefined),
        'Only selects the input, also in standby for HDMI pass-through. Experimental, see the README.')),
    }),
    choice(receiver, redraw, {
      label: 'Subwoofer switch', explanation: 'Off turns the subwoofer down to -12 dB, for example at night. That is quieter, not silent.',
      key: 'subwooferControl', create: () => ({ name: `${name} Subwoofer` }),
      draw: (entry, remove, removable) => item(remove, removable, h('div', { className: 'fields' },
        nameField(entry),
        field('Normal level in dB', input(entry, 'normalLevel', {
          label: 'Normal level in dB', type: 'number', min: -11.5, max: 12, step: 0.5, placeholder: '0',
        }), 'Only used if the receiver does not tell which level it had.'))),
    }),
    heosChoice(receiver, redraw),
    /* Quick Select */
    quickSelectChoice(receiver, redraw),
    /* Sound modes */
    soundModeChoice(receiver, redraw),
    /* Sleep timer */
    sleepTimerChoice(receiver, redraw, name),
    /* Dynamic Volume */
    dynamicVolumeChoice(receiver, redraw, name),
    /* All Zone Stereo */
    zonesOf(receiver).length > 1 || listOf(receiver, 'allZoneStereo').length ? choice(receiver, redraw, {
      label: 'Same music in all zones', key: 'allZoneStereo', create: () => ({ name: `${name} All Zones` }),
      explanation: 'A switch for All Zone Stereo: zones that are on play what the main zone plays. The plugin does not switch on other zones. '
        + 'Through HTTP, the switch shows what you last chose in HomeKit. For the real state, choose Telnet as the port.',
      draw: (entry, remove, removable) => item(remove, removable, h('div', { className: 'fields' }, nameField(entry))),
    }) : undefined,
  ];
}

/** The network can not tell for sure, or something else than the config. Only the user knows. */
function askType(receiver, { kind, model }, changeType) {
  const name = model ?? 'the device at this address';
  const texts = {
    unsure: `Only HEOS answers on ${name}. Is it a HEOS speaker, or a receiver that is in standby?`,
    speaker: `It looks like ${name} is a HEOS speaker, not a receiver.`,
    receiver: `It looks like ${name} is a receiver, not a HEOS speaker.`,
  };
  return [h('div', { className: 'mb-1' }, texts[kind]),
    h('div', { className: 'row-fields' }, TYPES.filter(([type]) => kind === 'unsure' || isSpeaker(receiver) !== (type === 'heos'))
      .map(([type, text]) => button(type === 'heos' ? text : 'Receiver', () => changeType(type), 'btn-primary'))),
    ...(kind === 'receiver' ? [] : [hint('A speaker has a volume control and music switches, but no TV, power or inputs.')])];
}

/** What is known about the connection. */
function describeAnswer(receiver, connect, changeType) {
  const { loading, error, data } = answers.get(receiver) ?? {};
  if (loading) {
    return [hint(isSpeaker(receiver) ? 'Reading the speaker…' : 'Reading the receiver…')];
  }
  if (error) {
    return [h('div', { className: 'text-danger' }, error), hint(`You can still choose everything below${isSpeaker(receiver) ? '' : ', from a standard list'}.`),
      button('Try again', connect, 'btn-link p-0')];
  }
  if (data) {
    if (adviseType(receiver, data.kind) === 'ask') {
      return askType(receiver, data, changeType);
    }
    if (isSpeaker(receiver)) {
      return [h('div', {}, h('span', { className: 'text-success' }, '✓ '), `${data.model ?? 'Found'}, HEOS speaker`)];
    }
    if (data.kind !== 'receiver') {
      return [h('div', { className: 'text-danger' }, `Only HEOS answers on ${data.model ?? 'this address'}, not the receiver itself.`),
        hint('It can be in standby. You can still choose everything below, from a standard list.'), button('Try again', connect, 'btn-link p-0')];
    }
    const details = [data.model ?? 'Receiver found', data.control, data.zones.length > 1 ? `${data.zones.length} zones` : '', data.heos ? 'HEOS' : ''];
    return [h('div', {}, h('span', { className: 'text-success' }, '✓ '), details.filter(Boolean).join(', ')),
      ...(tellsInputs(receiver) ? [] : [hint('This receiver does not tell which inputs it has, so you see a standard list.')])];
  }
  return [];
}

/** The receivers on the network. Typing an address is always possible. */
function describeFound(receiver, choose) {
  if (!found?.length) {
    return receiver.host ? [] : [hint(found
      ? 'No receiver or HEOS speaker was found on the network. Type its hostname or IP address below.'
      : 'Searching the network for receivers and HEOS speakers…')];
  }
  const current = found.find(({ host, ip }) => host === receiver.host || ip === receiver.host || ip === dataOf(receiver)?.ip);
  const text = ({ host, ip, model, speaker }) => `${model ?? 'Receiver'}${speaker ? ', HEOS speaker' : ''} (${host === ip ? ip : `${host}, ${ip}`})`;
  return [field('Found on your network', dropdown('Found on your network',
    [['', current || !receiver.host ? 'Choose a receiver or speaker' : 'Another address'], ...found.map(option => [option.ip, text(option)])],
    current?.ip ?? '', value => choose(found.find(({ ip }) => ip === value))))];
}

/** Draw a card again, with the cursor where it was. */
function keepPlace(card, draw) {
  const active = card.contains(document.activeElement) ? document.activeElement : undefined;
  const label = active?.getAttribute('aria-label');
  const alike = () => [...card.querySelectorAll('input, select')].filter(element => element.getAttribute('aria-label') === label);
  const index = label ? alike().indexOf(active) : -1;
  const range = active?.type === 'text' ? [active.selectionStart, active.selectionEnd] : undefined;
  const isOpen = [...card.querySelectorAll('details')].filter(({ open }) => open).map(details => details.firstChild.textContent);

  draw();

  card.querySelectorAll('details').forEach(details => {
    details.open = isOpen.includes(details.firstChild.textContent);
  });
  const next = index >= 0 ? alike()[index] : undefined;
  next?.focus({ preventScroll: true });
  if (range && next?.type === 'text') {
    next.setSelectionRange(...range);
  }
}

function receiverCard(receiver, remove) {
  const card = h('div', { className: 'receiver' });
  const status = h('div', { className: 'status' });

  const changeType = type => {
    autoTyped.delete(receiver);
    setType(receiver, type);
    save();
    cards.get(receiver)?.();
  };

  const connect = async () => {
    const host = String(receiver.host ?? '').trim();
    const answer = { loading: true };
    answers.set(receiver, host ? answer : {});
    /* Only this line, as the user may just be clicking on something else in the card */
    status.replaceChildren(...describeAnswer(receiver, connect, changeType));
    if (!host) {
      return;
    }
    const result = await homebridge.request('/options', { host })
      .then(data => ({ data }), error => ({ error: error?.message || 'The device could not be read.' }));
    /* Another address may have been filled in, or the receiver removed */
    if (answers.get(receiver) !== answer) {
      return;
    }
    answers.set(receiver, result);
    if (result.data) {
      if (autoTyped.delete(receiver)) {
        setType(receiver, undefined);
        save();
      }
      if (adviseType(receiver, result.data.kind) === 'speaker') {
        setType(receiver, 'heos');
        autoTyped.add(receiver);
        save();
      }
    }
    if (result.data?.model && autoNamed.has(receiver)) {
      suggestName(receiver, result.data.model);
      save();
    }
    cards.get(receiver)?.();
  };

  const choose = option => {
    if (option) {
      set(receiver, 'host', option.host);
      cards.get(receiver)?.();
      connect();
    }
  };

  function redraw() {
    keepPlace(card, () => {
      const control = dataOf(receiver)?.control;
      const speaker = isSpeaker(receiver);
      status.replaceChildren(...describeAnswer(receiver, connect, changeType));
      card.replaceChildren(
        h('div', { className: 'mb-2' }, describeFound(receiver, choose)),
        h('div', { className: 'fields' },
          field('Hostname or IP address', input(receiver, 'host', {
            label: 'Hostname or IP address', required: true, placeholder: 'denon-avr-x1400h.local',
            /* Not at once: this is also the start of a click on something else, which must not move away */
            onchange: () => window.setTimeout(connect, 300),
          })),
          field('Name', input(receiver, 'name', { label: 'Receiver', placeholder: speaker ? DEFAULT_SPEAKER_NAME : DEFAULT_NAME }))),
        status,
        h('div', { className: 'mt-3' }, h('strong', {}, 'Show in HomeKit')),
        ...drawChoices(receiver, redraw).filter(Boolean),
        h('details', {}, h('summary', {}, 'Connection'),
          speaker ? undefined : field('Control through', dropdown('Control through',
            PORTS.map(([value, text]) => [value, value === 'auto' && control ? `${text} (now ${control})` : text]),
            String(receiver.port ?? 'auto').toLowerCase(), value => set(receiver, 'port', value === 'auto' ? undefined : value)),
          'Automatic is right for most receivers.'),
          field('Kind of device', dropdown('Kind of device', TYPES, String(receiver.type ?? 'receiver').toLowerCase(), changeType),
            'A HEOS speaker has no TV, power or inputs. What you chose for those is removed.')),
        h('div', { className: 'mt-3 text-end' }, button(speaker ? 'Remove speaker' : 'Remove receiver', remove, 'btn-danger')));
    });
    check();
  }

  cards.set(receiver, redraw);
  redraw();
  if (receiver.host && !answers.has(receiver)) {
    connect();
  }
  return card;
}

function generalSettings() {
  return h('details', { className: 'mb-3' }, h('summary', {}, 'General settings'),
    h('div', { className: 'fields mt-2' },
      field('Name in the log', input(config, 'name', { label: 'Name in the log', placeholder: 'Denon AVR' })),
      field('Seconds between updates', input(config, 'pollInterval', {
        label: 'Seconds between updates', type: 'number', min: 1, step: 'any', placeholder: '3',
      }))),
    h('div', { className: 'mt-2' },
      checkbox('Show debug messages in the normal log', config.debugToInfo === true, on => set(config, 'debugToInfo', on),
        'To look for a problem without the debug mode of Homebridge.'),
      checkbox('Extended debug messages', config.debugTrace === true, on => set(config, 'debugTrace', on), 'Adds every step of the plugin.')));
}

function draw() {
  const { receivers } = config;
  const add = () => {
    const receiver = { name: DEFAULT_NAME, host: '' };
    autoNamed.add(receiver);
    receivers.push(receiver);
    save();
    draw();
  };
  cards.clear();
  document.getElementById('settings').replaceChildren(
    receivers.length ? h('p', { className: 'hint' },
      'You can change the address of a receiver at any time. HomeKit sees an accessory with another name as a new one.')
      : h('p', {}, 'Add your receiver or HEOS speaker, then choose what you want to see in HomeKit.'),
    ...receivers.map(receiver => receiverCard(receiver, () => {
      receivers.splice(receivers.indexOf(receiver), 1);
      save();
      draw();
    })),
    h('div', { className: 'mb-3' }, button(receivers.length ? '+ Add another receiver' : '+ Add receiver', add, 'btn-primary')),
    generalSettings(),
    ...(blocks.length > 1 ? [hint('Your config has this plugin more than once. The others can be changed in the JSON config.')] : []));
  check();
}

async function start() {
  blocks = await homebridge.getPluginConfig();
  const saved = blocks[0];
  config = convertConfig(saved ?? { name: 'Denon AVR' });
  draw();
  if (saved) {
    save();
  }
  found = await homebridge.request('/receivers').catch(() => []);
  cards.forEach(redraw => redraw());
}

start().catch(error => homebridge.toast.error(error.message));
