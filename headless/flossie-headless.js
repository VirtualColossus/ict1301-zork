#!/usr/bin/env node
/**
 * flossie-headless - run the Virtual Flossie simulator's own computer.js in
 * Node, with no browser, so 1301 programs can be tested from the command line.
 *
 *   node flossie-headless.js --sim /path/to/simulator program.txt
 *        [--store store.csv] [--start 0100] [--mill hex|decimal|sterling]
 *        [--keys "TEXT"] [--max-seconds 60] [--trace] [--fast-flexo]
 *
 * --watch ADDR:file   records every value the program stores at IAS ADDR (e.g. a
 *                      program counter it keeps there), one per line, in file.
 * --mag D:file[:ring]  load magnetic tape deck D: an MTF file, or "blank" (a blank tape
 *                      has a writing ring; add ":ring" to fit one to a file tape)
 * --ias A=word,...     put words in the IAS before starting (e.g. a bootstrap)
 * --save-tapes prefix  write each loaded mag tape at the end to prefixD.MTF
 * --tape-loopback     whatever is punched on paper tape is put in the paper tape
 *                      reader, as an operator would carry it across.
 * --dump file.json writes the IAS (0-1999), the drums and the registers after the run.
 * --fast-flexo makes the Flexowriter take 1 ms per character instead of
 * 100 ms, so long print tests finish quickly; everything else is unchanged.
 *
 * program.txt: one IAS word per line, "aaaa XXXXXX XXXXXX" (address, then the
 * left and right instructions or a 12-digit data word). Text after # is a comment.
 *
 * The run stops at a function 11 (stop) or when the simulated time runs out.
 * Everything typed on the Flexowriter goes to stdout; a summary goes to stderr.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ---------------------------------------------------------------- options
const args = process.argv.slice(2);
const opt = { start: null, mill: 'hex', keys: '', maxSeconds: 60, trace: false, fastFlexo: false, dump: null, watch: null, loopback: false, mags: [], ias: [], saveTapes: null };
let progFile = null;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--sim') opt.sim = args[++i];
  else if (a === '--store') opt.store = args[++i];
  else if (a === '--start') opt.start = args[++i];
  else if (a === '--mill') opt.mill = args[++i];
  else if (a === '--keys') opt.keys = args[++i];
  else if (a === '--max-seconds') opt.maxSeconds = parseFloat(args[++i]);
  else if (a === '--trace') opt.trace = true;
  else if (a === '--fast-flexo') opt.fastFlexo = true;
  else if (a === '--dump') opt.dump = args[++i];
  else if (a === '--tape-loopback') opt.loopback = true;
  else if (a === '--mag') {   // D:file[:ring]; the file may have a drive letter (C:/...)
    const m = args[++i].match(/^(\d+):(.+?)(?::(ring))?$/);
    if (!m) { console.error('--mag needs D:file[:ring]'); process.exit(1); }
    opt.mags.push({ deck: +m[1], file: m[2], ring: m[3] });
  }
  else if (a === '--ias') { for (const p of args[++i].split(',')) { const [ad, w] = p.split('='); opt.ias.push([parseInt(ad, 10), w.toUpperCase()]); } }
  else if (a === '--save-tapes') opt.saveTapes = args[++i];
  else if (a === '--watch') {   // ADDR:file, split at the first colon only
    const s = args[++i], c = s.indexOf(':');
    opt.watch = { addr: parseInt(s.slice(0, c), 10), file: s.slice(c + 1), values: [] };
  }
  else progFile = a;
}
if (!opt.sim) { console.error('usage: node flossie-headless.js --sim <simulator dir> program.txt [options]'); process.exit(1); }

// ---------------------------------------------------------------- a Web Worker world for computer.js
const out = [];
const messages = [];
let lastOut = 0;
const punched = [];
let punchedLoaded = 0;
const moveTimes = [];   // [cycles when Enter was taken, cycles of the last output after it]
globalThis.postMessage = msg => {
  if (msg.action === 'punchtapechar') punched.push(parseInt(msg.punchchar, 16));
  if (msg.action === 'flexoprint') { process.stdout.write(msg.text); out.push(msg.text); lastOut = globalThis.__cycles ? globalThis.__cycles() : 0; }
  else if (msg.action === 'log' && opt.trace) console.error('[log] ' + msg.log);
  messages.push(msg.action);
};
globalThis.importScripts = (...files) => {
  for (const f of files) {
    let code = fs.readFileSync(path.join(opt.sim, f), 'utf8');
    // --fast-flexo: 1 ms per character instead of 100 ms, for long tests
    if (opt.fastFlexo && f === 'flexowriter.js') code = code.replace(/const FLEXO_CHAR_TIME = \d+;/, 'const FLEXO_CHAR_TIME = 1000;');
    vm.runInThisContext(code, { filename: f });
  }
};
// drawer.js opens IndexedDB for the card drawers; the drawers aren't needed here
globalThis.indexedDB = { open: () => ({}), deleteDatabase: () => ({}) };
globalThis.XMLHttpRequest = class { open() {} send() {} };

const realLog = console.log;
console.log = (...a) => { if (opt.trace) console.error(...a); };   // the simulator logs a lot
vm.runInThisContext(fs.readFileSync(path.join(opt.sim, 'computer.js'), 'utf8'), { filename: 'computer.js' });
const comp = vm.runInThisContext('comp');
// No timers: we drive the clock ourselves
clearInterval(comp.ClockTimer); comp.ClockTimer = null;
if (comp.persistTimer) { clearInterval(comp.persistTimer); comp.persistTimer = null; }

// ---------------------------------------------------------------- store file (Store Viewer CSV)
if (opt.store) {
  const rows = fs.readFileSync(opt.store, 'utf8').split('\n');
  let rowid = 0;
  const data = { 'IAS Store': [], 'Drum 0': [], 'Drum 1': [], 'Drum 2': [] };
  for (let r = 0; r <= 4; r++) {             // the same parsing as uploadStoreData() in index.htm
    const row = rows[rowid].split(',');
    if (row[0] === 'Registers') { rowid++; data.Registers = rows[rowid]; rowid++; }
    else if (row[0] === 'IAS Store') { for (let a = 0; a < 200; a++) { rowid++; data['IAS Store'].push(rows[rowid]); } rowid++; }
    else if (row[0].startsWith('Drum ')) { for (let a = 0; a < 1200; a++) { rowid++; data[row[0]].push(rows[rowid]); } rowid++; }
  }
  comp.loadDumpData(data);
  console.error(`store loaded from ${opt.store}`);
}

for (const m of opt.mags) {
  if (m.file === 'blank') comp.MAGTAPE[m.deck].loadtape('');
  else comp.MAGTAPE[m.deck].loadtape(fs.readFileSync(m.file, 'utf8'), m.ring === 'ring');
}
for (const [a, w] of opt.ias) comp.IAS.setaddr(a, w);

// ---------------------------------------------------------------- program
let firstAddr = null;
if (progFile) {
  for (const line of fs.readFileSync(progFile, 'utf8').split('\n')) {
    const t = line.replace(/#.*/, '').trim();
    if (!t) continue;
    const m = t.match(/^(\d{4})\s+([0-9A-Fa-f]{6})\s*([0-9A-Fa-f]{6})$/);
    if (!m) throw new Error('bad program line: ' + line);
    const addr = parseInt(m[1], 10);
    comp.IAS.setaddr(addr, (m[2] + m[3]).toUpperCase());
    if (firstAddr === null) firstAddr = addr;
  }
}
const start = opt.start !== null ? parseInt(opt.start, 10) : firstAddr;

