/* The graphs of the test report, as SVG files in a light and a dark version. */
const THEMES = {
  light: {
    surface: '#ffffff', ink: '#191919', soft: '#666666', line: '#e3e3e3', track: '#efefef',
    series: ['#257de0', '#f47230', '#00b894'], good: '#0aac23', bad: '#dc3c3d',
  },
  dark: {
    surface: '#191919', ink: '#efefef', soft: '#9c9c9c', line: '#383838', track: '#2c2c2c',
    series: ['#338ced', '#e76624', '#00a888'], good: '#0aac23', bad: '#dc3c3d',
  },
};
const FONT = '-apple-system, BlinkMacSystemFont, \'Segoe UI\', Helvetica, Arial, sans-serif';
const WIDTH = 880;
const MARGIN = 28;

/** Rounded down, so 100% really is everything */
export const percent = (part, total) => total ? Math.floor(100 * part / total) : 100;

const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

function text(x, y, value, { fill, size = 13, weight = 400, anchor = 'start' }) {
  return `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${escape(value)}</text>`;
}

/** A bar that starts at the left: square there, and round at its end */
function bar(x, y, width, height, fill) {
  const round = Math.min(4, width / 2);
  return `<path fill="${fill}" d="M${x} ${y}h${width - round}`
    + `a${round} ${round} 0 0 1 ${round} ${round}v${height - 2 * round}a${round} ${round} 0 0 1 ${-round} ${round}h${round - width}z"/>`;
}

function chart(height, title, subtitle, draw) {
  const size = `viewBox="0 0 ${WIDTH} ${height}" width="${WIDTH}" height="${height}"`;
  const label = escape(`${title}. ${subtitle}`);
  return Object.fromEntries(Object.entries(THEMES).map(([name, theme]) => [name,
    `<svg xmlns="http://www.w3.org/2000/svg" ${size} role="img" aria-label="${label}" font-family="${FONT}">
<rect width="${WIDTH}" height="${height}" rx="8" fill="${theme.surface}"/>
${text(MARGIN, 36, title, { fill: theme.ink, size: 18, weight: 600 })}
${text(MARGIN, 58, subtitle, { fill: theme.soft })}
${draw(theme).flat(Infinity).join('\n')}
</svg>
`]));
}

function legend(theme, names, y) {
  let x = MARGIN;
  return names.map((name, index) => {
    const item = [`<circle cx="${x + 5}" cy="${y - 4}" r="5" fill="${theme.series[index]}"/>`, text(x + 16, y, name, { fill: theme.soft })];
    x += 40 + name.length * 7;
    return item;
  });
}

/** One big number for each level: { name, passed, total, unit }. The subtitle tells about the test with real receivers. */
export function overviewChart(levels, subtitle) {
  const width = (WIDTH - 2 * MARGIN) / levels.length;
  const failed = levels.some(({ passed, total, isShare }) => !isShare && passed < total);
  const title = failed ? 'Not all tests have passed' : 'All tests with fake receivers have passed';
  const draw = theme => levels.map(({ name, about, passed, total, isShare }, index) => {
    const x = MARGIN + index * width;
    const length = width - 28;
    const color = isShare ? theme.series[0] : passed === total ? theme.good : theme.bad;
    return [
      text(x, 98, name, { fill: theme.ink, weight: 600 }),
      text(x, 138, isShare ? `${percent(passed, total)}%` : passed, { fill: theme.ink, size: 36, weight: 600 }),
      isShare ? '' : text(x + length, 138, `of ${total}`, { fill: theme.soft, anchor: 'end' }),
      `<rect x="${x}" y="150" width="${length}" height="8" rx="4" fill="${theme.track}"/>`,
      passed ? `<rect x="${x}" y="150" width="${Math.max(8, length * passed / total)}" height="8" rx="4" fill="${color}"/>` : '',
      text(x, 176, about, { fill: theme.soft, size: 12 }),
    ];
  });
  return chart(188, title, subtitle, draw);
}

/** Bars with one number: [name, value] */
export function barChart(title, subtitle, rows) {
  const left = 190;
  const max = Math.max(...rows.map(([, value]) => value));
  return chart(84 + rows.length * 30, title, subtitle, theme => rows.map(([name, value], index) => {
    const y = 78 + index * 30;
    const width = Math.max(4, (WIDTH - left - MARGIN - 50) * value / max);
    return [
      text(left - 12, y + 14, name, { fill: theme.ink, anchor: 'end' }),
      bar(left, y, width, 18, theme.series[0]),
      text(left + width + 8, y + 14, value, { fill: theme.ink, weight: 600 }),
    ];
  }));
}

