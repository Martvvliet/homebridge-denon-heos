/*
 * The settings screen: add a receiver once, then choose what it shows in HomeKit.
 */
import { convertConfig } from './convert.js';

const homebridge = window.homebridge;

const INPUTS = {
  'SAT/CBL': 'Cable or satellite', 'CBL/SAT': 'Cable or satellite (other models)', 'MPLAY': 'Media Player', 'BD': 'Blu-ray', 'DVD': 'DVD',
  'GAME': 'Game', 'GAME1': 'Game 1 (models from 2022)', 'GAME2': 'Game 2', 'TV': 'TV Audio', 'AUX1': 'AUX 1', 'CD': 'CD', 'TUNER': 'Tuner',
  'NET': 'Network and HEOS', 'NET/USB': 'Network and USB', 'USB/IPOD': 'USB', 'SPOTIFY': 'Spotify', 'IRADIO': 'Internet radio', 'SERVER': 'Media server',
  'FAVORITES': 'Favorites', 'NETWORK': 'Network', 'IPOD': 'iPod', 'DOCK': 'Dock', 'RHAPSODY': 'Rhapsody', 'PANDORA': 'Pandora', 'LASTFM': 'Last.fm',
  'IRP': 'Internet radio (IRP)',
};
const ZONES = { 1: 'Main zone', 2: 'Zone 2', 3: 'Zone 3' };
const PORTS = { auto: 'Automatic', 80: 'HTTP, port 80 (before 2016)', 8080: 'HTTP, port 8080 (from 2016)', telnet: 'Telnet' };
const VOLUME_TYPES = { bulb: 'Light bulb', fan: 'Fan', speaker: 'Speaker (not in the Home app)' };

let blocks = [];
let config = {};
let fieldCount = 0;
const knownKeys = new Set();

const isTrue = value => String(value).trim().toLowerCase() === 'true' || value === 1;
const isPower = entry => isTrue(entry.pollAllInput);

/** Saving is only possible if everything that is required is filled in. */
function check() {
  const fields = [...document.querySelectorAll('#settings input')];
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

/* Building the page. Texts of the user are only ever set as text or value, never as HTML. */

function h(tag, properties = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(properties)) {
    if (key.startsWith('on')) {
      element.addEventListener(key.slice(2), value);
    } else if (key in element && key !== 'list') {
      element[key] = value;
    } else {
      element.setAttribute(key, value);
    }
  }
  element.append(...children.flat().filter(child => child !== undefined));
  return element;
}

const button = (text, onclick, style = 'btn-secondary') => h('button', { type: 'button', className: `btn btn-sm ${style} m-0`, onclick }, text);

const addButton = (text, onclick) => button(`+ ${text}`, onclick, 'btn-link p-0');

const removeButton = (label, onclick) => h('button', {
  type: 'button', className: 'btn btn-sm btn-danger m-0', title: label, 'aria-label': label, onclick,
}, '✕');

function set(entry, key, value) {
  if (value === '' || value === undefined) {
    delete entry[key];
  } else {
    entry[key] = value;
  }
  save();
}

function input(entry, key, { label, type = 'text', required = false, ...properties }) {
  const element = h('input', {
    className: 'form-control', type, value: entry[key] ?? '', 'aria-label': label, required, autocomplete: 'off', ...properties,
    oninput: () => {
      set(entry, key, type === 'number' ? (element.value === '' ? undefined : Number(element.value)) : element.value);
    },
  });
  return element;
}

function select(entry, key, options, fallback, label) {
  const current = String(entry[key] ?? fallback).toLowerCase();
  /* A number would be sorted before "auto" in an object, so the fallback is put first */
  const values = [String(fallback), ...Object.keys(options).filter(value => value !== String(fallback))];
  /* Keep a value that somebody wrote in the JSON config */
  if (!values.includes(current)) {
    values.push(current);
  }
  return h('select', { className: 'form-select', 'aria-label': label, onchange: event => {
    const { value } = event.target;
    set(entry, key, value === String(fallback) ? undefined : key === 'zone' ? Number(value) : value);
  } }, values.map(value => h('option', { value, selected: value === current }, options[value] ?? value)));
}

function field(label, element, hint) {
  element.id = `field${++fieldCount}`;
  return h('div', {}, h('label', { htmlFor: element.id }, label), element, hint ? h('div', { className: 'hint' }, hint) : undefined);
}

function tick(label, hint, checked, onchange) {
  const element = h('input', {
    type: 'checkbox', className: 'form-check-input', id: `field${++fieldCount}`, checked, onchange: () => onchange(element.checked),
  });
  return h('div', { className: 'form-check' }, element, h('label', { className: 'form-check-label', htmlFor: element.id },
    label, h('div', { className: 'hint' }, hint)));
}

