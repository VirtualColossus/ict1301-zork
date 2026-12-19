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
out.push(`FRAMES  EQU ${frames}            ; ${nfr} frames of 70 words: ${frames}-${frames + 70 * nfr - 1}`);
let at = base;
// Tables are packed one after another: function 28 adds a hex digit (0-15) to
// a decimal address correctly whatever the address's last digit is.
out.push(`        ORG ${at}`);
const table = (name, values, comment) => {
  // indexed by a hex digit up to values.length-1: last digit of the address + index <= 19
  while ((at % 10) + values.length - 1 > 19) at++;
  out.push(`        ORG ${at}`);
  out.push(`${name}:${' '.repeat(Math.max(1, 7 - name.length))}; ${comment}`);
  for (const v of values) out.push(`        WORD ${v}`);
  at += values.length;
};
const d16 = f => Array.from({ length: 16 }, (_, d) => dec(f(d), 12));
table('T4X', d16(d => 4 * d), '4 x address digit 1');
table('T0X', d16(d => d >> 2), 'address digit 0 div 4');
table('HEX16', d16(d => 16 * d), '16 x a hex digit, decimal');
table('SHB', [6, 4, 2, 0].map(n => dec(n, 12)), 'digits to shift for byte 0-3');
table('SHW', [4, 2, 0].map(n => dec(n, 12)), 'digits to shift for a word at byte 0-2');
table('NMB', ['000000FFFFFF', '0000FF00FFFF', '0000FFFF00FF', '0000FFFFFF00'], 'keep all but byte 0-3');
table('NMW', ['00000000FFFF', '0000FF0000FF', '0000FFFF0000'], 'keep all but the word at byte 0-2');
const fr = k => frames + 70 * k;
const per = (name, f, comment) => table(name, Array.from({ length: nfr }, (_, k) => f(k)), comment);
per('TAG', () => '00000000FFFF', 'page in each frame (FFFF = none)');
per('USE', () => dec(0, 12), 'when each frame was last used');
per('DIRTY', () => dec(0, 12), '1 = changed since read');
per('FRADR', k => dec(fr(k), 12), 'frame start');
per('FRWR', k => '80' + dec(fr(k), 4) + '070000', 'write back: 80 frame / 07 decade');
per('FRRD', k => '81' + dec(fr(k), 4) + '070000', 'read a page: 81 frame / 07 decade');
out.push(`NDYNH:  WORD ${hex(C.dynamicPages, 12)}   ; first page that is not dynamic memory`);
out.push(`KDYN0:  DEC  ${R.imageDynamic.startDecade}             ; decade of dynamic page 0`);
at += 4;
out.push('MEMTEND:');
out.push(`; tables end at ${at - 1}`);
if (at > frames) throw new Error(`tables (${base}-${at - 1}) run into the frames at ${frames}`);
fs.writeFileSync(outFile, out.join('\n') + '\n');
console.log(`${outFile}: tables ${base}-${at - 1}, frames ${frames}-${frames + 70 * nfr - 1}`);