/** For each file of the plugin: what the unit and integration tests use, on one line from 0 to 100% */
export function coverageChart(files) {
  const left = 244;
  const right = WIDTH - 120;
  const top = 130;
  const position = share => left + (right - left) * share / 100;
  const folders = Map.groupBy(files, ({ file }) => file.split('/').slice(1, -1).join('/'));
  const rows = [...folders].flatMap(([folder, list]) => list.map((entry, index) => ({ ...entry, folder, first: index === 0 })));
  let y = top;
  const placed = rows.map((row, index) => ({ ...row, y: y += index && row.first ? 36 : index ? 24 : 0 }));
  const bottom = y + 18;
  const all = key => files.reduce((sum, entry) => sum + entry[key], 0);
  return chart(bottom + 36, `The tests use ${percent(all('together'), all('lines'))}% of the plugin's code`,
    'Share of the lines in each file that ran during the tests', theme => [
      legend(theme, ['Unit tests', 'Integration tests'], 86),
      text(right + 92, 108, 'Together', { fill: theme.soft, size: 12, anchor: 'end' }),
      [0, 25, 50, 75, 100].map(tick => [
        `<line x1="${position(tick)}" x2="${position(tick)}" y1="${top - 14}" y2="${bottom}" stroke="${theme.line}"/>`,
        text(position(tick), bottom + 18, `${tick}%`, { fill: theme.soft, size: 12, anchor: 'middle' }),
      ]),
      placed.map(({ file, folder, lines, unit = 0, integration = 0, together, y }) => {
        const values = [unit, integration].map(covered => position(100 * covered / lines));
        return [
          text(left - 20, y + 4, `${folder ? `${folder}/` : ''}${file.split('/').at(-1)}`, { fill: theme.ink, anchor: 'end' }),
          `<line x1="${Math.min(...values)}" x2="${Math.max(...values)}" y1="${y}" y2="${y}" stroke="${theme.line}" stroke-width="4"/>`,
          /* The unit tests are a bit bigger, so both can be seen in the same place */
          `<circle cx="${values[0]}" cy="${y}" r="8" fill="${theme.series[0]}" stroke="${theme.surface}" stroke-width="2"/>`,
          `<circle cx="${values[1]}" cy="${y}" r="5" fill="${theme.series[1]}" stroke="${theme.surface}" stroke-width="2"/>`,
          text(right + 92, y + 4, `${percent(together, lines)}%`, { fill: theme.ink, weight: 600, anchor: 'end' }),
        ];
      }),
    ]);
}

/** Every model as a dot above its year: { name, year, control } */
export function modelsChart(models, controls) {
  const years = models.map(({ year }) => year);
  const [first, last] = [Math.min(...years), Math.max(...years)];
  const step = (WIDTH - 2 * MARGIN - 30) / (last - first);
  const byYear = Map.groupBy([...models].sort((one, two) => controls.indexOf(one.control) - controls.indexOf(two.control)), ({ year }) => year);
  const highest = Math.max(...[...byYear.values()].map(list => list.length));
  const bottom = 108 + highest * 24;
  return chart(bottom + 40, `${models.length} models, from ${first} to ${last}`,
    'Every dot is a fake receiver in the integration tests, by the way the plugin controls it', theme => {
      const color = control => theme.series[controls.indexOf(control)];
      return [
        legend(theme, controls, 86),
        `<line x1="${MARGIN}" x2="${WIDTH - MARGIN}" y1="${bottom}" y2="${bottom}" stroke="${theme.line}"/>`,
        Array.from({ length: last - first + 1 }, (_, index) => {
          const x = MARGIN + 15 + index * step;
          return [
            text(x, bottom + 20, first + index, { fill: theme.soft, size: 12, anchor: 'middle' }),
            (byYear.get(first + index) ?? []).map(({ name, control }, level) =>
              `<circle cx="${x}" cy="${bottom - 14 - level * 24}" r="9" fill="${color(control)}"><title>${escape(name)}</title></circle>`),
          ];
        }),
      ];
    });
}
