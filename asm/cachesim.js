#!/usr/bin/env node
/**
 * cachesim - replay Zork's memory accesses (from the reference Z-machine)
 * against different page-cache designs, counting drum transfers.
 *
 *   node cachesim.js [--game zork2] ["keys\n..."]
 *
 * Memory is five bytes to a drum word, so a page of b bytes takes ceil(b/5)
 * words and starts on a decade boundary: a 256-byte page is 52 words, 60 apart
 * (6 decades), and a frame for it takes 60 IAS words. Transfer times use the
 * simulator's drum: on average half a turn (5.7 ms) to reach the first decade,
 * then 0.57 ms a decade. Changing drum section costs more (up to a turn), which
 * this leaves out, so real times are somewhat longer.
 * The interpreter uses 7 frames of 256 bytes, least recently used.
 */
'use strict';
const path = require('path');
const { ZRef } = require('./zref');
const G = require('./game');
const keys = (process.argv[2] || G.keys.play).replace(/\\n/g, '\n');
const z = new ZRef(path.join(__dirname, '..'), { keys });
const acc = [];   // [addr, write]
const ob = z.b.bind(z), ow = z.w.bind(z), osb = z.sb.bind(z), osw = z.sw.bind(z);
z.b = a => { acc.push([a, 0]); return ob(a); };
z.w = a => { acc.push([a, 0]); acc.push([a + 1, 0]); return ow(a); };
z.sb = (a, v) => { acc.push([a, 1]); return osb(a, v); };
z.sw = (a, v) => { acc.push([a, 1]); acc.push([a + 1, 1]); return osw(a, v); };
z.fetch = function () { acc.push([this.pc, 0]); return this.mem[this.pc++]; };
z.fetchw = function () { acc.push([this.pc, 0]); acc.push([this.pc + 1, 0]); const v = (this.mem[this.pc] << 8) | this.mem[this.pc + 1]; this.pc += 2; return v; };
let r = true;
while (r === true && z.count < 1e6) r = z.step();
console.log(`${G.title}: ${z.count} Z-instructions, ${acc.length} memory accesses`);
const dynBytes = z.C.dynamicBytes;

const decadesFor = pageBytes => Math.ceil(Math.ceil(pageBytes / 5) / 10);
function sim(nfr, pageBytes, policy) {
  const tags = new Array(nfr).fill(-1), dirty = new Array(nfr).fill(false), use = new Array(nfr).fill(0);
  let clock = 0, reads = 0, writes = 0;
  for (const [a, w] of acc) {
    const p = Math.floor(a / pageBytes);
    let f;
    if (policy === 'direct') { f = p % nfr; if (tags[f] !== p) { if (dirty[f]) writes++; reads++; tags[f] = p; dirty[f] = false; } }
    else { f = tags.indexOf(p); if (f < 0) { f = use.indexOf(Math.min(...use)); if (dirty[f]) writes++; reads++; tags[f] = p; dirty[f] = false; } use[f] = ++clock; }
    if (w && a < dynBytes) dirty[f] = true;
  }
  const dec = decadesFor(pageBytes), ms = 5.7 + 0.57 * dec;
  return { reads, writes, total: reads + writes, ias: nfr * dec * 10, secs: (reads + writes) * ms / 1000 };
}
const designs = [[7, 256, 'lru', 'the interpreter'], [5, 256, 'lru', 'until January 2027'], [4, 256, 'lru', 'four bytes a word had room for four'], [4, 256, 'direct', ''],
  [3, 256, 'lru', ''], [6, 256, 'lru', ''], [8, 256, 'lru', ''], [10, 128, 'lru', ''], [12, 128, 'lru', ''],
  [20, 64, 'lru', ''], [24, 64, 'lru', '']];
const base = sim(7, 256, 'lru').total;
console.log('frames x page    policy  IAS words  drum reads + writes = transfers   time     vs now');
for (const [n, pb, pol, note] of designs) {
  const s = sim(n, pb, pol);
  console.log(`${String(n).padStart(2)} x ${String(pb).padStart(3)} bytes  ${pol.padEnd(6)}  ${String(s.ias).padStart(5)}      ` +
    `${String(s.reads).padStart(5)} + ${String(s.writes).padStart(4)} = ${String(s.total).padStart(5)}        ${s.secs.toFixed(1).padStart(5)} s  ` +
    `${(s.total === base ? '' : (s.total > base ? '+' : '') + Math.round(100 * (s.total - base) / base) + '%').padStart(5)}  ${note}`);
}
const cnt = {};
for (const [a] of acc) { const p = a >> 8; cnt[p] = (cnt[p] || 0) + 1; }
console.log(`pages touched: ${Object.keys(cnt).length}; busiest: ` +
  Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([p, c]) => '0x' + (+p).toString(16) + ':' + c).join(' '));
console.log(`globals at 0x${z.C.globals.toString(16)}, objects at 0x${z.C.objectTable.toString(16)}`);
