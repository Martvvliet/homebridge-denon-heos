/*
 * Runs the system test. Every fake receiver needs its own address with the ports of a real one. Linux
 * has those by itself, on other systems the test runs in a Docker container.
 *
 *     npm run test:system
 *     ONLY="HTTP 80" npm run test:system     only the receivers with this in their name
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repository = fileURLToPath(new URL('../../', import.meta.url));
const run = (command, args, cwd = repository) => {
  const { status, error } = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (error?.code === 'ENOENT') {
    console.error(`"${command}" is needed for this test, but it is not installed.`);
  }
  if (status !== 0) {
    process.exit(status ?? 1);
  }
};

if (process.platform === 'linux') {
  run('npm', ['run', 'build']);
  run('npm', ['ci', '--no-audit', '--no-fund'], fileURLToPath(new URL('.', import.meta.url)));
  run(process.execPath, ['--test', '--test-reporter=spec', 'system.test.js'], fileURLToPath(new URL('.', import.meta.url)));
} else {
  /* A copy, as the packages of this computer do not work in the container */
  run('docker', ['run', '--rm', '--init', '--env', `ONLY=${process.env.ONLY ?? ''}`, '--volume', `${repository}:/repository:ro`, 'node:24-bookworm',
    'sh', '-ec', 'mkdir /work && cd /repository && tar -c --exclude=node_modules --exclude=.git . | tar -x -C /work'
    + ' && cd /work && npm ci --no-audit --no-fund && node test/system/run.js']);
}
