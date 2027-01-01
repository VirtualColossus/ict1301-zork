#!/usr/bin/env node
/**
 * test-cards - boot Zork from the boot cards, as an operator would, and play.
 *
 *   node test-cards.js --sim /path/to/simulator [--zf ..] [--keys "open mailbox\n..."]
 *
 * Loads the game's tape on deck 1 and a blank tape on deck 2, puts its three
 * boot cards (ZORK1BOOT, ZORK2BOOT or ZORK3BOOT) in the card reader, sets
 * Manual Indicator 29 and the Mill Switch to Hex, presses Initial Orders and Start, types the moves on the Flexowriter,
 * and checks the output against the reference Z-machine.
 */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const { makeCards } = require('./mkcards');
const { makeTape } = require('./mktape');
const { ZRef } = require('./zref');
const G = require('./game');

const args = process.argv.slice(2);
const opt = { zf: path.join(__dirname, '..'), sim: process.env.FLOSSIE_SIM || null, keys: G.keys.cards };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--zf') opt.zf = args[++i];
  else if (args[i] === '--sim') opt.sim = args[++i];
  else if (args[i] === '--keys') opt.keys = args[++i].replace(/\\n/g, '\n');
}
if (!opt.sim) { console.error('usage: node test-cards.js --sim /path/to/simulator'); process.exit(1); }

const tape = makeTape({ zf: opt.zf });
const deck = makeCards();

let out = '';
globalThis.postMessage = m => { if (m.action === 'flexoprint') out += m.text; };
globalThis.indexedDB = { open: () => ({}), deleteDatabase: () => ({}) };
globalThis.XMLHttpRequest = class { open() {} send() {} };
globalThis.importScripts = (...f) => { for (const x of f) { let c = fs.readFileSync(path.join(opt.sim, x), 'utf8'); if (x === 'flexowriter.js') c = c.replace(/const FLEXO_CHAR_TIME = \d+;/, 'const FLEXO_CHAR_TIME = 1000;'); vm.runInThisContext(c, { filename: x }); } };
const log = console.log; console.log = () => {};
vm.runInThisContext(fs.readFileSync(path.join(opt.sim, 'computer.js'), 'utf8'));
const comp = vm.runInThisContext('comp'); clearInterval(comp.ClockTimer); if (comp.persistTimer) clearInterval(comp.persistTimer);
const H = vm.runInThisContext('messageHandlers');

comp.MAGTAPE[1].loadtape(tape.text);
comp.MAGTAPE[2].loadtape('');
comp.CARDREADER.loadcards_done({ cards: deck.cards.slice(), progname: deck.progname, instr: '' });
comp.flossiemillswitch = 'hex';
for (let i = 20; i <= 29; i++) comp.indicators[i] = false;
comp.indicators[29] = true;
H.initorders({ action: 'initorders' });
H.setrunning({ action: 'setrunning', go: true });

const keys = [...opt.keys].map(c => c === '\n' ? 'Enter' : c);
let lastWrite = 0, n = 0, firstOut = null;
{ const set = comp.IAS.setaddr.bind(comp.IAS); comp.IAS.setaddr = (a, v) => { lastWrite = comp.cycles; return set(a, v); }; }
while (comp.Running && comp.cycles < 3e9) {
  comp.step();
  if (firstOut === null && out.length) firstOut = comp.cycles;
  if ((++n & 1023) === 0) {
    if (keys.length && comp.FLEXOWRITER.inbuffer.length < 2) comp.FLEXOWRITER.keypress(keys.shift());
    if (!keys.length && !comp.FLEXOWRITER.inbuffer.length && comp.cycles - lastWrite > 5e6) break;
  }
}
console.log = log;
const ref = new ZRef(opt.zf, { keys: opt.keys });
let r = true; while (r === true && ref.count < 2e6) r = ref.step(); ref.flush();
log(`cards: ${deck.cards.length}, left in the hopper: ${comp.CARDREADER.cardhopper.length}; Zork's first character after ${(firstOut / 1e6).toFixed(1)} s`);
if (out === ref.output) { log(`PASS: booted from cards and tape, then the same output as the reference (${out.length} characters)`); process.exit(0); }
let j = 0; while (j < out.length && out[j] === ref.output[j]) j++;
log(`FAIL at ${j}:\n  1301      ${JSON.stringify(out.slice(Math.max(0, j - 40), j + 30))}\n  reference ${JSON.stringify(ref.output.slice(Math.max(0, j - 40), j + 30))}`);
process.exit(1);
