#!/usr/bin/env node
/**
 * test-stage1 - build and check the stage 1 print routine.
 *
 *   node test-stage1.js --zf ../zork2flossie --sim /path/to/simulator [--all]
 *
 * 1. Picks the strings of Zork's opening (banner, release, West of House,
 *    the mailbox), or with --all every string in the strings area.
 * 2. Writes a driver that prints them through PRINTS, and assembles it with
 *    print.asm.
 * 3. Merges the program into the Zork store CSV (stage1-store.csv), ready to
 *    import into the simulator and start.
 * 4. Runs it headless on the simulator's own computer.js and compares what the
 *    Flexowriter typed with the expected text, word-wrapped the same way.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const args = process.argv.slice(2);
const opt = { zf: path.join(__dirname, '..'), sim: process.env.FLOSSIE_SIM || null, all: false, width: 72 };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--zf') opt.zf = args[++i];
  else if (args[i] === '--sim') opt.sim = args[++i];
  else if (args[i] === '--all') opt.all = true;
}
const Z = require(path.join(opt.zf, 'zmachine'));
const F = require(path.join(opt.zf, 'flexo'));
const { assemble } = require('./asm1301');

const st = new Z.Story(fs.readFileSync(path.join(opt.zf, 'zork1.z3')));
const L = JSON.parse(fs.readFileSync(path.join(opt.zf, 'out/zork1-flossie-layout.json')));
const R = L.regions;
const storeCsv = path.join(opt.zf, 'out/zork1-flossie-store.csv');
const rows = fs.readFileSync(storeCsv, 'utf8').split('\n');
const drum = [];
for (let d = 0; d < 3; d++) {
  const h = rows.findIndex(r => r.startsWith(`Drum ${d},`));
  for (let a = 0; a < 1200; a++) { const row = rows[h + 1 + a].split(','); for (let b = 1; b <= 10; b++) drum.push(row[b].replace('-', '')); }
}

// ---- text pointers, found the way the interpreter will find them
const C = L.constants;
// memory: page p at word 60p, five bytes a word in digits 3-12 (digits 1-2 the byte count)
const pageWord = p => 60 * p;
const byte = a => parseInt(drum[pageWord(a >> 8) + Math.floor((a & 255) / 5)].substr(2 + 2 * ((a & 255) % 5), 2), 16);
const word = a => (byte(a) << 8) | byte(a + 1);
function ptrInMemory(a) {
  const i = parseInt((word(a) & 0x7fff).toString(16), 10);
  if (i < 2000) return drum[R.strInline.start + i].substr(6);
  if (i < 5000) return drum[R.strNames.start + i - 2000].substr(0, 6);
  return drum[R.strNames.start + i - 5000].substr(6);
}
function ptrArea(a) { for (let k = 0; k < R.strArea.words; k++) { const w = drum[R.strArea.start + k]; if (parseInt(w.substr(1, 5), 16) === a) return w.substr(6); } throw new Error('no area string ' + a); }
const ptrChar = ch => '0' + String(R.zsciiOut.start + (ch === '\n' ? 13 : ch.charCodeAt(0))).padStart(5, '0');

const code = Z.findCode(st);
const items = [];            // [pointer, expected text]
const inl = a => { for (const r of code.routines) for (const i of r.instrs) if (i.text && i.text.addr === a) return i.text.value; throw new Error('no inline ' + a); };
const addInline = a => items.push([ptrInMemory(a), F.rewrite(inl(a))]);
const addChars = s => { for (const ch of s) items.push([ptrChar(ch), F.printCharText(ch === '\n' ? 13 : ch.charCodeAt(0))]); };
if (opt.all) {
  for (const s of code.strings) { items.push([ptrArea(s.addr), F.rewrite(s.text)]); addChars('\n'); }
} else {
  // V-VERSION, as the game prints it at the start
  addInline(30218);                      // ZORK I: The Great Underground Empire ...
  addInline(30329);                      //  Infocom, Inc. All rights reserved.
  addChars('\n');
  addInline(30357);                      // ZORK is a registered trademark ... Release
  addChars(String(st.release));
  addInline(30413);                      //  / Serial number
  addChars(st.serial + '\n\n');
  const westName = Z.objects(st).find(o => o.name === 'West of House');
  items.push([ptrInMemory(westName.nameAddr), F.rewrite(westName.name)]);
  addChars('\n');
  addInline(40198);                      // You are standing in an open field ...
  addChars('\n');
  addInline(38367);                      // There is a
  const mailbox = Z.objects(st).find(o => o.name === 'small mailbox');
  items.push([ptrInMemory(mailbox.nameAddr), F.rewrite(mailbox.name)]);
  addChars(' here.\n\n');
  const dam = code.strings.find(s => s.text.includes('Flood Control Dam #3'));
  items.push([ptrArea(dam.addr), F.rewrite(dam.text)]);   // long, with quotes, tabs and #
}

// ---- driver
const ABBASE = 1800, BUF = 1950, WB = 1960;
const abbrevDecade = R.abbrevs.start / 10;
const abbrevDecades = Math.ceil(R.abbrevs.words / 10);
if (ABBASE + 10 * abbrevDecades > BUF) throw new Error('abbreviations overlap the buffers');
let driver = `
WIDTH   EQU ${opt.width}
ABBASE  EQU ${ABBASE}
BUF     EQU ${BUF}
WB      EQU ${WB}
BUFMAX  EQU 40
        ORG 100
START:  DRUMRD ABBASE, ${abbrevDecades}, ${abbrevDecade}   ; abbreviations into the IAS
        CLR  PI
LOOP:   MOD  PI
        LDB  PTRS
        STB  TPTR
        HLD  TPTR
        JI   1, DONE
        CALL PRINTS
        DINC PI
        J    LOOP
DONE:   CALL FLUSHW
        CALL NEWLINE
        STOP
PI:     DEC  0
K1:     DEC  1              ; (zdata.asm has these in the interpreter)
K6:     DEC  6
K10:    DEC  10
K20:    WORD 000000000020
K40:    DEC  40
KC0:    WORD 0000000000C0
`;
const ptrStart = 1000;
driver += `        ORG ${ptrStart}\nPTRS:\n` + items.map(([p]) => `        WORD 000000${p}\n`).join('') + '        WORD 000000000000\n';
if (ptrStart + items.length + 1 > ABBASE) throw new Error('too many strings for one run');

const src = [{ file: 'driver.asm', text: driver }, { file: 'print.asm', text: fs.readFileSync(path.join(__dirname, 'print.asm'), 'utf8') + fs.readFileSync(path.join(__dirname, 'common.asm'), 'utf8') }];
src.push({ file: 'org', text: '' });
// print.asm goes after the driver code
src[1].text = '        ORG 200\n' + src[1].text;
const prog = assemble(src);
const maxCode = Math.max(...[...prog.words.keys()].filter(a => a < ptrStart));
console.log(`assembled: driver and print routine 0100-${maxCode}, ${items.length} strings at ${ptrStart}`);
fs.writeFileSync(path.join(__dirname, 'stage1.txt'), prog.text);

// ---- store CSV with the program
execFileSync('node', [path.join(opt.zf, 'headless/addprogram.js'), storeCsv, path.join(__dirname, 'stage1.txt'), path.join(__dirname, 'stage1-store.csv'), '--start', '100'], { stdio: 'inherit' });

// ---- expected output: the same word wrap as print.asm
function wrap(text, width) {
  let out = '', col = 0, pend = false, w = '';
  const flush = () => {
    if (!w) return;
    if (col > 0 && col + w.length + (pend ? 1 : 0) > width) { out += '\n'; col = 0; pend = false; }
    if (pend) { out += ' '; col++; pend = false; }
    out += w; col += w.length; w = '';
  };
  for (const ch of text) {
    if (ch === '\n') { flush(); out += '\n'; col = 0; pend = false; }
    else if (ch === ' ') { flush(); pend = true; }
    else { w += ch; if (w.length >= 40) flush(); }
  }
  flush();
  return out + '\n';
}
const expected = wrap(items.map(x => x[1]).join(''), opt.width);

if (opt.sim) {
  const got = execFileSync('node', [path.join(opt.zf, 'headless/flossie-headless.js'), '--sim', opt.sim, '--store', path.join(__dirname, 'stage1-store.csv'),
    '--max-seconds', opt.all ? '4000' : '600', '--fast-flexo'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 26 });
  fs.writeFileSync(path.join(__dirname, 'stage1-output.txt'), got);
  if (got === expected) console.log(`\nPASS: the Flexowriter output matches (${expected.length} characters)`);
  else {
    let k = 0; while (k < got.length && got[k] === expected[k]) k++;
    console.log(`\nFAIL at character ${k}:\n  got      ${JSON.stringify(got.slice(Math.max(0, k - 40), k + 40))}\n  expected ${JSON.stringify(expected.slice(Math.max(0, k - 40), k + 40))}`);
    process.exit(1);
  }
}
