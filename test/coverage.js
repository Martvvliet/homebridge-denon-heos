/* How much of the plugin the tests use, measured by Node.js itself. The numbers are lines of src/. */
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { REPOSITORY, run } from './docker.js';

const LEVELS = ['unit', 'integration'];

export class Coverage {
  constructor() {
    this.folder = mkdtempSync(join(tmpdir(), 'denon-coverage-'));
  }

  /** Where Node.js writes what a level used */
  folderOf(level) {
    return join(this.folder, level);
  }

  /** Lines of every file, and how many of them each level used, and both together */
  read() {
    for (const level of LEVELS) {
      cpSync(this.folderOf(level), this.folderOf('together'), { recursive: true });
    }
    const files = new Map();
    for (const level of [...LEVELS, 'together']) {
      const reports = join(this.folder, `${level}-report`);
      const status = run(process.execPath, [join(REPOSITORY, 'node_modules/c8/bin/c8.js'), 'report', '--temp-directory', this.folderOf(level),
        '--reports-dir', reports, '--reporter', 'json-summary', '--include', 'src/**', '--include', 'dist/**']);
      if (status) {
        throw new Error('The coverage can not be read');
      }
      for (const [path, { lines }] of Object.entries(JSON.parse(readFileSync(join(reports, 'coverage-summary.json'), 'utf8')))) {
        if (path !== 'total') {
          const file = relative(REPOSITORY, path);
          files.set(file, { ...files.get(file), file, lines: lines.total, [level]: lines.covered });
        }
      }
    }
    const place = file => `${file.split('/').length}${file}`;
    return [...files.values()].sort((one, two) => place(one.file).localeCompare(place(two.file)));
  }

  remove() {
    rmSync(this.folder, { recursive: true, force: true });
  }
}
