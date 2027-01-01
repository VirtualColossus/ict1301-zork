#!/usr/bin/env node
/**
 * profile - where does the time go? Builds the interpreter, runs it headless on
 * the simulator's own code with some moves, and shares out the 1301
 * instructions and the simulated time among the labels they were obeyed under.
 *
 *   node profile.js [--sim /path/to/simulator] [--game zork2] ["keys\n..."]
 *
 * The simulator folder can also come from FLOSSIE_SIM. The Flexowriter types
 * instantly here, so the times are computing and drum transfers only. Code in
 * the overlay area (OVLA to FRAMES-1) is counted under the overlay loaded then.
 * Labels include loop labels inside routines, so a routine's time can be
 * split over several of them.
 */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const G = require('./game');
const { build } = require('./build');
const args = process.argv.slice(2);
let sim = process.env.FLOSSIE_SIM || null, keyText = null;
for (let i = 0; i < args.length; i++) { if (args[i] === '--sim') sim = args[++i]; else keyText = args[i]; }
if (!sim) { console.error('usage: node profile.js --sim /path/to/simulator [--game zork2] ["keys"]  (or set FLOSSIE_SIM)'); process.exit(1); }

const b = build({ zf: path.join(__dirname, '..') });
const S = b.prog.symbols, OVLA = b.map.OVLA, FRAMES = b.map.FRAMES;

// the simulator, with no timers: we drive the clock
let OUT = '';
globalThis.postMessage = m => { if (m.action === 'flexoprint') OUT += m.text; };
globalThis.indexedDB = { open: () => ({}), deleteDatabase: () => ({}) };
globalThis.XMLHttpRequest = class { open() {} send() {} };
globalThis.importScripts = (...f) => { for (const x of f) { let c = fs.readFileSync(path.join(sim, x), 'utf8'); if (x === 'flexowriter.js') c = c.replace(/const FLEXO_CHAR_TIME = \d+;/, 'const FLEXO_CHAR_TIME = 1;'); vm.runInThisContext(c, { filename: x }); } };
const log = console.log; console.log = () => {};
vm.runInThisContext(fs.readFileSync(path.join(sim, 'computer.js'), 'utf8'));
const comp = vm.runInThisContext('comp');
clearInterval(comp.ClockTimer); if (comp.persistTimer) clearInterval(comp.persistTimer);

// the store file from the build (Zork's drums, the overlays, the interpreter)
const rows = b.csv.split('\n'); let rowid = 0;
const data = { 'IAS Store': [], 'Drum 0': [], 'Drum 1': [], 'Drum 2': [] };
for (let r = 0; r <= 4; r++) {
  const row = rows[rowid].split(',');
  if (row[0] === 'Registers') { rowid++; data.Registers = rows[rowid]; rowid++; }
  else if (row[0] === 'IAS Store') { for (let a = 0; a < 200; a++) { rowid++; data['IAS Store'].push(rows[rowid]); } rowid++; }
  else if (row[0].startsWith('Drum ')) { for (let a = 0; a < 1200; a++) { rowid++; data[row[0]].push(rows[rowid]); } rowid++; }
}
comp.loadDumpData(data);
comp.flossiemillswitch = 'hex';

// which label an address is under
const labs = Object.entries(S).filter(([, v]) => typeof v === 'number' && v < OVLA).sort((x, y) => x[1] - y[1]);
const ovlLabs = {};   // overlay n -> its labels (from the segments)
const ownerIn = (list, a) => { let o = '?'; for (const [k, v] of list) { if (v <= a) o = k; else break; } return o; };
const cache = {};
const own = a => {
  if (a >= OVLA && a < FRAMES) {
    const n = parseInt(String(comp.IAS.getaddr(S.CUROVL)).slice(-1), 16);
    if (!ovlLabs[n]) {   // the labels on the words of overlay n, from their source lines
      ovlLabs[n] = [];
      for (const w of (b.prog.segments['OV' + n] || new Map()).values())
        for (const line of w.src) { const m = line.match(/^(\w+):/); if (m) ovlLabs[n].push([m[1], w.addr]); }
      ovlLabs[n].sort((x, y) => x[1] - y[1]);
    }
    return 'OV' + n + ':' + ownerIn(ovlLabs[n], a);
  }
  return cache[a] || (cache[a] = ownerIn(labs, a));
};

const keys = [...(keyText || G.keys.play).replace(/\\n/g, '\n')].map(c => c === '\n' ? 'Enter' : c);
let cur = null, last = 0, icount = 0, drumN = 0, drumT = 0;
const t = {}, ic = {};
const lf = comp.loadInstruction.bind(comp);
comp.loadInstruction = (a, j) => { const now = comp.cycles; if (cur !== null) t[cur] = (t[cur] || 0) + now - last; cur = own(a); last = now; return lf(a, j); };
const ex = comp.execute.bind(comp);
comp.execute = () => { icount++; if (cur) ic[cur] = (ic[cur] || 0) + 1; return ex(); };
const dt = comp.drumTransferTime.bind(comp);
comp.drumTransferTime = (...x) => { const r = dt(...x); drumN++; drumT += r; return r; };
let lw = 0;
{ const set = comp.IAS.setaddr.bind(comp.IAS); comp.IAS.setaddr = (a, v) => { lw = comp.cycles; return set(a, v); }; }
comp.setRunning(true);
let n = 0;
while (comp.Running && comp.cycles < 3e9) {
  comp.step();
  if ((++n & 1023) === 0) {
    if (keys.length && comp.FLEXOWRITER.inbuffer.length < 2) comp.FLEXOWRITER.keypress(keys.shift());
    if (!keys.length && !comp.FLEXOWRITER.inbuffer.length && comp.cycles - lw > 2e6) break;
  }
}
console.log = log;
const total = lw;
log(OUT.slice(-300));
log(`\n${G.title}: ${(total / 1e6).toFixed(2)} s simulated (typing excluded), ${icount} 1301 instructions, ` +
  `${drumN} drum transfers taking ${(drumT / 1e6).toFixed(2)} s (${(100 * drumT / total).toFixed(0)}%)`);
log('label            instructions          time');
for (const [k, v] of Object.entries(ic).sort((x, y) => (t[y[0]] || 0) - (t[x[0]] || 0)).slice(0, 40))
  log(`${k.padEnd(16)} ${String(v).padStart(9)} ${(100 * v / icount).toFixed(1).padStart(5)}%  ${((t[k] || 0) / 1e6).toFixed(2).padStart(6)} s ${(100 * (t[k] || 0) / total).toFixed(1).padStart(5)}%`);
process.exit(0);
