/*
 * Every fake receiver needs its own address with the ports of a real one. Linux has those by itself.
 * On other systems, this runs a script of the repository in a Docker container.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPOSITORY = fileURLToPath(new URL('../', import.meta.url));

/** Runs a command and returns its status. What it prints is shown. */
export function run(command, args, cwd = REPOSITORY) {
  const { status, error } = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (error?.code === 'ENOENT') {
    console.error(`"${command}" is needed for this test, but it is not installed.`);
  }
  return status ?? 1;
}

/** The container works on a copy, as the packages of this computer do not work there. Only test/results is shared. */
export function runInDocker(script, args = []) {
  return run('docker', ['run', '--rm', '--init', '--env', `ONLY=${process.env.ONLY ?? ''}`,
    '--volume', `${REPOSITORY}:/repository:ro`, '--volume', `${REPOSITORY}/test/results:/results`, 'node:24-bookworm', 'sh', '-ec',
    'mkdir /work && cd /repository && tar -c --exclude=node_modules --exclude=.git --exclude=./test/results . | tar -x -C /work'
    + ` && ln -s /results /work/test/results && cd /work && npm ci --no-audit --no-fund && node ${script} ${args.join(' ')}`]);
}
