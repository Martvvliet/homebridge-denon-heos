/*
 * The physical system test: the steps for a real receiver, and the results that people sent. The results
 * are in test/results/physical.json. `npm run test:report -- --render` puts the results in the test report,
 * and guide.md with the steps in docs/test-your-receiver.md.
 */
import { readFileSync } from 'node:fs';

/** The same subjects as in the full system test, but with a real receiver. Not every receiver or home has everything. */
export const PHYSICAL_STEPS = [
  {
    id: '1', title: 'Power from the Home app',
    action: 'Switch the TV on, off, and on again in the Home app.',
    expected: 'The receiver follows each time. It can need some seconds to start.',
  },
  {
    id: '2', title: 'Power from the receiver',
    action: 'Switch the receiver off and on with its own button or remote. Do not touch the Home app.',
    expected: 'The TV in the Home app follows within 10 seconds.',
  },
  {
    id: '3', title: 'Inputs from the Home app',
    action: 'Open the TV in the Home app, and choose each input of the list.',
    expected: 'The inputs are in the order of the settings, and the receiver goes to each input that you choose.',
  },
  {
    id: '4', title: 'Input from the receiver',
    action: 'Choose another input of that list with the receiver or its own remote.',
    expected: 'The Home app shows that input within 10 seconds. If you have a switch for an input, it is only on with that input.',
  },
  {
    id: '5', title: 'Volume',
    action: 'Check in the settings that the volume control has a safe highest volume, like 50. '
      + 'Set the volume control to 30%, and then to 70%. Then turn the volume knob of the receiver.',
    expected: 'The receiver goes to 30, and then to 50, your highest volume. The volume control follows the knob within 10 seconds.',
  },
  {
    id: '6', title: 'Mute',
    action: 'Switch the volume control off and on. Then mute the receiver with its own remote, and turn the sound on again.',
    expected: 'The receiver mutes and the sound comes back, and the volume control goes off and on with the remote. The volume stays the same.',
  },
  {
    id: '7', title: 'Remote on the iPhone',
    action: 'Open the remote in Control Center, and choose the TV at the top. Open the menu of the receiver, and use the arrows, the middle and Back. '
      + 'Then press the volume buttons of the iPhone.',
    expected: 'The menu follows every key, and the volume changes with the volume buttons.',
  },
  {
    id: '8', title: 'Zones',
    action: 'With the TV on, switch zone 2 on in the Home app and change its volume. If the receiver has a zone 3, do the same with that. '
      + 'Then switch the TV off. Also try to switch the TV on while only zone 2 is on.',
    expected: 'Only the zone that you use changes. Zone 2 stays on when the TV goes off, and the TV goes on while zone 2 is on.',
  },
  {
    id: '9', title: 'HEOS music',
    action: 'Switch Music on, press play/pause on the remote in Control Center, and switch a Favorite on. '
      + 'Then switch the receiver off, and switch Music on once more.',
    expected: 'The music plays and pauses, and the Favorite starts. '
      + 'Tell in your notes if the Music switch goes off with the receiver, and if Music also starts a receiver that is off.',
  },
  {
    id: '10', title: 'Standby and network',
    action: 'Leave the receiver off for a night, and switch it on in the Home app. '
      + 'Then pull out its network cable or power plug for a minute, and plug it in again.',
    expected: 'The receiver goes on after the night. After the cable is back, the Home app shows the right state again by itself, within a minute or two.',
  },
];

export const RESULT_FORM = 'https://github.com/Martvvliet/homebridge-denon-heos/issues/new?template=test-result.yml';

/** docs/test-your-receiver.md, for people who want to help */
export function guide() {
  const steps = PHYSICAL_STEPS.map(({ id, title, action, expected }) =>
    `### ${id}. ${title}\n\n- **Do this:** ${action}\n- **This should happen:** ${expected}\n`);
  return readFileSync(new URL('guide.md', import.meta.url), 'utf8')
    .replace('{{steps}}', () => steps.join('\n')).replace('{{form}}', RESULT_FORM);
}

const RESULTS = ['pass', 'fail', 'skip'];

/** A test that somebody will do, but that has no answers yet */
export const isPending = ({ steps = {} }) => !Object.keys(steps).length;

/** Results are typed by hand, so tell what is wrong with one */
export function checkPhysical(tests) {
  const ids = PHYSICAL_STEPS.map(({ id }) => id);
  tests.forEach((test, index) => {
    const wrong = [
      ...['receiver', 'version', ...isPending(test) ? [] : ['date']]
        .filter(key => typeof test[key] !== 'string' || !test[key]).map(key => `"${key}" is missing`),
      ...Object.entries(test.steps ?? {}).filter(([id]) => !ids.includes(id)).map(([id]) => `step "${id}" does not exist`),
      ...Object.entries(test.steps ?? {}).filter(([, step]) => !RESULTS.includes(step?.result))
        .map(([id]) => `the result of step ${id} is not ${RESULTS.join(', ')}`),
    ];
    if (wrong.length) {
      throw new Error(`Test ${index + 1} in test/results/physical.json (${test.receiver ?? 'no receiver'}): ${wrong.join(', ')}`);
    }
  });
  return tests;
}
