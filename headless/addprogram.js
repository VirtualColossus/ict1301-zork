#!/usr/bin/env node
/**
 * addprogram - put a 1301 program into the IAS rows of a Store Viewer CSV and
 * set CR1 to jump to its start, so importing the file and pressing Start runs it.
 *
 *   node addprogram.js store.csv program.txt out.csv [--start 0100]
 *
 * program.txt: one IAS word per line, "aaaa XXXXXX XXXXXX", # for comments
 * (the same format flossie-headless.js reads).
 */
'use strict';
const fs = require('fs');
const args = process.argv.slice(2);
let start = null;
const pos = [];
for (let i = 0; i < args.length; i++) { if (args[i] === '--start') start = parseInt(args[++i], 10); else pos.push(args[i]); }
const [storeFile, progFile, outFile] = pos;
if (!outFile) { console.error('usage: node addprogram.js store.csv program.txt out.csv [--start 0100]'); process.exit(1); }

const rows = fs.readFileSync(storeFile, 'utf8').split('\n');
const iasHeader = rows.findIndex(r => r.startsWith('IAS Store,'));
for (const line of fs.readFileSync(progFile, 'utf8').split('\n')) {
  const t = line.replace(/#.*/, '').trim();
  if (!t) continue;
  const m = t.match(/^(\d{4})\s+([0-9A-Fa-f]{6})\s*([0-9A-Fa-f]{6})$/);
  if (!m) throw new Error('bad program line: ' + line);
  const addr = parseInt(m[1], 10);
  if (addr >= 2000) throw new Error('address beyond the IAS: ' + addr);
  if (start === null) start = addr;
  const r = iasHeader + 1 + Math.floor(addr / 10);
  const cells = rows[r].split(',');
  cells[1 + (addr % 10)] = (m[2] + '-' + m[3]).toUpperCase();
  rows[r] = cells.join(',');
}
// CR1 := jump to start (address digit d gets the jump bit 4)
const cr1 = '00' + (4 + Math.floor(start / 1000)) + String(start % 1000).padStart(3, '0');
const reg = rows[1].split(',');
reg[4] = cr1; reg[5] = '000000'; reg[6] = '000000';
rows[1] = reg.join(',');
fs.writeFileSync(outFile, rows.join('\n'));
console.log(`${outFile}: program from ${progFile} in the IAS, CR1 = ${cr1}`);
