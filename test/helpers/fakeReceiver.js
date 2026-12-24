/*
 * A simulated receiver that behaves like Denon's protocol documents describe. It knows nothing
 * about the plugin: tests compare the state of this receiver with what HomeKit shows.
 *
 * Commands that are not in the documents are collected in 'undocumented' and change nothing.
 */
import net from 'node:net';
import http from 'node:http';
import { newAddress, serve } from './network.js';

const undefinedForm = form => '<html><head><title>Document Error: Data follows</title></head>\n' +
	'<body><h2>Access Error: Data follows</h2>\n<p>Form ' + form + ' is not defined</p></body></html>\n';

class FakeReceiver {
  /*
	 * protocol: entry of fixtures/denon-protocol.json
	 * minimumVolume 'MV99' or 'MV00': what the receiver calls '---', no sound
	 */
  constructor(protocol) {
    this.protocol = protocol;
    this.address = newAddress();
    this.zones = {};
    for (const zone of ['1', ...Object.keys(protocol.zones)]) {
      this.zones[zone] = { power: true, mute: false, input: protocol.inputs[0], volume: 40 };
    }

    /*
     * The channel levels of the subwoofers in dB, for each input. An input without its own ones gets the first ones.
     * An empty list is a receiver without a subwoofer.
     */
    this.subwoofers = { SW: 0 };
    this.subwoofersOfInput = {};
    /* Guess: a receiver can accept a level and not use it, for example while nothing is playing */
    this.ignoresLevels = false;
    /* What AppCommand.xml tells: 'playing', 'idle' (no levels) or 'unknown' (an error). Undefined if there is no such page. */
    this.levelPage = undefined;

    this.commands = [];			/* { command, time, via } */
    this.undocumented = [];
    this.sockets = new Set();
    this.httpRequests = [];
    /* Commands over HTTP: milliseconds before the answer, its status, and how many were open at the same time */
    this.commandDelay = 0;
    this.commandStatus = 200;
    this.openCommands = 0;
    this.mostOpenCommands = 0;
    /* Recorded pages of a real receiver, by name */
    this.pages = {};
    /* Quick Select */
    /* What is saved under every Quick Select, by zone and number. An empty one changes nothing. */
    this.quickSelects = {};
    /* Sound modes */
    /* The ones of a document are in protocol.soundModes, from fixtures/sound-modes.json */
    this.soundMode = 'STEREO';
    /* Sleep timer */
    /* Minutes of the sleep timer by zone, 0 is off. SLP? tells what is here, so a test can let time pass. */
    this.sleep = { 1: 0, 2: 0, 3: 0 };
    /* Dynamic Volume */
    /* The strength for each input, OFF if it is not here. True for `ignoresDynamicVolume` is like the sound mode Direct. */
    this.dynamicVolume = {};
    this.ignoresDynamicVolume = false;
    /* All Zone Stereo */
    /*
     * All Zone Stereo. The documents of the AVR-4520 and AVR-X2000 have it, without a question for the state.
     * The ones of 2015 and 2019 also have MNZST?, set `question` for that.
     */
    this.allZoneStereo = {
      on: false,
      exists: ['AVR-4520', 'AVR-X2000'].includes(protocol.model),
      question: false,
      /* The owner's manual: not possible while HDMI Audio Out is TV. Guess: the command then does nothing. */
      refuses: false,
      /* Not documented: true if the receiver also switches on zones that are off */
      startsZones: false,
    };
  }

  /* The other zones play the input of the main zone. The owner's manual says that this ends when the main zone goes off. */
  switchAllZoneStereo(on) {
    this.allZoneStereo.on = on;
    for (const [number, zone] of on ? Object.entries(this.zones) : []) {
      if (number !== '1' && (zone.power || this.allZoneStereo.startsZones)) {
        zone.power = true;
        zone.input = this.zones['1'].input;
      }
    }
  }

