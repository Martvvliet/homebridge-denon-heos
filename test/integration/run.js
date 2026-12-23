/*
 * Runs the integration test.
 *
 *     npm run test:integration
 *     ONLY="HTTP 80" npm run test:integration     only the receivers with this in their name
 */
import { fileURLToPath } from 'node:url';

import { run, runInDocker } from '../docker.js';

const folder = fileURLToPath(new URL('.', import.meta.url));
/* Other options for the test runner, for the report */
const options = process.argv.slice(2);

process.exitCode = process.platform !== 'linux'
  ? runInDocker('test/integration/run.js', options)
  : run('npm', ['run', 'build'])
    || run('npm', ['ci', '--no-audit', '--no-fund'], folder)
    || run(process.execPath, ['--test', ...(options.length ? options : ['--test-reporter=spec']), 'integration.test.js'], folder);