if (opt.watch) {
  const set = comp.IAS.setaddr.bind(comp.IAS);
  comp.IAS.setaddr = (a, v) => { if (a === opt.watch.addr) opt.watch.values.push(String(typeof v === 'number' ? v.toString(16) : v).toUpperCase()); return set(a, v); };
}

// ---------------------------------------------------------------- run
comp.flossiemillswitch = opt.mill;
// keys are typed as the program takes them (the Flexowriter holds 32 at most)
const keyq = [...opt.keys.replace(/\\n/g, '\n')].map(ch => ch === '\n' ? 'Enter' : ch);
// jump to the start address; with no program or --start, keep CR1 from the store file
if (start !== null) comp.CR1 = parseInt('00' + (4 + Math.floor(start / 1000)) + String(start % 1000).padStart(3, '0'), 16);
comp.setRunning(true);
const limit = opt.maxSeconds * 1e6;           // cycles are microseconds
const t0 = Date.now();
globalThis.__cycles = () => comp.cycles;
let lastWrite = 0;
{ const set = comp.IAS.setaddr.bind(comp.IAS); comp.IAS.setaddr = (a, v) => { lastWrite = comp.cycles; return set(a, v); }; }
let n = 0, idleStop = false;
while (comp.Running && comp.cycles < limit) {
  comp.step();
  if ((++n & 1023) === 0) {
    if (opt.loopback && punched.length > punchedLoaded) { comp.TAPEREADER.loadtape(punched.slice()); punchedLoaded = punched.length; }
    if (keyq.length && comp.FLEXOWRITER.inbuffer.length < 2) comp.FLEXOWRITER.keypress(keyq.shift());
    // all the keys typed and taken, and nothing stored for 5 s: it is waiting for more
    if (opt.keys && !keyq.length && !comp.FLEXOWRITER.inbuffer.length && comp.cycles - lastWrite > 5e6) { idleStop = true; break; }
  }
}
if (idleStop) console.error(`--- waiting for input; last output at ${(lastOut / 1e6).toFixed(3)} s simulated`);
console.log = realLog;

const secs = comp.cycles / 1e6;
const reg = r => String(typeof r === 'number' ? r.toString(16) : r).toUpperCase().padStart(12, '0');
console.error(`\n--- ${idleStop ? 'waiting for input' : comp.Running ? 'time limit reached' : 'stopped'} after ${secs.toFixed(3)} s simulated (${((Date.now() - t0) / 1000).toFixed(2)} s real)`);
console.error(`A ${reg(comp.regA)}  B ${reg(comp.regB)}  C ${reg(comp.regC)}  CR1 ${comp.CR1.toString(16).padStart(6, '0')}`);
if (punched.length) { console.error(`--- ${punched.length} characters punched`); fs.writeFileSync('punched-tape.txt', String.fromCharCode(...punched)); }
if (opt.saveTapes) for (const m of opt.mags) fs.writeFileSync(`${opt.saveTapes}${m.deck}.MTF`, comp.MAGTAPE[m.deck].savetape());
if (opt.watch) fs.writeFileSync(opt.watch.file, opt.watch.values.join('\n') + '\n');
if (opt.dump) {
  const hx = w => String(typeof w === 'number' ? w.toString(16) : w).toUpperCase().padStart(12, '0');
  const ias = []; for (let a = 0; a < 2000; a++) ias.push(hx(comp.IAS.getaddr(a)));
  const drum = []; for (let d = 0; d < 3; d++) for (let k = 0; k < 1200; k++) for (const w of comp.DRUM[d].getdecade(k)) drum.push(hx(w));
  fs.writeFileSync(opt.dump, JSON.stringify({ ias, drum, regA: reg(comp.regA), regB: reg(comp.regB), regC: reg(comp.regC), cycles: comp.cycles, running: comp.Running }));
}
process.exit(0);
