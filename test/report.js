/*
 * Makes docs/test-report.md.
 *
 *     npm run test:report                run the unit and integration tests, and write the report
 *     npm run test:report -- --render    only write the report again, after a change in test/results/system.json
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { barChart, coverageChart, modelsChart, overviewChart, percent } from './charts.js';
import { Coverage } from './coverage.js';
import { REPOSITORY, run, runInDocker } from './docker.js';
import { allReceivers, readModels } from './integration/receivers.js';
import { CLOSING, PREPARATION, readReceivers, STEPS } from './system/testcase.js';

const RESULTS = join(REPOSITORY, 'test/results');
const read = file => JSON.parse(readFileSync(join(RESULTS, file), 'utf8'));
const readVersion = path => JSON.parse(readFileSync(join(REPOSITORY, path, 'package.json'), 'utf8')).version;

const UNIT_TESTS = {
  'telnet.test.js': ['Telnet control', 'every documented command and answer, for eight receivers'],
  'http.test.js': ['HTTP control', 'recorded status pages of real receivers, and control through port 80 and 8080'],
  'discovery.test.js': ['Finding the control', 'choosing between HTTP and Telnet, and reading the model'],
  'heosClient.test.js': ['HEOS connection', 'everything that is sent and received, by paragraph of the specification'],
  'heos.test.js': ['HEOS in HomeKit', 'the music and favorite switches, the remote and instant updates'],
  'accessories.test.js': ['Accessories', 'saved accessories and their ids, and mistakes in the config'],
  'settings.test.js': ['Settings', 'hostnames, and converting an older config'],
  'receiverOptions.test.js': ['Options of a receiver', 'what the settings screen reads from a receiver'],
  'robustness.test.js': ['Robustness', 'errors never stop Homebridge, and HomeKit always gets an answer'],
};

/* ---- Run the tests, on Linux or in the container ---- */

function runTests() {
  const about = {
    version: readVersion('.'), date: new Date().toISOString().slice(0, 10),
    node: process.version.slice(1), homebridge: readVersion('node_modules/homebridge'),
  };
  const reporter = join(REPOSITORY, 'test/reporter.js');
  const save = (name, command, args) => {
    const file = join(RESULTS, `${name}.json`);
    writeFileSync(file, '');
    const status = run(command, args(['--test-reporter=spec', '--test-reporter-destination=stdout',
      `--test-reporter=${reporter}`, `--test-reporter-destination=${file}`]));
    const tests = JSON.parse(readFileSync(file, 'utf8') || '[]');
    writeFileSync(file, `${JSON.stringify(about).slice(0, -1)},"tests":[\n${tests.map(entry => JSON.stringify(entry)).join(',\n')}\n]}\n`);
    return status;
  };
  const build = run('npm', ['run', 'build']);
  if (build) {
    return build;
  }
  const coverage = new Coverage();
  process.env.NODE_V8_COVERAGE = coverage.folderOf('unit');
  const unit = save('unit', process.execPath, options => ['--test', '--test-force-exit', ...options, 'test/*.test.js']);
  delete process.env.NODE_V8_COVERAGE;
  /* Only Homebridge itself is measured here, not the test */
  process.env.COVERAGE_FOLDER = coverage.folderOf('integration');
  const integration = save('integration', process.execPath, options => ['test/integration/run.js', ...options]);
  writeFileSync(join(RESULTS, 'coverage.json'), `${JSON.stringify({ ...about, files: coverage.read() }, null, 1)}\n`);
  coverage.remove();
  return integration || unit;
}

/* ---- Write the report ---- */

const cell = text => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
const table = (head, rows) => [head, head.map(() => '---'), ...rows].map(row => `| ${row.map(cell).join(' | ')} |`).join('\n');
const count = tests => ({ total: tests.length, passed: tests.filter(test => test.passed).length });
const score = tests => {
  const { total, passed } = count(tests);
  return passed === total ? `✅ ${total}` : `❌ ${passed} of ${total}`;
};
const verdict = tests => tests.length && tests.every(test => test.passed) ? '✅ Passed' : '❌ Failed';
const group = (tests, key) => Map.groupBy(tests, key);