  sent(command) {
    return this.commands.some(entry => entry.command === command);
  }

  /* ---- Protocol ---- */

  /* The levels of the selected input */
  levels() {
    return this.subwoofersOfInput[this.zones['1'].input] ??= { ...this.subwoofers };
  }

  static volumeParameter(volume) {
    /* 40 -> '40', 40.5 -> '405' */
    return String(Math.floor(volume)).padStart(2, '0') + (volume % 1 ? '5' : '');
  }

  /* Returns the responses, or null if the command is not documented */
  execute(command) {
    const { zones, protocol } = this;
    const main = zones['1'];
    const parameter = FakeReceiver.volumeParameter;
    const systemOn = () => Object.values(zones).some(zone => zone.power);
    let match;

    if (command === 'PW?') {
      return [systemOn() ? 'PWON' : 'PWSTANDBY'];
    }
    if (command === 'PWON') {
      /* Not documented what happens if another zone is on. The careful guess: nothing. */
      if (systemOn()) {
        return ['PWON'];
      }
      main.power = true;
      return ['PWON', 'ZMON'];
    }
    if (command === 'PWSTANDBY') {
      for (const zone of Object.values(zones)) {
        zone.power = false;
      }
      this.switchAllZoneStereo(false);
      return ['PWSTANDBY'];
    }
    if (command === 'ZM?') {
      return [main.power ? 'ZMON' : 'ZMOFF'];
    }
    if (command === 'ZMON' || command === 'ZMOFF') {
      main.power = command === 'ZMON';
      if (!main.power) {
        this.switchAllZoneStereo(false);
      }
      return [command, systemOn() ? 'PWON' : 'PWSTANDBY'];
    }
    if (command === 'SI?') {
      return ['SI' + main.input];
    }
    if (command === 'MU?') {
      return [main.mute ? 'MUON' : 'MUOFF'];
    }
    if (command === 'MV?') {
      return ['MV' + parameter(main.volume)];
    }

    /* 50 is 0 dB, a third digit is a half step. Models up to 2013 do not send CVEND, that is not simulated. */
    const channelLines = names => names.map(name => 'CV' + name + ' ' + parameter(this.levels()[name] + 50));
    if (command === 'CV?') {
      return ['CVFL 50', 'CVFR 50', ...channelLines(Object.keys(this.levels())), 'CVEND'];
    }
    if ((match = /^CV(SW[234]?) (UP|DOWN|\d\d5?)$/.exec(command)) && match[1] in this.levels()) {
      /* The documents give no size of a step. 00 is off, and the lowest level is 38. */
      const steps = { UP: 0.5, DOWN: -0.5 };
      const level = match[2] in steps ? Math.min(12, Math.max(-12, this.levels()[match[1]] + steps[match[2]]))
        : parseInt(match[2].slice(0, 2)) + (match[2].length === 3 ? 0.5 : 0) - 50;
      if ((level < -12 && level !== -50) || level > 12) {
        return null;
      }
      if (this.ignoresLevels) {
        return [];
      }
      this.levels()[match[1]] = level;
      return channelLines([match[1]]);
    }

    if ((match = /^(?:(MU)|Z([23])MU)(ON|OFF|\?)$/.exec(command))) {
      const zone = zones[match[2] || '1'];
      if (!zone) {
        return null;
      }
      if (match[3] !== '?') {
        zone.mute = match[3] === 'ON';
      }
      return [(match[2] ? 'Z' + match[2] : '') + 'MU' + (zone.mute ? 'ON' : 'OFF')];
    }

    if ((match = /^(MV|Z([23]))(UP|DOWN|\d\d5?)$/.exec(command))) {
      const zone = zones[match[2] || '1'];
      if (!zone || (match[2] && (!protocol.zones[match[2]].volume || match[3].length === 3))) {
        return null;
      }
      let volume;
      if (match[3] === 'UP' || match[3] === 'DOWN') {
        /* The documents show no half steps for zone 2 and 3, so a whole step is assumed there */
        const step = match[2] ? 1 : 0.5;
        volume = Math.min(98, Math.max(0, zone.volume + (match[3] === 'UP' ? step : -step)));
      } else {
        volume = parseInt(match[3].slice(0, 2)) + (match[3].length === 3 ? 0.5 : 0);
      }
      if (volume > 98 && protocol.minimumVolume !== 'MV99') {
        return null;
      }
      zone.volume = match[2] ? Math.floor(volume) : volume;
      return [match[1] + parameter(zone.volume)];
    }

    /* Quick Select */
    /* The document of Marantz is not available. Its command MSSMART is from the project denonavr. */
    if ((match = /^(?:MS|Z([23]))(QUICK|SMART)([1-5])$/.exec(command))) {
      const zone = zones[match[1] || '1'];
      if (!zone || match[3] > (protocol.quickSelects[match[1] || '1'] ?? 0) || match[2] !== (this.marantz ? 'SMART' : 'QUICK')) {
        return null;
      }
      const saved = this.quickSelects[match[1] || '1']?.[match[3]];
      /* Not documented what it does in standby. The careful guess: nothing. */
      if (!zone.power) {
        return [];
      }
      if (!saved) {
        return [command];
      }
      Object.assign(zone, saved);
      return [command, (match[1] ? 'Z' + match[1] : 'SI') + zone.input, (match[1] ? 'Z' + match[1] : 'MV') + parameter(zone.volume)];
    }

    /* Sound modes */
    if (command === 'MS?') {
      return ['MS' + this.soundMode];
    }
    if (command.startsWith('MS') && protocol.soundModes?.includes(command.slice(2))) {
      /* Point F and G of the documents: first the present mode is told, and then the new one */
      const present = 'MS' + this.soundMode;
      /* The documents have no answer with these names, only the format that the receiver made of it. Which one is a guess. */
      this.soundMode = { MOVIE: 'DOLBY PL2 C', MUSIC: 'DOLBY PL2 M', GAME: 'DOLBY PL2 G', STANDARD: 'DOLBY PL2 C' }[command.slice(2)]
        ?? command.slice(2);
      return [present, 'MS' + this.soundMode];
    }

    /* Sleep timer */
    /* Not documented is what happens in standby. The careful guess: nothing. */
    if ((match = /^(?:Z([23]))?SLP(OFF|\d{3}|\?)$/.exec(command))) {
      const number = match[1] || '1';
      const minutes = match[2] === 'OFF' ? 0 : parseInt(match[2]);
      if (!zones[number] || (/\d/.test(match[2]) && (minutes < 1 || minutes > 120))) {
        return null;
      }
      if (match[2] !== '?') {
        if (!zones[number].power) {
          return [];
        }
        this.sleep[number] = minutes;
        return [command];
      }
      const left = zones[number].power ? this.sleep[number] : 0;
      return [command.slice(0, -1) + (left ? String(left).padStart(3, '0') : 'OFF')];
    }

    /* Dynamic Volume */
    /* The names of the documents from 2012 on. The ones from before have DAY, EVE and NGT, and no OFF. */
    if ((match = /^PSDYNVOL (LIT|MED|HEV|OFF|\?)$/.exec(command))) {
      if (match[1] !== '?') {
        if (this.ignoresDynamicVolume) {
          return [];
        }
        this.dynamicVolume[main.input] = match[1];
      }
      return ['PSDYNVOL ' + (this.dynamicVolume[main.input] ?? 'OFF')];
    }

    /* All Zone Stereo */
    if ((match = /^MNZST(\?| ON| OFF)$/.exec(command)) && this.allZoneStereo.exists) {
      if (match[1] === '?') {
        return this.allZoneStereo.question ? [`MNZST ${this.allZoneStereo.on ? 'ON' : 'OFF'}`] : null;
      }
      /* Guess: in standby it does nothing */
      if (this.allZoneStereo.refuses || !main.power) {
        return [];
      }
      this.switchAllZoneStereo(match[1] === ' ON');
      return [command];
    }

    if ((match = /^Z([23])(ON|OFF|\?)$/.exec(command))) {
      const zone = zones[match[1]];
      if (!zone) {
        return null;
      }
      if (match[2] !== '?') {
        zone.power = match[2] === 'ON';
        return [command];
      }
      return ['Z' + match[1] + (zone.power ? 'ON' : 'OFF'), 'Z' + match[1] + zone.input]
        .concat(protocol.zones[match[1]].volume ? ['Z' + match[1] + parameter(zone.volume)] : []);
    }

    if ((match = /^(SI|Z([23]))(.+)$/.exec(command))) {
      const zone = zones[match[2] || '1'];
      if (zone && (protocol.inputs.includes(match[3]) || (match[2] && match[3] === 'SOURCE'))) {
        const before = channelLines(Object.keys(this.levels())).join();
        zone.input = match[3];
        const after = channelLines(Object.keys(this.levels()));
        /* Point B to D of the documents: every input has its own levels, and they are only told if they are different */
        return match[2] || this.ignoresLevels || after.join() === before ? [command] : [command, ...after];
      }
    }

    if (/^MNMEN (ON|OFF)$/.test(command) && protocol.menuKeys.includes(command)) {
      return [command];
    }
    if (protocol.menuKeys.includes(command) || protocol.playerKeys.includes(command)) {
      return [];
    }
    return null;
  }

