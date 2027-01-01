const fs = require('node:fs');

const HOUR = 60 * 60 * 1000;

function nextRelease(base, published, now = new Date()) {
  if (!/^\d+\.\d+\.\d$/.test(base)) throw new Error(`Invalid upstream tag: ${base}`);
  const suffixes = published
    .map(line => line.trim().split(/\s+/).at(-1).replace(/^refs\/tags\//, ''))
    .filter(tag => tag.startsWith(base) && /^\d{4}$/.test(tag.slice(base.length)))
    .map(tag => Number(tag.slice(base.length)));
  const calendar = Math.floor((now.getTime() - Date.UTC(now.getUTCFullYear(), 0, 0)) / HOUR);
  const next = Math.max(calendar, ...suffixes.map(suffix => suffix + 1));
  if (next > 9999) throw new Error(`No release numbers left for ${base}`);
  return `${base}${String(next).padStart(4, '0')}`;
}

if (require.main === module) {
  try {
    process.stdout.write(`${nextRelease(process.argv[2] ?? '', fs.readFileSync(0, 'utf8').split('\n'))}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { nextRelease };