const zone = entry => select(entry, 'zone', ZONES, 1, 'Zone');
const defaultVolume = entry => input(entry, 'defaultVolume', { label: 'Start volume', type: 'number', min: 0, max: 100, placeholder: 'Start volume' });
const inputCode = (entry, key, properties) => input(entry, key, { label: 'Input', list: 'inputs', placeholder: 'Input, like MPLAY', ...properties });

/** Names above the columns of a list, as a filled in field does not show what it is. */
const columns = (...names) => h('div', { className: 'row-fields hint columns' }, names.map(name => h('span', {}, name)));

/* What can be chosen for a receiver */

/** Entries that were switched off by mistake come back as they were. */
const removed = new WeakMap();

/**
 * One tick box, with its accessories below it.
 * `mine` selects the entries of the list, as switches for power and for inputs share one list.
 */
function choice(receiver, redraw, { label, hint, key, mine = () => true, create, draw, more, heading }) {
  const all = () => Array.isArray(receiver[key]) ? receiver[key] : [];
  const entries = all().filter(mine);
  const change = list => {
    set(receiver, key, list.length ? list : undefined);
    redraw();
  };
  const remove = entry => change(all().filter(other => other !== entry));

  return h('div', { className: 'choice' },
    tick(label, hint, entries.length > 0, on => {
      const memory = removed.get(receiver) ?? {};
      removed.set(receiver, memory);
      if (on) {
        change([...all(), ...(memory[label] ?? [create()])]);
      } else {
        memory[label] = entries;
        change(all().filter(entry => !mine(entry)));
      }
    }),
    entries.length ? heading : undefined,
    entries.map(entry => draw(entry, () => remove(entry), entries.length > 1)),
    entries.length ? h('div', { className: 'indent mt-1' }, addButton(more, () => change([...all(), create()]))) : undefined);
}

function item(remove, removable, ...content) {
  return h('div', { className: 'item' }, content,
    removable ? h('div', { className: 'mt-2' }, button('Remove', remove, 'btn-danger')) : undefined);
}

function television(redraw) {
  return (entry, remove, removable) => {
    const inputs = (Array.isArray(entry.inputs) ? entry.inputs : []).map(value => value && typeof value === 'object' ? value : { inputID: value });
    const change = list => {
      set(entry, 'inputs', list);
      redraw();
    };
    if (inputs.length) {
      entry.inputs = inputs;
    }
    return item(remove, removable,
      h('div', { className: 'fields' },
        field('Name', input(entry, 'name', { label: 'Name', required: true })),
        field('Zone', zone(entry))),
      h('div', { className: 'mt-2' }, 'Inputs'),
      inputs.length ? columns('Input', 'Name in HomeKit', 'Start volume') : undefined,
      h('div', { className: 'rows' }, inputs.map((source, index) => h('div', { className: 'row-fields' },
        inputCode(source, 'inputID', { required: true }),
        input(source, 'name', { label: 'Name in HomeKit', placeholder: 'Name in HomeKit' }),
        defaultVolume(source),
        removeButton('Remove input', () => change(inputs.filter((_, other) => other !== index)))))),
      h('div', { className: 'mt-2' }, addButton('Add input', () => change([...inputs, {}]))),
      h('div', { className: 'fields mt-2' },
        field('Input when switched on', inputCode(entry, 'defaultInputID', { label: 'Input when switched on', placeholder: 'Last used' }))),
      h('div', { className: 'mt-2' }, tick('Open the settings menu with the ⓘ button', 'Swaps the info and menu buttons of the remote.',
        entry.switchInfoMenu === true, on => set(entry, 'switchInfoMenu', on))));
  };
}