  receive(command, via) {
    this.commands.push({ command, time: Date.now(), via });
    const responses = this.execute(command);
    if (responses === null) {
      this.undocumented.push(command);
    } else {
      this.event(...responses);
    }
  }

  /* ---- Telnet, TCP port 23 ---- */

  async listenTelnet() {
    await serve(net.createServer(socket => {
      let buffer = '';
      this.sockets.add(socket);
      socket.setEncoding('ascii');
      socket.on('error', () => {});
      socket.on('close', () => this.sockets.delete(socket));
      socket.on('data', data => {
        const commands = (buffer + data).split('\r');
        buffer = commands.pop();
        for (const command of commands) {
          this.receive(command.replace(/^\n/, ''), 'telnet');
        }
      });
    }), this.address, 23);
    return this;
  }

  /* EVENT: send lines that nobody asked for, like after using the remote */
  event(...lines) {
    for (const socket of this.sockets) {
      socket.write(lines.map(line => line + '\r').join(''));
    }
  }

  /* ---- HTTP ---- */

  statusXml(zone) {
    const state = this.zones[zone];
    /* recording: the values exactly as a real receiver answered them */
    const values = (this.recording && this.recording.zones[zone]) || {
      Power: state.power ? 'ON' : 'OFF',
      InputFuncSelect: state.input,
      VolumeDisplay: this.volumeDisplay || 'Absolute',
      MasterVolume: state.volume === 0 ? '--' : (state.volume - 80).toFixed(1),
      Mute: state.mute ? 'on' : 'off',
    };
    return '<?xml version="1.0" encoding="utf-8" ?>\n<item>\n' + Object.entries(values)
      .map(([name, value]) => '<' + name + '><value>' + value + '</value></' + name + '>\n').join('') + '</item>\n';
  }

