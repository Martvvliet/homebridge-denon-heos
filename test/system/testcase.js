/*
 * The system test: what a person does in the Home app, and what should happen. The results are in
 * test/results/system.json, and `npm run test:report -- --render` puts both in the test report.
 */
import { homeReceivers, readModels, receiverConfig } from '../integration/receivers.js';

export function readReceivers(python) {
  return homeReceivers(readModels(python)).map(receiver => {
    const config = receiverConfig(receiver);
    return {
      ...receiver,
      panel: `http://localhost:${receiver.panelPort}`,
      inputs: config.devices[0].inputs.map(input => input.name),
      switched: config.devices[0].inputs[1].name,
      switchName: config.switches[0].name,
      passThrough: config.devices[0].inputs[2].name,
    };
  });
}

/** Once, before the receivers */
export const PREPARATION = [
  {
    id: 'P1', title: 'Everything is there',
    action: 'Open the room or rooms with the Denon accessories in the Home app.',
    expected: 'All six televisions are there under their own name, and so are the volume lamps, the switches, and the HEOS switches of three receivers. '
      + 'Nothing says "No Response".',
  },
  {
    id: 'P2', title: 'The panels show the right receivers',
    action: 'Open the six front panels in the browser of the Mac.',
    expected: 'Each panel shows the model from the list above.',
  },
];

/** For every receiver. `expected` can depend on the receiver, `skip` gives the reason if it can't do this. */
export const STEPS = [
  {
    id: '1', title: 'Power from the Home app',
    action: 'Switch the TV on, off, and on again in the Home app.',
    expected: () => 'The display of the front panel lights up, goes dark, and lights up again, each time within 2 seconds.',
  },
  {
    id: '2', title: 'Power from the receiver',
    action: 'Press the power button on the front panel, wait, and press it again. Do not touch the Home app.',
    expected: () => 'The TV in the Home app goes off, and on again, each time within 10 seconds.',
  },
  {
    id: '3', title: 'Inputs from the Home app',
    action: 'Open the TV, look at the list of inputs, and choose each one.',
    expected: ({ inputs }) => `The list has exactly, in this order: ${inputs.join(', ')}. The panel shows each input that you choose.`,
  },
  {
    id: '4', title: 'Input from the receiver',
    action: 'Choose another input of that list in "Remote control" on the front panel.',
    expected: ({ switchName, switched }) => `The Home app shows that input within 10 seconds. With ${switched}, the switch "${switchName}" is on. With another input it is off.`,
  },
  {
    id: '5', title: 'Volume',
    action: 'Set the volume lamp to 40%, then to 100%. Then turn the volume knob on the front panel to about 30.',
    expected: () => 'The panel shows 40, and then 80, as 80 is the limit in the settings. The volume lamp follows the knob within 10 seconds.',
  },
  {
    id: '6', title: 'Mute',
    action: 'Switch the volume lamp off and on. Then press Mute on the front panel twice, with some seconds in between.',
    expected: () => 'MUTE on the display goes on and off with the lamp, and the lamp goes off and on with the Mute button. The volume stays the same.',
  },
  {
    id: '7', title: 'Remote on the iPhone',
    action: 'Open the remote in Control Center, choose this TV at the top, and use the arrows, the middle and Back. Then press the volume buttons of the iPhone.',
    expected: ({ features }) => (features.keys
      ? 'The display shows the name of every key for a moment, like "Cursor Up".'
      : 'The arrows do nothing, as this model has no such keys. The Home app shows no error.')
      + ' The volume on the panel changes with the volume buttons.',
  },
  {
    id: '8', title: 'Zones',
    action: 'With the TV on, switch zone 2 on with its power switch, and set its volume lamp to 25%. If the receiver has a zone 3, do the same with that. Then switch the TV off.',
    expected: () => 'The zone goes on in the panel with volume 25, and the volume of the main zone does not change. The zone stays on when the TV goes off.',
  },
  {
    id: '9', title: 'HEOS music',
    action: 'With the TV on, switch Music on, press play/pause on the remote in Control Center, and then switch Favorite 1 on.',
    expected: () => 'Music on: the panel goes to the input HEOS Music and plays. Play/pause pauses it, and the Music switch goes off. '
      + 'Favorite 1 plays again, and its own switch goes off after about a second.',
    skip: ({ features }) => features.heos ? undefined : 'no HEOS',
  },
  {
    id: '10', title: 'Network lost',
    action: 'With the TV on, press "Pull out" at Network cable on the front panel, and wait 20 seconds. Try to switch the TV on. Then press "Plug in again", and do nothing.',
    expected: () => 'The TV goes off in the Home app, and switching it on does not work: it shows "No Response" or goes off again. '
      + 'Within 20 seconds after the cable is back, the TV is on again by itself.',
  },
  /* New in version 3.1, volume */
  {
    id: '11', title: 'Volume buttons',
    action: 'With the TV on, tap the switch "Volume Up" of this receiver three times quickly, and then "Volume Down" once.',
    expected: () => 'The volume on the panel goes up by 3, and then down by 1. Each switch goes off again by itself within a second.',
  },
  /* New in version 3.1, inputs */
  {
    id: '12', title: 'Input in standby',
    action: 'With the TV on, choose its first input, and switch the TV off. Switch "Pass Through" on, and then off.',
    expected: ({ passThrough }) => `The front panel stays dark. After you switch the TV on, the panel shows ${passThrough}. `
      + 'Switching "Pass Through" off changed nothing: it goes on again by itself.',
  },
  /* New in version 3.1, sound */
  {
    id: '13', title: 'Subwoofer',
    action: 'Switch the TV on, set Subwoofer on the front panel to -3.0 dB, and wait 15 seconds. Switch "Subwoofer" of this receiver off in the Home app, and on again.',
    expected: ({ control }) => `The front panel shows -12.0 dB, and then ${control === 'HTTP on port 80'
      ? '-2.0 dB: this receiver does not tell its level, so the plugin uses the one of the settings' : '-3.0 dB again'}.`,
  },
];

