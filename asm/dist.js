#!/usr/bin/env node
/**
 * dist - build everything an operator needs into dist/:
 *
 *   zork-tape.MTF         the installation tape (deck 1)
 *   zork-boot-cards.json  the ZORK1BOOT card deck, for carddata.json
 *   zork-store.csv        the drums and IAS ready to run, for the Store Viewer import
 *   zork-boot.csv         just the console bootstrap and CR1, for the Store Viewer import
 *   zork.txt              the interpreter's IAS words, each with its source line
 *   zork-overlays.txt     the overlays, likewise, with their drum decades
 *
 *   node asm/dist.js [--zf .] [--out dist]
 *
 * Run `node zork2flossie.js zork1.z3 --out out` first (npm run build does both).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { makeTape } = require('./mktape');
const { makeCards } = require('./mkcards');
const G = require('./game');

const args = process.argv.slice(2);
const opt = { zf: path.join(__dirname, '..'), out: path.join(__dirname, '..', 'dist') };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--zf') opt.zf = args[++i];
  else if (args[i] === '--out') opt.out = args[++i];
}
fs.mkdirSync(opt.out, { recursive: true });
const w = (name, text) => { fs.writeFileSync(path.join(opt.out, name), text); console.log(`  ${name}`); };

const t = makeTape({ zf: opt.zf });
const b = t.build;
console.log(b.summary);
console.log(`Tape: ${t.summary}`);
console.log(`Writing ${opt.out}:`);
w(G.file('-tape.MTF'), t.text);
w(G.file('-boot-cards.json'), JSON.stringify(makeCards(), null, '\t') + '\n');
w(G.file('-store.csv'), b.csv);
w(G.file('.txt'), b.prog.text);
w(G.file('-overlays.txt'), Object.entries(b.prog.segText).map(([k, s]) => `# ${k}: drum decade ${b.ovlDrum[k].decade}\n${s}`).join('\n'));

// the console bootstrap alone: IAS 0000-0002 and CR1 = 004000, everything else zero
const L = [];
L.push("Registers,'A','B','C','1','2','3',0,0,0,0");
L.push('0,000000-000000,000000-000000,000000-000000,004000,000000,000000,0,0,0,0');
L.push('IAS Store,0,1,2,3,4,5,6,7,8,9');
const boot = { 0: '390021-001820', 1: '724002-004001', 2: '005820-000000' };
for (let a = 0; a < 200; a++) {
  const r = [];
  for (let k = 0; k < 10; k++) r.push(boot[a * 10 + k] || '000000-000000');
  L.push(a * 10 + ',' + r.join(','));
}
for (let d = 0; d < 3; d++) {
  L.push(`Drum ${d},0,1,2,3,4,5,6,7,8,9`);
  for (let a = 0; a < 1200; a++) L.push(a * 10 + ',' + new Array(10).fill('000000-000000').join(','));
}
w(G.file('-boot.csv'), L.join('\n') + '\n');
