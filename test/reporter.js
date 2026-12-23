/* A reporter for the test runner of Node.js: every test with its result as JSON, for test/report.js. */
import { basename } from 'node:path';

export default async function* reporter(source) {
  const tests = [];
  /* The names of the open suites, by level */
  const path = [];
  for await (const { type, data } of source) {
    if (type === 'test:start') {
      path.length = data.nesting;
      path[data.nesting] = data.name;
    } else if ((type === 'test:pass' || type === 'test:fail') && data.details?.type !== 'suite') {
      tests.push({
        file: basename(data.file ?? ''),
        path: [...path.slice(0, data.nesting), data.name],
        passed: type === 'test:pass',
        ...(data.skip !== undefined && { skipped: true }),
        ...(type === 'test:fail' && { error: String(data.details.error?.cause?.message ?? data.details.error?.message).split('\n')[0] }),
      });
    } else if (type === 'test:fail' && data.details?.error?.failureType === 'hookFailed') {
      tests.push({ file: basename(data.file ?? ''), path: [...path.slice(0, data.nesting), data.name], passed: false, error: 'could not start' });
    }
  }
  yield `${JSON.stringify(tests, null, 1)}\n`;
}