  /*
   * The answer to GetChLevel, with only the elements of one input. Its form is recorded from an AVR-X1700H, see test/README.md.
   * The name SW2 is a guess, as that receiver has one subwoofer.
   */
  levelsXml() {
    const playing = this.levelPage === 'playing';
    const channel = (name, level) => `<ch>\n<name>${name}</name>\n<status>${level === '' ? 0 : 1}</status>\n<sptype>${level === '' ? 0 : 1}</sptype>\n`
      + `<level>${level === '' ? '' : level.toFixed(1) + 'dB'}</level>\n<value>${level === '' ? '' : (level + 12) * 2}</value>\n</ch>\n`;
    return this.levelPage === 'unknown' ? '<?xml version="1.0" encoding="utf-8" ?>\n<rx>\n<error>2</error>\n</rx>\n'
      : `<?xml version="1.0" encoding="utf-8" ?>\n<rx>\n<cmd>\n<status>${playing ? 1 : 0}</status>\n<chlists>\n${channel('C', '')}`
        + Object.entries(this.levels()).map(([name, level]) => channel(name, playing ? level : '')).join('')
        + `${channel('FL', 0)}${channel('FR', 0)}</chlists>\n</cmd>\n</rx>\n`;
  }

  /*
	 * style 'web':       the page works
	 * style 'forbidden': port 80 of models from 2016 and later
	 * style 'undefined': a web server that does not know the status page (AVR-4810)
	 */
  async listenHttp(port, style = 'web') {
    await serve(http.createServer((request, response) => {
      const [path, query = ''] = request.url.split('?');
      const command = decodeURIComponent(query);
      const form = path.replace('/goform/', '');
      this.httpRequests.push({ port, form, command });
      const answer = (status, body) => {
        response.writeHead(status, { 'Content-Type': 'text/xml' });
        response.end(body);
      };
      let match;

      if (style === 'forbidden') {
        return answer(403, 'Error 403: Forbidden\n');
      }
      if (style === 'undefined') {
        return answer(200, undefinedForm(form));
      }
      if (this.pages[form]) {
        return answer(200, this.pages[form]);
      }
      if ((match = /^form(?:MainZone_MainZone|Zone([23])_Zone\1)XmlStatus(Lite)?\.xml$/.exec(form))) {
        if (!match[2] && port === 8080) {
          return answer(403, 'Error 403: Forbidden\n');
        }
        if (match[1] && !this.zones[match[1]]) {
          return answer(404, 'Not found');
        }
        return answer(200, this.statusXml(match[1] || '1'));
      }
      if (form === 'AppCommand.xml' && this.levelPage) {
        const chunks = [];
        request.on('data', chunk => chunks.push(chunk));
        request.on('end', () => /<tx><cmd id="1">GetChLevel<\/cmd><\/tx>$/.test(Buffer.concat(chunks).toString())
          ? answer(200, this.levelsXml()) : answer(400, 'Bad request'));
        return;
      }
      if (form === 'formiPhoneAppDirect.xml') {
        if (this.commandStatus === 200) {
          this.receive(command, 'http');
        }
        this.mostOpenCommands = Math.max(this.mostOpenCommands, ++this.openCommands);
        setTimeout(() => {
          this.openCommands--;
          answer(this.commandStatus, '');
        }, this.commandDelay);
        return;
      }
      if (form === 'formiPhoneAppPower.xml' && (match = /^([123])\+Power(On|Standby)$/.exec(command)) && this.zones[match[1]]) {
        this.commands.push({ command, time: Date.now(), via: 'http' });
        this.zones[match[1]].power = match[2] === 'On';
        return answer(200, this.statusXml(match[1]));
      }
      if (form === 'formiPhoneAppMute.xml' && (match = /^([123])\+Mute(On|Off)$/.exec(command)) && this.zones[match[1]]) {
        this.zones[match[1]].mute = match[2] === 'On';
        return answer(200, this.statusXml(match[1]));
      }
      if (form === 'formiPhoneAppVolume.xml' && (match = /^([123])\+(-?\d+\.\d)$/.exec(command)) && this.zones[match[1]]) {
        this.zones[match[1]].volume = parseFloat(match[2]) + 80;
        return answer(200, this.statusXml(match[1]));
      }
      if (this.description && path === this.description.path) {
        return answer(200, this.description.body);
      }
      this.undocumented.push(request.url);
      return answer(404, 'Not found');
    }), this.address, port);
    return this;
  }
}

export default FakeReceiver;
