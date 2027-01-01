#!/usr/bin/env node
/**
 * gen-memtables - make memtables.asm (the lookup tables mem.asm needs) from the
 * drum layout.
 *
 *   node gen-memtables.js layout.json memtables.asm [--base 0600] [--frames 1100] [--nfr 8]
 *
 * Tables indexed by a hex digit are looked up with function 28, which adds the
 * digit (0-15) to a decimal address: the 1301 adder's excess-six correction
 * turns 10-15 into a proper decimal carry, as long as the address's last digit
 * plus the digit is at most 19 (it can carry one, not two). So a 16-entry table
 * starts at an address ending in 0-4.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
let base = 600, frames = 1100, nfr = 8;
const pos = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--base') base = parseInt(args[++i], 10);
  else if (args[i] === '--frames') frames = parseInt(args[++i], 10);
  else if (args[i] === '--nfr') nfr = parseInt(args[++i], 10);
  else pos.push(args[i]);
}
const [layoutFile, outFile] = pos;
const L = JSON.parse(fs.readFileSync(layoutFile));
const R = L.regions, C = L.constants;
const hex = (n, d) => n.toString(16).toUpperCase().padStart(d, '0');
const dec = (n, d) => String(n).padStart(d, '0');

const out = [];
out.push(`; memtables.asm - made by gen-memtables.js from ${path.basename(layoutFile)}`);
out.push(`NFR     EQU ${nfr}`);
out.push(`FRAMES  EQU ${frames}            ; ${nfr} frames of 60 words: ${frames}-${frames + 60 * nfr - 1}`);
let at = base;
// Tables are packed one after another: function 28 adds a hex digit (0-15) to
// a decimal address correctly whatever the address's last digit is.
out.push(`        ORG ${at}`);
// Tables are queued, then placed so that the short ones fill the gaps the
// 16-entry ones would otherwise leave.
const queue = [];
const table = (name, values, comment) => { queue.push({ name, values, comment, after: [] }); };
const emit = q => {
  out.push(`        ORG ${at}`);
  out.push(`${q.name}:${' '.repeat(Math.max(1, 7 - q.name.length))}; ${q.comment}`);
  for (const v of q.values) out.push(`        WORD ${v}`);
  out.push(...q.after);
  at += q.values.length;
};
const fits = q => (at % 10) + q.values.length - 1 <= 19;   // indexed by a hex digit up to length-1
const placeAll = () => {
  const big = queue.filter(q => q.values.length > 10), small = queue.filter(q => q.values.length <= 10);
  while (big.length || small.length) {
    if (big.length && fits(big[0])) { emit(big.shift()); continue; }
    if (small.length) { emit(small.shift()); continue; }
    at++;                                                  // nothing fits here: leave a gap
  }
};
const d16 = f => Array.from({ length: 16 }, (_, d) => dec(f(d), 12));
table('HEX32', d16(d => 32 * d), '32 x address digit 1, decimal');
table('HEX2', d16(d => 2 * d), '2 x address digit 0, decimal');
table('T0X', d16(d => d >> 2), 'a hex digit div 4 (operand types)');
table('HEX16', d16(d => 16 * d), '16 x a hex digit, decimal');
// Indexed by KB = 2 x the byte in the word (0, 2, 4, 6, 8), so each table uses
// every other word and two tables share ten words. SHW is SHB two on.
const inter = (a, b, fill) => { const t = []; for (let k = 0; k < 5; k++) { t.push(a[k] !== undefined ? a[k] : fill); t.push(b[k] !== undefined ? b[k] : fill); } return t; };
const d12 = n => dec(n, 12);
table('SHB', inter([8, 6, 4, 2, 0].map(d12), ['FF00FFFFFFFF', 'FFFF00FFFFFF', 'FFFFFF00FFFF', 'FFFFFFFF00FF', 'FFFFFFFFFF00'], d12(0)),
  'even words: digits to shift for byte 0-4; odd words (NMB): keep all but that byte');
queue[queue.length - 1].after.push('NMB     EQU SHB+1', 'SHW     EQU SHB+2            ; digits to shift for a word at byte 0-3');
table('NMW', inter(['FF0000FFFFFF', 'FFFF0000FFFF', 'FFFFFF0000FF', 'FFFFFFFF0000'], [0, 1, 2, 3, 4].map(d12), d12(0)),
  'even words: keep all but the word at byte 0-3; odd words (TR): the byte in the word');
queue[queue.length - 1].after.push('TR      EQU NMW+1');
const fr = k => frames + 60 * k;
const per = (name, f, comment) => table(name, Array.from({ length: nfr }, (_, k) => f(k)), comment);
per('TAG', () => '00000000FFFF', 'page in each frame (FFFF = none)');
per('USE', () => dec(0, 12), 'when each frame was last used');
per('DIRTY', () => dec(0, 12), '1 = changed since read');
per('FRADR', k => dec(fr(k), 12), 'frame start');
per('FRWR', k => '80' + dec(fr(k), 4) + '060000', 'write back: 80 frame / 06 decade');
per('FRRD', k => '81' + dec(fr(k), 4) + '060000', 'read a page: 81 frame / 06 decade');
placeAll();
out.push(`        ORG ${at}`);
out.push(`NDYNH:  WORD ${hex(C.dynamicPages, 12)}   ; first page that is not dynamic memory`);
out.push(`KDYN0:  DEC  ${R.imageDynamic.startDecade}             ; decade of dynamic page 0`);
at += 2;
out.push('MEMTEND:');
out.push(`; tables end at ${at - 1}`);
if (at > frames) throw new Error(`tables (${base}-${at - 1}) run into the frames at ${frames}`);
fs.writeFileSync(outFile, out.join('\n') + '\n');
console.log(`${outFile}: tables ${base}-${at - 1}, frames ${frames}-${frames + 60 * nfr - 1}`);