function receiverCard(receiver, remove) {
  const card = h('div', { className: 'receiver' });
  const name = () => receiver.name || 'Denon Receiver';

  const redraw = () => {
    const heos = isTrue(receiver.heos) || receiver.heosControl?.length > 0;
    card.replaceChildren(
      h('div', { className: 'fields' },
        field('Receiver', input(receiver, 'name', { label: 'Receiver', placeholder: 'Denon Receiver' })),
        field('Hostname or IP address', input(receiver, 'host', { label: 'Hostname or IP address', required: true, placeholder: 'denon-avr-x1400h.local' }))),
      h('div', { className: 'mt-3' }, h('strong', {}, 'Show in HomeKit')),
      choice(receiver, redraw, {
        label: 'TV with remote', hint: 'Power, inputs, volume and the remote in one tile. Add it separately in the Home app.', key: 'devices',
        create: () => ({ name: name(), inputs: [] }), draw: television(redraw), more: 'Add TV for another zone',
      }),
      choice(receiver, redraw, {
        label: 'Volume control', hint: 'A light bulb or fan that sets the volume, also with Siri.', key: 'volumeControl',
        create: () => ({ name: `${name()} Volume`, volumeLimit: 60 }), more: 'Add volume control',
        draw: (entry, removeEntry, removable) => item(removeEntry, removable, h('div', { className: 'fields' },
          field('Name', input(entry, 'name', { label: 'Name', required: true })),
          field('Zone', zone(entry)),
          field('Show as', select(entry, 'controlType', VOLUME_TYPES, 'bulb', 'Show as')),
          field('Highest volume', input(entry, 'volumeLimit', { label: 'Highest volume', type: 'number', min: 0, max: 100, placeholder: 'No limit' })))),
      }),
      choice(receiver, redraw, {
        label: 'Power switch', hint: 'On if the receiver is on, with any input.', key: 'switches', mine: isPower,
        create: () => ({ name: `${name()} Power`, pollAllInput: true }), more: 'Add power switch',
        draw: (entry, removeEntry, removable) => item(removeEntry, removable, h('div', { className: 'fields' },
          field('Name', input(entry, 'name', { label: 'Name', required: true })),
          field('Zone', zone(entry)),
          field('Input when switched on', inputCode(entry, 'inputID', { label: 'Input when switched on', placeholder: 'Last used' })),
          field('Start volume', defaultVolume(entry)))),
      }),
      choice(receiver, redraw, {
        label: 'Input switches', hint: 'A switch for each input you choose.', key: 'switches', mine: entry => !isPower(entry),
        heading: h('div', { className: 'indent' }, columns('Input', 'Name in HomeKit', 'Start volume', 'Zone')),
        create: () => ({}), more: 'Add input switch',
        draw: (entry, removeEntry) => h('div', { className: 'indent mt-1 row-fields' },
          inputCode(entry, 'inputID', { required: true }),
          input(entry, 'name', { label: 'Name in HomeKit', placeholder: 'Name in HomeKit', required: true }),
          defaultVolume(entry), zone(entry), removeButton('Remove switch', removeEntry)),
      }),
      h('div', { className: 'choice' },
        tick('HEOS', 'Only for receivers with HEOS. Changes show up right away, and the remote controls HEOS music.', heos, on => {
          set(receiver, 'heos', on ? true : undefined);
          if (!on) {
            set(receiver, 'heosControl', undefined);
          }
          redraw();
        }),
        receiver.heosControl?.length ? h('div', { className: 'indent' }, columns('Name in HomeKit', 'HEOS Favorite')) : undefined,
        heos ? (receiver.heosControl ?? []).map(entry => h('div', { className: 'indent mt-1 row-fields' },
          input(entry, 'name', { label: 'Name in HomeKit', placeholder: 'Name in HomeKit', required: true }),
          input(entry, 'favorite', { label: 'HEOS Favorite', type: 'number', min: 1, placeholder: 'Empty: play/pause' }),
          removeButton('Remove switch', () => {
            /* HEOS itself stays on */
            receiver.heos = true;
            set(receiver, 'heosControl', receiver.heosControl.filter(other => other !== entry));
            redraw();
          }))) : undefined,
        heos ? h('div', { className: 'indent mt-1' }, addButton('Add HEOS music switch', () => {
          set(receiver, 'heosControl', [...(receiver.heosControl ?? []), {}]);
          redraw();
        })) : undefined),
      h('details', {}, h('summary', {}, 'Connection'),
        field('Control through', select(receiver, 'port', PORTS, 'auto', 'Control through'), 'Automatic is right for most receivers.')),
      h('div', { className: 'mt-3 text-end' }, button('Remove receiver', remove, 'btn-danger')));
    check();
  };
  redraw();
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
      tick('Show debug messages in the normal log', 'To look for a problem without the debug mode of Homebridge.',
        config.debugToInfo === true, on => set(config, 'debugToInfo', on)),
      tick('Extended debug messages', 'Adds every step of the plugin.',
        config.debugTrace === true, on => set(config, 'debugTrace', on))));
}

function draw() {
  const { receivers } = config;
  const add = () => {
    receivers.push({ name: 'Denon Receiver', host: '' });
    save();
    draw();
  };
  document.getElementById('settings').replaceChildren(
    h('datalist', { id: 'inputs' }, Object.entries(INPUTS).map(([value, label]) => h('option', { value, label }))),
    receivers.length ? h('p', { className: 'hint' },
      'You can change the address of a receiver at any time. HomeKit sees an accessory with another name as a new one.')
      : h('p', {}, 'Add your receiver, then choose what you want to see in HomeKit.'),
    ...receivers.map(receiver => receiverCard(receiver, () => {
      receivers.splice(receivers.indexOf(receiver), 1);
      save();
      draw();
    })),
    h('div', { className: 'mb-3' }, button(receivers.length ? '+ Add another receiver' : '+ Add receiver', add, 'btn-primary')),
    generalSettings(),
    ...(blocks.length > 1 ? [h('p', { className: 'hint' }, 'Your config has this plugin more than once. The others can be changed in the JSON config.')] : []));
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
}

start().catch(error => homebridge.toast.error(error.message));
