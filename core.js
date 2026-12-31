// Reading and counting rules shared by the web page (import buttons) and build\build-data.js (Node).
(function (root) {
'use strict';
const KM_DAY = 1500;      // the tracker's own KM/day limit
const DAY = 864e5;

/* ---------- zip and Excel reading (no libraries). bytes = Uint8Array ---------- */
const utf8 = b => new TextDecoder('utf-8').decode(b);
function unzip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = {};
  let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This file could not be opened. It may be damaged, have a password, or be the wrong kind of file.');
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), n = v.getUint16(p + 28, true),
      x = v.getUint16(p + 30, true), c = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true), name = utf8(b.subarray(p + 46, p + 46 + n));
    out[name] = async () => {
      const s = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), d = b.subarray(s, s + size);
      return method ? new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : utf8(d);
    };
    p += 46 + n + x + c;
  }
  return out;
}
const dec = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&amp;/g, '&');
const colNo = s => { let n = 0; for (const c of s) n = n * 26 + c.charCodeAt(0) - 64; return n; };
async function sheet(bytes, wanted) {
  const z = unzip(bytes), rel = {};
  if (!z['xl/workbook.xml']) throw new Error('This is not an Excel workbook.');
  for (const [x] of (await z['xl/_rels/workbook.xml.rels']()).matchAll(/<Relationship [^>]*>/g)) rel[/Id="([^"]+)"/.exec(x)[1]] = /Target="([^"]+)"/.exec(x)[1];
  const tag = [...(await z['xl/workbook.xml']()).matchAll(/<sheet [^>]*>/g)].map(m => m[0]).find((x, i) => wanted == null ? i === 0 : dec(/name="([^"]+)"/.exec(x)[1]) === wanted);
  if (!tag) throw new Error(`Sheet "${wanted}" not found.`);
  const ss = z['xl/sharedStrings.xml'] ? [...(await z['xl/sharedStrings.xml']()).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m => dec([...(m[1] || '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join(''))) : [];
  const rows = {}, xml = await z['xl/' + rel[/r:id="([^"]+)"/.exec(tag)[1]].replace(/^\/?(xl\/)?/, '')]();
  for (const m of xml.matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    if (!m[4]) continue;
    const v = /<v>([\s\S]*?)<\/v>/.exec(m[4]); if (!v) continue;
    const t = /\bt="(\w+)"/.exec(m[3]), k = t ? t[1] : 'n';
    (rows[+m[2]] ??= {})[colNo(m[1])] = k === 's' ? ss[+v[1]] : k === 'n' ? +v[1] : dec(v[1]);
  }
  const core = z['docProps/core.xml'] ? /<dcterms:modified[^>]*>([^<]+)</.exec(await z['docProps/core.xml']()) : null;
  return { rows, modified: core ? new Date(core[1]).toISOString() : null };
}
const iso = t => new Date(t).toISOString().slice(0, 10);
const serial = n => iso(Date.UTC(1899, 11, 30) + Math.floor(n) * DAY);
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const uid = v => { const s = String(v ?? '').trim(); return /^0*1$/.test(s) ? '001' : s; };

/* ---------- KM chat ---------- */
// Returns the first KM post of each truck on each day after `after`. Driver names are never kept.
function parseChat(text, after, known) {
  const km = {}, unread = [];
  let to = null, lines = 0;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\W*?\[?(\d{4}-\d\d-\d\d),? ([^\]\-]*?)(?:\]| -) [^:]+: (.*)$/.exec(line);
    if (!m) continue;
    lines++;
    if (!to || m[1] > to) to = m[1];
    if (m[1] <= after) continue;
    const body = m[3].replace(/<This message was edited>/i, '').replace(/[\u200e\u200f]/g, '');
    const g = [...body.replace(/(\d)[ ,.](?=\d{3}(?!\d))/g, (x, a, o, s) => /(^|\D)\d{1,3}$/.test(s.slice(0, o + 1)) && !known.has(uid(s.slice(0, o + 1).match(/\d+$/)[0])) ? a : x).matchAll(/\d+/g)].map(x => x[0]);
    const i = g.findIndex(x => known.has(uid(x))), k = g.slice(i + 1).find(x => x.length >= 4 && x.length <= 7);
    if (i < 0 || !k) { if (/\d{4,}/.test(body)) unread.push({ d: m[1], t: m[2].trim(), text: body.trim() }); continue; }
    (km[uid(g[i])] ??= {})[m[1]] ??= +k;     // first post of the day, as a start-of-day reading
  }
  return { km, to, lines, unread };
}
// KM driven = reading minus the last good reading, shown on the day it was read (same as the tracker's "Diff from Prev").
// A reading that goes down, or up by more than 1,500 KM a day, is not counted.
function kmDiffs(byDate) {
  const R = Object.entries(byDate).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([d, v]) => ({ d, v, diff: null, flag: '' }));
  const fits = (a, b) => b.v >= a.v && b.v - a.v <= KM_DAY * Math.max(1, days(a.d, b.d));
  const good = [];
  for (let i = 0; i < R.length; i++) {
    const x = R[i], last = good.at(-1);
    if (!last || fits(last, x)) { good.push(x); continue; }
    const next = R.slice(i + 1, i + 5), withX = next.filter(n => fits(x, n)).length, withLast = next.filter(n => fits(last, n)).length;
    if (withX > withLast) {
      const before = good.at(-2);
      if (before && !last.level && fits(before, x)) { last.flag = 'typo'; good.pop(); good.push(x); }   // the earlier one was the wrong one
      else { x.flag = 'new'; x.level = true; good.push(x); }                                             // odometer or truck changed
    } else x.flag = next.length ? 'typo' : 'check';
  }
  for (let i = 1; i < good.length; i++) if (!good[i].level) good[i].diff = good[i].v - good[i - 1].v;
  return R;
}

/* ---------- reefer hours ---------- */
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
async function readReefer(bytes) {
  const { rows: r, modified } = await sheet(bytes), blocks = [], h = {}, notes = {}, odd = [];
  const heads = Object.keys(r[1] || {}).map(Number).sort((a, b) => a - b);
  for (const c of heads) {
    const m = /^([A-Za-z]{3})[a-z]*[\s-]+(\d{1,2})[\s,-]+(\d{4})/.exec(String(r[1][c]).trim());
    const d = m && MON[m[1].toLowerCase()] ? `${m[3]}-${String(MON[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}` : typeof r[1][c] === 'number' && r[1][c] > 40000 ? serial(r[1][c]) : null;
    if (d) blocks.push({ d, c, h: heads.find(x => x > c && /reefer hours/i.test(r[1][x])) });
    else if (/\d{4}/.test(r[1][c])) odd.push(String(r[1][c]));
  }
  if (!blocks.length) throw new Error('No dates were found in row 1. This does not look like the reefer hours sheet.');
  for (const b of blocks) for (const k of Object.keys(r)) {
    if (+k < 2) continue;
    const id = uid(r[k][b.c]); if (!/^\d{3}$/.test(id)) continue;
    const v = r[k][b.h];
    if (typeof v === 'number') { if (v > 0) (h[id] ??= {})[b.d] = v; }
    else if (v && !/^#|reefer hours/i.test(v)) (notes[id] ??= {})[b.d] = v.trim();
  }
  // A new date column with no hours filled in yet is left out until someone enters a reading.
  const used = new Set(Object.values(h).flatMap(o => Object.keys(o)));
  if (!used.size) throw new Error('No reefer hours were found in this sheet.');
  return { h, notes, dates: [...new Set(blocks.map(b => b.d))].filter(d => used.has(d)).sort(), modified, odd };
}
// Keeps the longest run of readings that never goes down and never rises more than 24 h a day (recent ones win ties).
// The rest are listed as "needs a look" and are not counted.
function hourDiffs(byDate) {
  const R = Object.entries(byDate).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([d, v]) => ({ d, v, diff: null, flag: '' }));
  const best = R.map(() => 1), from = R.map(() => -1);
  let end = 0;
  R.forEach((x, i) => {
    for (let j = 0; j < i; j++) if (x.v >= R[j].v && x.v - R[j].v <= 24 * (days(R[j].d, x.d) + 1) && best[j] + 1 >= best[i]) { best[i] = best[j] + 1; from[i] = j; }
    if (best[i] >= best[end]) end = i;
  });
  const keep = new Set(); for (let i = end; i >= 0 && R.length; i = from[i]) keep.add(i);
  let last = null;
  R.forEach((x, i) => { if (!keep.has(i)) { x.flag = 'check'; return; } if (last) { x.diff = Math.round((x.v - last.v) * 10) / 10; x.since = last.d; } last = x; });
  return R;
}

/* ---------- what the page uses ---------- */
const pack = R => R.map(x => x.flag ? [x.d, x.v, x.diff, x.flag] : [x.d, x.v, x.diff]);
const kmRows = o => pack(kmDiffs(o || {})), hourRows = o => pack(hourDiffs(o || {}));
/* ---------- the Omnitracs "Telematics Diagnostics" file, .csv or .xlsx ----------
   Keeps only truck number -> odometer, and the day (the newest Last Contact Time in the file). Driver names and positions are dropped. */
function csvRows(t) {
  const out = []; let row = [], c = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const x = t[i];
    if (q) { if (x !== '"') c += x; else if (t[i + 1] === '"') { c += '"'; i++; } else q = false; }
    else if (x === '"') q = true;
    else if (x === ',') { row.push(c); c = ''; }
    else if (x === '\n') { row.push(c.replace(/\r$/, '')); out.push(row); row = []; c = ''; }
    else c += x;
  }
  if (c || row.length) { row.push(c.replace(/\r$/, '')); out.push(row); }
  return out;
}
async function readReport(bytes) {
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!zip && bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This is the old Excel format (.xls). Open it in Excel, save it as .xlsx, and choose that file.');
  const all = zip ? Object.entries((await sheet(bytes)).rows).sort((a, b) => a[0] - b[0]).map(x => x[1]) : csvRows(utf8(bytes).replace(/^\uFEFF/, ''));
  const at = all.slice(0, 15).findIndex(r => Object.values(r).some(v => String(v).trim() === 'Equipment ID')), head = at < 0 ? {} : all[at];
  const col = n => Object.keys(head).find(k => String(head[k]).trim() === n), U = col('Equipment ID'), O = col('Odometer'), C = col('Last Contact Time');
  if (U == null || O == null) throw new Error('This is not the Telematics Diagnostics report. It needs the columns Equipment ID and Odometer.');
  const km = {}; let day = null;
  for (const r of all.slice(at + 1)) {
    const id = uid(r[U]), v = Number(r[O]), t = C == null ? '' : r[C];
    if (!/^\d{3}$/.test(id)) continue;
    if (r[O] !== '' && v > 0) km[id] = Math.round(v);
    const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/.exec(t), d = m ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : typeof t === 'number' && t > 40000 ? serial(Math.floor(t)) : null;
    if (d && (!day || d > day)) day = d;
  }
  if (Object.keys(km).length < 15) throw new Error('Only ' + Object.keys(km).length + ' trucks with an odometer were found, so this file does not look complete.');
  return { day, km };
}
/* ---------- the truck report (backup for the chat) ----------
   The chat (and the tracker built from it) is the main source: every KM on the dashboard comes from it. The Omnitracs report,
   one odometer a day at about 9 AM, is only shown next to it in the side-by-side table. It never fills in or changes a chat number.
   km = rows from kmRows, rep = [[date, odometer]] oldest first.
   rk    date -> KM in the report since the report before      stuck  the report has not moved since this date, but the truck has
   used  dates with KM in the report and no good chat number
   off   report minus dash (null = not known)    odd   chat date -> [low, high] the report allows, when the chat number is outside */
function backup(km, rep) {
  const rk = {}, used = {}, odd = {}, good = km.filter(x => !x[3] || x[3] === 'new'), n = rep.length;
  for (let i = 1; i < n; i++) { const v = rep[i][1] - rep[i - 1][1]; if (v >= 0 && v <= KM_DAY * days(rep[i - 1][0], rep[i][0])) rk[rep[i][0]] = v; }
  let s = n - 1, stuck = null; while (s > 0 && rep[s - 1][1] === rep[n - 1][1]) s--;
  if (n > 1) { const g = good.filter(x => x[0] >= rep[s][0] && x[3] !== 'new'); if (g.length > 1 && g.at(-1)[1] - g[0][1] > 30) stuck = rep[s][0]; }
  // what the report allows each chat number to be: between the report before that day and the one after it
  const box = [];
  for (const x of km) {
    const lo = rep.findLast(r => r[0] < x[0]), hi = rep.find(r => r[0] > x[0]), same = rep.find(r => r[0] === x[0]);
    if (!lo || !(hi || same) || (stuck && x[0] >= stuck)) continue;
    box.push({ d: x[0], v: x[1], lo: lo[1], hi: hi ? hi[1] : same[1] + KM_DAY });
  }
  const fit = c => box.filter(b => b.v + c >= b.lo - 10 && b.v + c <= b.hi + 10).length;
  let off = null, best = 0;
  if (box.length > 2) {
    for (const c of [0, ...box.flatMap(b => [(b.lo + b.hi) / 2 - b.v, b.lo - b.v, b.hi - b.v])]) { const k = fit(c); if (k > best) { best = k; off = c; } }
    if (best < box.length * .7) off = null;
  }
  if (off != null) for (const b of box) if (b.v + off < b.lo - 10 || b.v + off > b.hi + 10) odd[b.d] = [Math.round(b.lo - off), Math.round(b.hi - off)];
  const posted = new Set(good.map(x => x[0]));
  for (const [d, v] of Object.entries(rk)) if (v > 0 && !posted.has(d)) used[d] = v;
  return { used, rk, stuck, off, odd };
}
root.KMR = { backup, readReport, unzip, utf8, sheet, serial, days, uid, parseChat, readReefer, kmRows, hourRows };
})(typeof window === 'undefined' ? globalThis : window);
