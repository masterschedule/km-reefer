// Run by .github/workflows/reefer.yml: turns the downloaded reefer hours sheet into reefer.json (numbers only).
//   node tools/pull-reefer.js <sheet.xlsx> [out.json]
const fs = require('fs'), path = require('path');
require(path.join(__dirname, '..', 'core.js'));
const [, , file, out = path.join(__dirname, '..', 'reefer.json')] = process.argv;
(async () => {
  const s = await globalThis.KMR.readReefer(new Uint8Array(fs.readFileSync(file)));
  const units = Object.keys(s.h).length, last = s.dates.at(-1);
  if (units < 40 || !s.modified) throw new Error('Only ' + units + ' units were found, so this copy is not used.');
  const text = JSON.stringify({ h: s.h, notes: s.notes, dates: s.dates, modified: s.modified });
  const old = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null;
  if (old && old.modified >= s.modified) return console.log('No change. Newest readings ' + last + '.');
  fs.writeFileSync(out, text);
  console.log(`Updated: ${units} units, ${s.dates.length} dates, newest ${last}.`);
})().catch(e => { console.error('Stopped: ' + e.message); process.exit(1); });
