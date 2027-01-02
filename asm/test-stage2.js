#!/usr/bin/env node
/**
 * test-stage2 - check the Z-machine memory routines (mem.asm) in the simulator.
 *
 *   node test-stage2.js --sim /path/to/simulator [--zf ..] [--seed 1] [--ops 150]
 *
 * Makes a list of reads and writes (bytes and words, aligned and not, across
 * page boundaries, all over memory so pages are evicted and written back),
 * runs them through RDB/RDW/WRB/WRW headless, then checks every value read and,
 * after MEMFLUSH, the dynamic-memory pages on the drum, against a model.
 * Also writes stage2-store.csv to run the same test in the simulator.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { assemble } = require('./asm1301');

const args = process.argv.slice(2);
const opt = { zf: path.join(__dirname, '..'), sim: process.env.FLOSSIE_SIM || null, seed: 1, ops: 150, hits: false };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--zf') opt.zf = args[++i];
  else if (args[i] === '--sim') opt.sim = args[++i];
  else if (args[i] === '--seed') opt.seed = parseInt(args[++i], 10);
  else if (args[i] === '--ops') opt.ops = parseInt(args[++i], 10);
  else if (args[i] === '--hits') opt.hits = true;   // timing: reads within one page
}
const layoutFile = path.join(opt.zf, 'out/zork1-flossie-layout.json');
const L = JSON.parse(fs.readFileSync(layoutFile));
const R = L.regions, C = L.constants;
const storeCsv = path.join(opt.zf, 'out/zork1-flossie-store.csv');

// ---- memory model, read from the drum image
const rows = fs.readFileSync(storeCsv, 'utf8').split('\n');
const drum0 = [];
for (let d = 0; d < 3; d++) {
  const h = rows.findIndex(r => r.startsWith(`Drum ${d},`));
  for (let a = 0; a < 1200; a++) { const row = rows[h + 1 + a].split(','); for (let b = 1; b <= 10; b++) drum0.push(row[b].replace('-', '')); }
}
// page p at word 60p, five bytes a word in digits 3-12 (digits 1-2 the byte count)
const pageWord = p => 60 * p;
const byteAt = (drum, a) => parseInt(drum[pageWord(a >> 8) + Math.floor((a & 255) / 5)].substr(2 + 2 * ((a & 255) % 5), 2), 16);
const mem = [];
for (let a = 0; a < C.imageBytes; a++) mem.push(byteAt(drum0, a));

// ---- operations
let seed = opt.seed;
const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
const ops = [];        // [op, addr, value]   op: 1 RB, 2 RW, 3 WB, 4 WW
const dynTop = C.dynamicBytes - 2;
const written = [];
for (let i = 0; i < opt.ops && opt.hits; i++) ops.push([i % 2 ? 1 : 2, 0x5000 + rnd(250), 0]);
for (let i = 0; i < opt.ops && !opt.hits; i++) {
  const r = rnd(12);
  let a;
  if (r < 3) { a = rnd(C.imageBytes - 1); ops.push([rnd(2) ? 1 : 2, a, 0]); }                          // anywhere
  else if (r < 5) { a = rnd(dynTop); const v = rnd(65536); ops.push([rnd(2) ? 3 : 4, a, v]); written.push(a); }  // write
  else if (r < 7 && written.length) { a = written[rnd(written.length)]; ops.push([rnd(2) ? 1 : 2, a, 0]); }      // read back
  else if (r < 10) { a = 256 * rnd(C.pages - 1) + 252 + rnd(4); if (a >= C.imageBytes - 1) a = 255; ops.push([2, a, 0]); }  // page edges
  else if (r < 11) { a = 256 * rnd(C.pages - 1) + 5 * rnd(51) + 4; ops.push([2, a, 0]); }                             // word edges
  else { a = 256 * rnd(C.dynamicPages) + 5 * rnd(51) + 4; if (a > dynTop) a = 4; ops.push([4, a, rnd(65536)]); written.push(a); }  // writes across words
}
// straddling a page, a word edge, byte 254-255 (the last full word and the one-byte word), the last dynamic byte
const lastDyn = C.dynamicBytes - 1;
if (!opt.hits) ops.push([4, 255, 0xBEEF], [2, 255, 0], [4, 0x109, 0x1234], [2, 0x109, 0], [4, 0x1FE, 0xCAFE], [2, 0x1FE, 0], [1, 0x1FF, 0],
  [3, lastDyn, 0x5A], [2, lastDyn - 1, 0]);
const expect = [];
for (const [op, a, v] of ops) {
  if (op === 1) expect.push(mem[a]);
  else if (op === 2) expect.push((mem[a] << 8) | mem[a + 1]);
  else if (op === 3) { mem[a] = v & 255; expect.push(null); }
  else { mem[a] = v >> 8; mem[a + 1] = v & 255; expect.push(null); }
}

// ---- driver
const hex = (n, d) => n.toString(16).toUpperCase().padStart(d, '0');
// IAS: program 0100-0599, tables 0600-0869, operations 0870-1099, frames 1100-1519 (seven of 60 words), results 1740+
const OPS = 870, RES = 1740;
if (OPS + ops.length + 1 > 1100 || RES + ops.length > 2000) throw new Error('too many operations (225 at most)');
let driver = `
        ORG 100
START:  CLR  I
LOOP:   MOD  I
        LDB  OPS
        STB  OPW
        HLD  OPW
        JI   1, DONE        ; a zero word ends the list
        LDB  OPW
        SRB  5
        AND  M5
        STB  ZA
        LDB  OPW
        AND  M4
        STB  ZV
        STB  EXPV           ; for reads: the value expected
        LDB  OPW
        SRB  10
        AND  M1
        STB  OPC
        HSUB K1
        JI   1, ORB
        LDB  OPC
        HSUB K2
        JI   1, ORW
        LDB  OPC
        HSUB K3
        JI   1, OWB
        CALL WRW
        J    NEXT
ORB:    CALL RDB
        J    SAVE
ORW:    CALL RDW
        J    SAVE
OWB:    LDB  ZV
        CALL WRB
        J    NEXT
SAVE:   LDB  ZV
        MOD  I
        STB  RES
        HSUB EXPV
        JI   1, NEXT
        DINC ERRS
NEXT:   DINC I
        J    LOOP
DONE:   CALL MEMFLUSH       ; then type PASS or FAIL
        CLR  J
        DLD  ERRS
        JI   1, TLOOP
        DLD  K6
        STB  J
TLOOP:  MOD  J
        LDB  MSG
        STB  CODEX
        HLD  CODEX
        JI   1, TDONE
TWAIT:  JI   67, TGO
        J    TWAIT
TGO:    LDB  CODEX
        TYPE
        DINC J
        J    TLOOP
TDONE:  STOP
MSG:    WORD 0000000000B5   ; PASS
        WORD 00000000003B
        WORD 000000000092
        WORD 0000000000A8
        WORD 0000000000A8
        WORD 000000000000
        WORD 0000000000B5   ; FAIL (from MSG+6)
        WORD 0000000000B9
        WORD 000000000092
        WORD 0000000000B6
        WORD 00000000001A
        WORD 000000000000
J:      DEC  0
K6:     DEC  6
ERRS:   DEC  0
CODEX:  WORD 000000000000
EXPV:   WORD 000000000000
I:      DEC  0
OPW:    WORD 000000000000
OPC:    WORD 000000000000
K2:     DEC  2
K1:     DEC  1              ; (zdata.asm has these in the interpreter)
K3:     DEC  3
K8:     DEC  8
OPS     EQU  ${OPS}
RES     EQU  ${RES}
        ORG  ${OPS}
`;
ops.forEach(([op, a, v], i) => { driver += `        WORD 0${op}${hex(a, 5)}0${hex(expect[i] === null ? v : expect[i], 4)}\n`; });
driver += '        WORD 000000000000\n';

execFileSync('node', [path.join(__dirname, 'gen-memtables.js'), layoutFile, path.join(__dirname, 'memtables.asm'),
  '--base', '600', '--frames', '1100', '--nfr', '7'], { stdio: 'inherit' });
const read = f => ({ file: f, text: fs.readFileSync(path.join(__dirname, f), 'utf8') });
// MEMFLUSH lives in overlay 5 (ovl.asm): take its source and assemble it with the rest
const ovl = fs.readFileSync(path.join(__dirname, 'ovl.asm'), 'utf8').replace(/\r\n/g, '\n');
const mf = ovl.slice(ovl.indexOf('MEMFLUSH: ENTER LMF'), ovl.lastIndexOf('        ENDSEG')) + 'LMF:    WORD 000000000000\n';
const prog = assemble([{ file: 'driver.asm', text: driver }, { file: 'org', text: '        ORG 200\n' }, read('mem.asm'), read('common.asm'),
  { file: 'memflush (from ovl.asm)', text: mf }, read('memtables.asm')]);
const tabEnd = Math.max(...[...prog.words.keys()].filter(a => a >= 600 && a < OPS));
if (prog.symbols.MEMTEND > OPS) throw new Error(`memory tables run to ${prog.symbols.MEMTEND}, into the operations at ${OPS}`);
const codeEnd = Math.max(...[...prog.words.keys()].filter(a => a < 600));
console.log(`assembled: driver and mem.asm 0100-${codeEnd}, tables 0600-${tabEnd}, ${ops.length} operations at ${OPS}`);
fs.writeFileSync(path.join(__dirname, 'stage2.txt'), prog.text);
execFileSync('node', [path.join(opt.zf, 'headless/addprogram.js'), storeCsv, path.join(__dirname, 'stage2.txt'), path.join(__dirname, 'stage2-store.csv'), '--start', '100'], { stdio: 'inherit' });

if (opt.sim) {
  const dumpFile = path.join(__dirname, 'stage2-dump.json');
  execFileSync('node', [path.join(opt.zf, 'headless/flossie-headless.js'), '--sim', opt.sim, '--store', path.join(__dirname, 'stage2-store.csv'),
    '--max-seconds', '120', '--dump', dumpFile], { stdio: 'inherit' });
  const dump = JSON.parse(fs.readFileSync(dumpFile));
  let bad = 0;
  if (dump.running) { console.log('FAIL: did not stop'); bad++; }
  let reads = 0;
  ops.forEach(([op, a], i) => {
    if (expect[i] === null) return;
    reads++;
    const got = parseInt(dump.ias[RES + i], 16);
    if (got !== expect[i] && bad++ < 10) console.log(`FAIL op ${i}: ${['', 'RDB', 'RDW'][op]} ${hex(a, 5)} got ${hex(got, 4)} want ${hex(expect[i], 4)}`);
  });
  // dynamic memory on the drum after MEMFLUSH
  let memBad = 0;
  for (let a = 0; a < C.imageBytes; a++) {
    const got = byteAt(dump.drum, a);
    if (got !== mem[a] && memBad++ < 5) console.log(`FAIL drum byte ${hex(a, 5)}: ${hex(got, 2)} want ${hex(mem[a], 2)}`);
  }
  const writes = ops.length - reads;
  console.log(`${reads} reads, ${writes} writes, ${(dump.cycles / 1e6).toFixed(2)} s simulated`);
  if (bad || memBad) { console.log(`FAIL: ${bad} reads wrong, ${memBad} drum bytes wrong`); process.exit(1); }
  console.log('PASS: every read matches, and the drum holds every write after MEMFLUSH');
}