/* New in version 3.1, after the steps above */
STEPS.push(
  /* Quick Select */
  {
    id: '14', title: 'Quick Select',
    action: 'With the TV on, choose the first input and volume 20 in the Home app, and tap the switch "Quick Select" of this receiver. '
      + 'Then choose the first input again, switch the TV off, and tap the switch once more.',
    expected: () => 'Both times the panel shows "Quick Select 2" for a moment, and goes to Blu-ray with volume 40. '
      + 'The second time, the receiver goes on first, and this happens about 8 seconds later. The TV in the Home app follows, and the switch goes off again by itself.',
    skip: ({ features }) => features.quick[0] && features.inputs.includes('BD') ? undefined : 'no Quick Select with an input',
  },
  /* Sound modes */
  {
    id: '15', title: 'Sound mode buttons',
    action: 'With the TV on, tap the switches with "Sound" at the end of their name, one after another. Then switch the TV off, and tap one of them again.',
    expected: () => 'Sound mode on the front panel changes to the mode in the name of the switch, and each switch goes off again by itself after a second. '
      + 'With the TV off, the switch also goes off again, and the panel stays dark.',
  },
  /* Sleep timer */
  {
    id: '16', title: 'Sleep timer',
    action: 'Switch the TV on and wait 15 seconds. Set the fan "Sleep Timer" of this receiver to 30% in the Home app, and press "10 minutes later" on the front panel. '
      + 'Wait 10 seconds, and look at the fan. Then set the fan to 5%, and press "10 minutes later" again.',
    expected: ({ control }) => `The front panel shows SLEEP and 30 min left, and then 20 min left. The fan ${control === 'Telnet'
      ? 'goes to 20%' : 'stays at 30%, as HTTP does not tell the time that is left'}. At the end the receiver goes off by itself, and so do the TV and the fan.`,
    skip: ({ features }) => features.sleep_zones.includes(1) ? undefined : 'no sleep timer',
  },
  /* Dynamic Volume */
  {
    id: '17', title: 'Dynamic Volume',
    action: 'Switch the TV on, and wait 15 seconds. Switch "Dynamic Volume" of this receiver on in the Home app. '
      + 'Then choose Light at Dynamic Volume on the front panel, wait 10 seconds, and switch it off in the Home app.',
    expected: ({ control }) => `The front panel shows Heavy after the first tap, and Off at the end. The switch ${control === 'Telnet'
      ? 'follows the receiver, so it stays on with Light' : 'stays on with Light, as it shows what you chose in the Home app'}.`,
    skip: ({ features }) => features.year >= 2012 && !features.speaker ? undefined : 'Dynamic Volume has other commands, or none',
  },
  /* All Zone Stereo */
  {
    id: '18', title: 'Same music in all zones',
    action: 'Switch the TV and zone 2 on, and wait 15 seconds. Give zone 2 another input on the front panel. Switch "All Zones" of this receiver on, '
      + 'choose another input for the TV, and then switch the TV off.',
    expected: ({ features, control }) => `"Same music (All Zone Stereo)" lights up on the front panel, and zone 2 gets the input of the TV, also after the change. ${
      features.zones > 2 ? 'Zone 3 stays off. ' : ''}With the TV, the switch and the light on the panel go off too, and zone 2 stays on.${
      control === 'Telnet' ? ' With the TV on, the button on the panel also changes the switch in the Home app.' : ''}`,
    skip: ({ features }) => features.all_zone ? undefined : 'no All Zone Stereo',
  },
);

/** Once, after the receivers */
export const CLOSING = [
  {
    id: 'C1', title: 'Names',
    action: 'Give one TV and one of its inputs another name in the Home app. Then restart Homebridge.',
    expected: 'All accessories come back within a minute without adding anything again, and both new names are still there.',
  },
  {
    id: 'C2', title: 'Scene',
    action: 'Make a scene that switches two TVs on and sets their volume lamps to 35%. Switch both off, and run the scene.',
    expected: 'Both panels go on and show 35.',
  },
  {
    id: 'C3', title: 'Siri',
    action: 'Ask Siri to switch one of the TVs off.',
    expected: 'The panel of that receiver goes dark, and the others do not change.',
  },
  {
    id: 'C4', title: 'HEOS speaker from the Home app',
    action: 'Open the front panel of the HEOS speaker, http://localhost:8107. In the Home app, set its volume lamp to 40% and then to 100%, '
      + 'switch the lamp off and on, and switch "HEOS Speaker Music" on and off.',
    expected: 'The panel shows 40, and then 60, as 60 is the limit in the settings. MUTE goes on and off, and the music plays and pauses.',
  },
  {
    id: 'C5', title: 'HEOS speaker from the speaker',
    action: 'On the same panel, turn the volume knob to about 20, press Mute twice with some seconds in between, and then press Play.',
    expected: 'The lamp in the Home app follows each change within 2 seconds, and the Music switch goes on.',
  },
];
