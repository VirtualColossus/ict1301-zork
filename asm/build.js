#!/usr/bin/env node
/**
 * build - assemble the Zork interpreter for Flossie and make a store file.
 *
 *   const b = require('./build').build({ zf, nfr: 4 })
 *
 * Lays out the 2000-word IAS (code from 0010, then the Z-stack, dispatch
 * tables, memory tables, the overlay area, page frames, abbreviations and
 * buffers), assembles in two passes so the overlays can be placed on the drum
 * once their sizes are known, writes the overlays into the free drum area,
 * and writes the store CSV (drums + IAS + CR1) ready to import.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { assemble } = require('./asm1301');
const G = require('./game');

const hex = (n, d) => n.toString(16).toUpperCase().padStart(d, '0');
const dec = (n, d) => String(n).padStart(d, '0');

function build(opt) {
  const dir = __dirname;
  const layoutFile = G.layout(opt.zf);
  const L = JSON.parse(fs.readFileSync(layoutFile));
  const R = L.regions, C = L.constants;
  const nfr = opt.nfr || parseInt(process.env.ZNFR, 10) || 7;

  const nrb = Math.ceil(C.dynamicPages * 6 / 20);
  const read = f => ({ file: f, text: fs.readFileSync(path.join(dir, f), 'utf8') });
  const CODE = 10;
  const make = (ovlSize, ovlDrum, memtSize = 110, tabSize = 120, copyDec = 0) => {
    // IAS from the top down
    const WB = 2000 - 30, BUF = WB - 10;
    const abWords = Math.ceil(R.abbrevs.words / 10) * 10;
    const ABBASE = BUF - abWords;
    const FRAMES = ABBASE - 60 * nfr;
    const OVLA = FRAMES - ovlSize;
    const MEMT = Math.floor((OVLA - memtSize) / 10) * 10;     // tables start on a 0 so their sizes stay put
    const TABLES = Math.floor((MEMT - tabSize) / 10) * 10;
    const ZSTK = TABLES - (opt.stack || 110);
    execFileSync('node', [path.join(dir, 'gen-memtables.js'), layoutFile, path.join(dir, 'memtables.asm'),
      '--base', String(MEMT), '--frames', String(FRAMES), '--nfr', String(nfr)], { stdio: 'ignore' });
    const seps = C.separators.map(s => s.charCodeAt(0));
    while (seps.length < 3) seps.push(seps[0]);
    let ovlt = 'OVLT:   WORD 000000000000   ; overlay n: 81 OVLA / decades, drum decade\n';
    for (const s of ['OV1', 'OV2', 'OV3', 'OV4', 'OV5']) {
      const o = ovlDrum[s] || { decades: 1, decade: 0 };
      ovlt += `        DRUMRD OVLA, ${o.decades}, ${o.decade}\n`;
    }
    const zconst = `; zconst.asm - made by build.js from the layout
WIDTH   EQU ${C.lineWidth}
BUFMAX  EQU 30
ABBASE  EQU ${ABBASE}
BUF     EQU ${BUF}
WB      EQU ${WB}
TABLES  EQU ${TABLES}
ZSTK    EQU ${ZSTK}
OVLA    EQU ${OVLA}
KZSTK:  DEC  ${ZSTK}
KINITPC: WORD ${hex(C.initialPC, 12)}
KGLOBM: WORD ${hex(C.globals - 32, 12)}
KOBJT:  WORD ${hex(C.objectTable, 12)}
KOBJB:  WORD ${hex(C.objectTable + 62 - 9, 12)}
KSTRI:  DEC  ${R.strInline.start}
KSTRN:  DEC  ${R.strNames.start}
KSTRA:  WORD ${hex(C.stringsAreaStart, 12)}
KSTRAT: DEC  ${R.strArea.start}
KNAREA: DEC  ${R.strArea.words}
KZOUT:  DEC  ${R.zsciiOut.start}
KDICT:  DEC  ${R.dictKeys.start}
KNDICT: DEC  ${R.dictKeys.words}
KSEP1:  WORD ${hex(seps[0], 12)}
KSEP2:  WORD ${hex(seps[1], 12)}
KSEP3:  WORD ${hex(seps[2], 12)}
KNDYN:  DEC  ${C.dynamicPages}
NRB     EQU  ${nrb}   ; runs of 20 decades that hold dynamic memory
COPYD   EQU  ${copyDec}   ; drum decade of RESTART's copy of them
KMAGIC: WORD 5A524B32${hex(C.release !== undefined ? C.release : L.story.release, 4)}   ; ZRK2 (the save format) and the release
${ovlt}`;
    fs.writeFileSync(path.join(dir, 'zconst.asm'), zconst);
    const boot = `
        ORG ${CODE}
BOOT:   DRUMRD ABBASE, ${abWords / 10}, ${R.abbrevs.startDecade}   ; abbreviations into the IAS
        J    ZSTART
`;
    const parts = [{ file: 'boot', text: boot }, read('zmach.asm'), read('print.asm'), read('mem.asm'), read('common.asm'),
      read('zdata.asm'), read('zconst.asm'), read('memtables.asm'), read('ztables.asm'), read('ovl.asm')];
    const prog = assemble(parts);
    const map = { CODE, ZSTK, TABLES, MEMT, OVLA, FRAMES, ABBASE, BUF, WB };
    return { prog, map };
  };

  // pass 1: sizes of the overlays and tables
  let { prog, map: map1 } = make(200, {});
  const tabSize = prog.symbols.TABEND - map1.TABLES, memtSize = prog.symbols.MEMTEND - map1.MEMT;
  const sizes = {};
  for (const [k, m] of Object.entries(prog.segments)) sizes[k] = Math.max(...m.keys()) - Math.min(...m.keys()) + 1;
  const ovlSize = Math.ceil(Math.max(...Object.values(sizes)) / 10) * 10;
  // overlays on the drum, from the start of the free area
  const ovlDrum = {};
  let d = Math.ceil(L.free.start / 10);
  for (const k of Object.keys(prog.segments).sort()) { ovlDrum[k] = { decades: Math.ceil(sizes[k] / 10), decade: d }; d += Math.ceil(sizes[k] / 10); }
  // RESTART's copy of dynamic memory (the first nrb x 20 decades), on a multiple of 20 decades
  const copyDec = Math.ceil(d / 20) * 20;
  if ((copyDec + 20 * nrb) * 10 > 36000) throw new Error('the overlays and the copy of dynamic memory do not fit on the drum');
  // pass 2: for real
  const built = make(ovlSize, ovlDrum, memtSize, tabSize, copyDec);
  prog = built.prog;
  const map = built.map;
  const codeEnd = Math.max(...[...prog.words.keys()].filter(a => a < map.ZSTK + (opt.stack || 110)));
  for (let a = map.ZSTK; a < map.TABLES; a++) if (prog.words.has(a)) throw new Error(`code or data at ${a}, inside the Z-stack`);
  const tabEnd = map.TABLES + tabSize - 1, memtEnd = map.MEMT + memtSize - 1;
  if (codeEnd >= map.ZSTK) throw new Error(`code runs into the stack: ends at ${codeEnd}, stack from ${map.ZSTK} (${codeEnd - map.ZSTK + 1} words too many)`);
  for (const [k, m] of Object.entries(prog.segments)) if (Math.max(...m.keys()) >= map.FRAMES) throw new Error(`overlay ${k} too big`);
  if (map.OVLA > 1600 || 1600 + 202 > map.ABBASE) throw new Error('the loader reads tape blocks into 1600-1801, which must be above the IAS words it loads and below the abbreviations');
  const free = map.ZSTK - codeEnd - 1;
  const summary = `IAS: code and data 00${CODE}-${codeEnd} (${free} words spare), Z-stack ${map.ZSTK}-${map.TABLES - 1}, dispatch ${map.TABLES}-${tabEnd}, ` +
    `memory tables ${map.MEMT}-${memtEnd}, overlays ${map.OVLA}-${map.FRAMES - 1}, frames ${map.FRAMES}-${map.ABBASE - 1} (${nfr}), ` +
    `abbreviations ${map.ABBASE}-${map.BUF - 1}, buffers ${map.BUF}-1999\n` +
    `Overlays: ` + Object.keys(ovlDrum).sort().map(k => `${k} ${sizes[k]} words at drum decade ${ovlDrum[k].decade}`).join(', ') +
    `\nRESTART's copy of dynamic memory: drum decades ${copyDec}-${copyDec + 20 * nrb - 1}`;

  // store CSV: the Zork drums, the overlays on the drum, the program in the IAS, CR1
  const rows = fs.readFileSync(G.store(opt.zf), 'utf8').split('\n');
  const setWord = (section, addr, w) => {
    const h = rows.findIndex(r => r.startsWith(section + ','));
    const r = h + 1 + Math.floor(addr / 10);
    const cells = rows[r].split(',');
    cells[1 + (addr % 10)] = w.slice(0, 6) + '-' + w.slice(6);
    rows[r] = cells.join(',');
  };
  for (const w of prog.words.values()) setWord('IAS Store', w.addr, w.l + w.r);
  for (const [k, m] of Object.entries(prog.segments)) {
    const base = Math.min(...m.keys());
    for (const w of m.values()) {
      const dw = ovlDrum[k].decade * 10 + (w.addr - base);
      setWord(`Drum ${Math.floor(dw / 12000)}`, dw % 12000, w.l + w.r);
    }
  }
  // the copy of dynamic memory
  const getWord = (dw) => { const h = rows.findIndex(r => r.startsWith(`Drum ${Math.floor(dw / 12000)},`)); const a = dw % 12000; return rows[h + 1 + Math.floor(a / 10)].split(',')[1 + (a % 10)].replace('-', ''); };
  for (let w = 0; w < 200 * nrb; w++) { const dw = copyDec * 10 + w; setWord(`Drum ${Math.floor(dw / 12000)}`, dw % 12000, getWord(w)); }
  const reg = rows[1].split(',');
  reg[4] = '004' + dec(CODE, 3); reg[5] = '000000'; reg[6] = '000000';
  rows[1] = reg.join(',');
  return { prog, map, summary, csv: rows.join('\n'), ovlDrum, sizes, copyDec, nrb };
}

module.exports = { build };
