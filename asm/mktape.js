#!/usr/bin/env node
/**
 * mktape - make the Zork installation tape (an MTF file for deck 1).
 *
 *   node mktape.js [--zf ..] [--out zork-tape.MTF]
 *
 * Block 1    the loader (loader.asm), read into IAS 1820 by the bootstrap
 * Blocks 2-  the drums, 20 decades a block, each led by the 80 order that
 *            writes it to the drum (the loader obeys it)
 * Then       pairs of one-word blocks, 81 1610 20dddd and 80 1610 20cccc, that the
 *            loader obeys to copy dynamic memory for RESTART (to decade KCOPY)
 * Then       the interpreter's IAS words, led by C00000 00aaaa (copy to aaaa)
 * Last       a jump to 0010, which starts Zork
 *
 * The bootstrap, entered on the console at IAS 0000-0002:
 *   0000  390021 001820    read block 1 from deck 1 into 1820
 *   0001  724002 004001    wait for Read Unit Ready, then on to 0002
 *   0002  005820 000000    jump to the loader at 1820
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { build } = require('./build');
const { assemble } = require('./asm1301');
const G = require('./game');

function makeTape(opt = {}) {
  const zf = opt.zf || path.join(__dirname, '..');
  const b = build({ zf });
  const END = 'FFFFFFFFFFFF';
  const blocks = [];
  const check = (w, what) => { if (w === END) throw new Error(`${what} is FFFFFFFFFFFF, which would end its block`); return w; };

  // block 1: the loader
  const ld = assemble([{ file: 'loader.asm', text: fs.readFileSync(path.join(__dirname, 'loader.asm'), 'utf8') }]);
  const la = [...ld.words.keys()].sort((x, y) => x - y);
  if (la[0] !== 1820 || ld.symbols.LEND > 1880) throw new Error('loader must sit in 1820-1879');
  const loader = [];
  for (let a = la[0]; a <= la[la.length - 1]; a++) { const w = ld.words.get(a); loader.push(check(w ? w.l + w.r : '000000000000', `loader word ${a}`)); }
  blocks.push(loader);

  // the drums, from the store file (Zork's data and the overlays)
  const rows = b.csv.split('\n');
  const drum = [];
  for (let d = 0; d < 3; d++) {
    const h = rows.findIndex(r => r.startsWith(`Drum ${d},`));
    for (let a = 0; a < 1200; a++) { const row = rows[h + 1 + a].split(','); for (let k = 1; k <= 10; k++) drum.push(row[k].replace('-', '')); }
  }
  let lastDec = 0;
  // up to the overlays: RESTART's copy of dynamic memory is made by the loader (below)
  for (let w = 0; w < 10 * b.copyDec; w++) if (drum[w] !== '000000000000') lastDec = Math.floor(w / 10);
  for (let d = 0; d <= lastDec; d += 20) {
    const n = Math.min(20, lastDec + 1 - d);
    const blk = ['80' + '1601' + String(n).padStart(2, '0') + String(d).padStart(4, '0')];
    for (let w = 10 * d; w < 10 * (d + n); w++) blk.push(check(drum[w], `drum word ${w}`));
    blocks.push(blk);
  }
  const drumBlocks = blocks.length - 1;

  // RESTART's copy: one-word blocks the loader obeys, reading each run of 20
  // decades of dynamic memory into 1610-1809 and writing it at the copy. (A
  // one-word block fills only 1600-1601, with its order and end marker.)
  const dd = n => String(n).padStart(4, '0');
  for (let k = 0; k < b.nrb; k++) {
    blocks.push(['81' + '1610' + '20' + dd(20 * k)]);
    blocks.push(['80' + '1610' + '20' + dd(b.copyDec + 20 * k)]);
  }
  const copyBlocks = 2 * b.nrb;

  // the interpreter's IAS words below the overlay area, in runs of up to 200
  const ias = [...b.prog.words.keys()].filter(a => a < b.map.OVLA).sort((x, y) => x - y);
  let i = 0, iasWords = 0;
  while (i < ias.length) {
    const start = ias[i];
    const blk = ['C00000' + '00' + String(start).padStart(4, '0')];
    let a = start;
    while (i < ias.length && ias[i] === a && blk.length <= 200) {
      const w = b.prog.words.get(a);
      blk.push(check(w.l + w.r, `IAS word ${a}`));
      a++; i++; iasWords++;
    }
    blocks.push(blk);
  }
  // last: start Zork
  blocks.push(['004010000000']);

  const lines = [];
  for (const blk of blocks) lines.push('**BLOCK START**', ...blk, END, '**BLOCK END**', '');
  const words = blocks.reduce((s, x) => s + x.length + 1, 0);
  const secs = blocks.length * 0.0188 + words * 0.000533 + (drumBlocks + copyBlocks) * 0.018 + 2;
  const summary = `${blocks.length} blocks, ${words} words: the loader (${loader.length} words), ${drumBlocks} drum blocks ` +
    `(decades 0-${lastDec}), ${copyBlocks} copy blocks, ${blocks.length - drumBlocks - copyBlocks - 2} IAS blocks (${iasWords} words), the start. About ${Math.round(secs)} s to load.`;
  return { text: lines.join('\n'), summary, build: b, blocks };
}

module.exports = { makeTape };

if (require.main === module) {
  const args = process.argv.slice(2);
  const opt = { out: path.join(__dirname, G.file('-tape.MTF')) };
  for (let i = 0; i < args.length; i++) { if (args[i] === '--zf') opt.zf = args[++i]; else if (args[i] === '--out') opt.out = args[++i]; }
  const t = makeTape(opt);
  fs.writeFileSync(opt.out, t.text);
  console.log(`${opt.out}: ${t.summary}`);
}