function failures(tests) {
  const failed = tests.filter(test => !test.passed);
  return failed.length ? `\n**Failed**\n\n${failed.map(({ path, error }) => `- ${path.join(' > ')}: ${error}`).join('\n')}\n` : '';
}

function environment({ version, date, node, homebridge }) {
  return `Version ${version}, tested on ${date} with Node.js ${node} and Homebridge ${homebridge}.`;
}

/** Writes a graph for both themes, and returns the Markdown that shows the right one */
function image(name, charts, description) {
  mkdirSync(join(REPOSITORY, 'docs/images'), { recursive: true });
  for (const [theme, svg] of Object.entries(charts)) {
    writeFileSync(join(REPOSITORY, `docs/images/${name}-${theme}.svg`), svg);
  }
  return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/${name}-dark.svg">
  <img alt="${description}" src="images/${name}-light.svg" width="880">
</picture>`;
}

const lines = (files, key) => files.reduce((sum, entry) => sum + (entry[key] ?? 0), 0);

function coverageSection({ files }) {
  const share = (entry, key) => `${percent(entry[key] ?? 0, entry.lines)}%`;
  const total = Object.fromEntries(['lines', 'unit', 'integration', 'together'].map(key => [key, lines(files, key)]));
  const row = (name, entry) => [name, entry.lines, share(entry, 'unit'), share(entry, 'integration'), share(entry, 'together')];
  return `## Test coverage

**What it shows:** which part of the plugin's code runs during the tests. It does not say that the code is right, that is what the tests are for. The settings screen in \`homebridge-ui\` is not measured, and the full system test is done by hand. The integration tests don't open that screen, so they don't use the two files that only work for it: \`receiverOptions.ts\` and \`favorites.ts\`.

${image('test-coverage', coverageChart(files), 'Coverage of each file by the unit and integration tests. The numbers are in the table below.')}

<details>
<summary>The numbers of each file</summary>

${table(['File', 'Lines', 'Unit tests', 'Integration tests', 'Together'],
    [...files.map(entry => row(`[${entry.file.replace('src/', '')}](../${entry.file})`, entry)), row('**All files**', total)])}

</details>`;
}

function unitSection(unit) {
  const rows = [...group(unit.tests, test => test.file)].map(([file, tests]) => {
    const [name, about] = UNIT_TESTS[file] ?? [file, ''];
    return [name, about, `[${file}](../test/${file})`, score(tests)];
  });
  return `## 1. Unit tests

**What it proves:** each part of the plugin does what Denon's documents and recordings of real receivers say. The receivers are simulated, and Homebridge is reduced to its HomeKit library. The [sources](../test/README.md#sources) are listed with the tests.

${environment(unit)}

${image('test-unit', barChart(`${unit.tests.length} unit tests`, 'Number of tests for each part of the plugin',
    rows.map(([name, , file]) => [name, unit.tests.filter(test => file.startsWith(`[${test.file}]`)).length]).sort(([, one], [, two]) => two - one)),
  'Number of unit tests for each part. The numbers are in the table below.')}

${table(['Part', 'What is tested', 'File', 'Result'], rows)}
${failures(unit.tests)}`;
}

/** Every model once, as some are used twice */
function modelsOf(python) {
  const byName = Map.groupBy(allReceivers(readModels(python)), ({ features }) => features.name);
  return [...byName].map(([name, [{ features, control }]]) => ({ name, year: Number(features.year), control }));
}

function integrationSection(integration, receivers) {
  /* The path is: everything > Homebridge 1 > check > receiver, with an extra level after the restart */
  const perReceiver = integration.tests.filter(({ path }) => path.length >= 4);
  const others = integration.tests.filter(({ path }) => path.length < 4);
  const label = test => test.path.at(-1).replace(/ \(.*\)$/, '');
  const checks = [...group(perReceiver, test => test.path.at(-2)).keys()];
  const homes = new Set(receivers.map(({ name }) => name));
  const byReceiver = [...group(perReceiver, label)].sort(([one], [two]) => homes.has(two) - homes.has(one));
  const mark = (tests, check) => {
    const test = tests.find(entry => entry.path.at(-2) === check);
    return test ? (test.passed ? '✅' : '❌') : '–';
  };
  const models = Object.fromEntries(receivers.map(({ name, features }) => [name, features.name]));
  return `## 2. Integration tests

**What it proves:** the parts work together. A script does what the Home app does: it pairs with a real Homebridge that runs the plugin, and controls [fake receivers](../test/fake-denon/fake_denon.py) of ${byReceiver.length - 1} models. It also presses buttons on the receivers, and checks that HomeKit hears about it. [More about this test](../test/integration/README.md).

${environment(integration)}

${image('test-models', modelsChart(modelsOf(process.env.PYTHON), ['Telnet', 'HTTP on port 80', 'HTTP on port 8080']),
    'The tested models by year and by the way the plugin controls them')}

${table(['Receiver', ...checks], byReceiver.map(([name, tests]) => [models[name] ? `${name} (${models[name]})` : name, ...checks.map(check => mark(tests, check))]))}

"–" means that the model does not have this. The six receivers with a model in brackets are also used in the system test.

${table(['For all receivers together', 'Result'], [...group(others, test => test.path.at(-1))].map(([name, tests]) => [name, score(tests)]))}
${failures(integration.tests)}`;
}

const MARKS = { pass: '✅', fail: '❌', skip: '–' };

/** Everything that has to be tested, with the answer if there is one */
function systemItems(system, receivers) {
  return [
    ...[...PREPARATION, ...CLOSING].map(step => ({ step, answer: system.general[step.id] })),
    ...receivers.flatMap(receiver => STEPS.filter(step => !step.skip?.(receiver))
      .map(step => ({ step, receiver, answer: system.receivers[receiver.name]?.[step.id] }))),
  ];
}

function systemVerdict(items) {
  const answered = items.filter(({ answer }) => answer?.result === 'pass' || answer?.result === 'fail').length;
  if (items.some(({ answer }) => answer?.result === 'fail')) {
    return `❌ Failed (${answered} of ${items.length} answered)`;
  }
  return answered === items.length ? '✅ Passed' : answered ? `⏳ Busy (${answered} of ${items.length} answered)` : '⏳ Not tested yet';
}

function systemSection(system, receivers, items) {
  const mark = answer => MARKS[answer?.result] ?? '⏳';
  const general = steps => table(['', 'Do this', 'This should happen', 'Result'],
    steps.map(step => [step.id, `**${step.title}.** ${step.action}`, step.expected, mark(system.general[step.id])]));
  const notes = items.filter(({ answer }) => answer?.note)
    .map(({ step, receiver, answer }) => `- ${MARKS[answer.result] ?? '⏳'} ${receiver ? `${receiver.name}, step ` : ''}${step.id} ${step.title}: ${answer.note}`);
  const steps = STEPS.map(step => {
    const users = receivers.filter(receiver => !step.skip?.(receiver));
    const answers = [...group(users, step.expected)];
    const expected = answers.length === 1 ? ` ${answers[0][0]}`
      : `\n${answers.map(([text, same]) => `  - ${same.map(({ name }) => name).join(', ')}: ${text}`).join('\n')}`;
    return `**${step.id}. ${step.title}**\n\n- Do this: ${step.action}\n- This should happen:${expected}\n`;
  }).join('\n');

  return `## 3. Full system test

**What it proves:** it works for a person, in the real Home app on an iPhone. This is done by hand, and only the tester decides if a step passes. All receivers in this test are fake ones that run on a computer, so it says nothing yet about a real receiver. That is what the [physical system test](#4-physical-system-test) is for.

${system.date ? `Version ${system.version}, tested by ${system.tester} on ${system.date}.` : 'Nobody has done this test yet.'}

### Results

${table(['Receiver', ...STEPS.map(step => `${step.id}. ${step.title}`)], receivers.map(receiver =>
    [receiver.name, ...STEPS.map(step => step.skip?.(receiver) ? '–' : mark(system.receivers[receiver.name]?.[step.id]))]))}

✅ passed, ❌ failed, ⏳ not tested yet, – this model does not have it.

${notes.length ? `**Notes of the tester**\n\n${notes.join('\n')}\n` : ''}
### Test case

You need an iPhone with the test home, and the Mac with the front panels. Close the Home app completely and open it again before you start, and after every restart of Homebridge. If it has more than one home, choose the test home and turn off switching homes automatically. [How to set up the test home](../test/integration/README.md#the-test-home).

${table(['Receiver', 'Like', 'Control', 'Front panel'], receivers.map(({ name, features, control, panel }) =>
    [name, `${features.brand} ${features.name} (${features.year})`, control, panel]))}

#### Before you start

${general(PREPARATION)}

#### For every receiver

Do steps 1 to 10 for one receiver, and then go to the next one. A step only passes if you saw everything that is described.

${steps}
#### At the end

${general(CLOSING)}
`;
}

const PHYSICAL_SECTION = `## 4. Physical system test

⏳ **Still to be done.** Nobody has tested this version with a real Denon receiver yet.

**What it will prove:** the plugin works with real hardware. The fake receivers follow Denon's documents and recordings of real receivers, but some of their behavior is a guess. The [fake receiver](../test/fake-denon/fake_denon.py) lists those guesses at the top.

**How to do it:** connect a real receiver, and do steps 1 to 10 of the [test case](#test-case) with its own buttons in place of the front panel. Pay extra attention to these points:

- Switching the main zone on while zone 2 or 3 is already on.
- Starting HEOS music while the receiver is off, and what the Music switch shows after the receiver goes off.
- Control after a night in standby, and after the receiver was without power.
`;

function render() {
  const [unit, integration, system, coverage] = ['unit.json', 'integration.json', 'system.json', 'coverage.json'].map(read);
  const receivers = readReceivers(process.env.PYTHON);
  const items = systemItems(system, receivers);
  const passedItems = items.filter(({ answer }) => answer?.result === 'pass').length;
  const levels = [
    { name: 'Unit tests', about: 'parts of the plugin', ...count(unit.tests) },
    { name: 'Integration tests', about: 'together with Homebridge', ...count(integration.tests) },
    { name: 'Full system test', about: 'by hand, in the Home app', passed: passedItems, total: items.length },
    { name: 'Code used by the tests', about: 'unit and integration together', passed: lines(coverage.files, 'together'), total: lines(coverage.files, 'lines'), isShare: true },
  ];
  const summary = ({ tests }) => `${count(tests).passed} of ${count(tests).total}`;
  const report = `# Test report

Made by \`npm run test:report\`, so do not change this file by hand.

${image('test-overview', overviewChart(levels), 'Passed tests of each level, and the coverage. The numbers are in the table below.')}

${table(['Level', 'Done by', 'Version', 'Date', 'Tests passed', 'Result'], [
    ['[1. Unit tests](#1-unit-tests)', 'computer', unit.version, unit.date, summary(unit), verdict(unit.tests)],
    ['[2. Integration tests](#2-integration-tests)', 'computer', integration.version, integration.date, summary(integration), verdict(integration.tests)],
    ['[3. Full system test](#3-full-system-test)', 'person', system.version ?? '–', system.date ?? '–',
      `${passedItems} of ${items.length}`, systemVerdict(items)],
    ['[4. Physical system test](#4-physical-system-test)', 'person', '–', '–', '–', '⏳ Still to be done'],
  ])}

**Levels 1 to 3 only use fake receivers.** The physical system test, with a real Denon receiver, is still to be done.

${coverageSection(coverage)}

${unitSection(unit)}
${integrationSection(integration, receivers)}
${systemSection(system, receivers, items)}
${PHYSICAL_SECTION}`;
  writeFileSync(join(REPOSITORY, 'docs/test-report.md'), report.replace(/\n{3,}/g, '\n\n'));
}

const action = process.argv[2];
if (action === '--run') {
  process.exitCode = runTests();
} else {
  /* Also write the report if a test failed, as that is when it matters */
  if (action !== '--render') {
    process.exitCode = process.platform === 'linux' ? runTests() : runInDocker('test/report.js', ['--run']);
  }
  render();
}
