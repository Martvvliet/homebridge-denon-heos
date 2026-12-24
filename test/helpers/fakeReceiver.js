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
    /* Sound modes */
    /* Sleep timer */
    /* Dynamic Volume */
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

    /* Sound modes */

    /* Sleep timer */

    /* Dynamic Volume */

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
        zone.input = match[3];
        return [command];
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
