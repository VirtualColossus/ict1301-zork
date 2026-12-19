#!/usr/bin/env node
/**
 * verify - check a zork2flossie drum image against the original story file by
 * doing every lookup the 1301 interpreter will do, using only the drum words
 * and the layout constants:
 *   memory reads, inline print + skip, print_obj, print_addr on dictionary
 *   words, print_paddr into the strings area, print_char, and the tokeniser's
 *   dictionary search from typed 1301 codes.
 * It also counts the codes actually sent to the Flexowriter (redundant shift
 * codes skipped) to estimate typing time.
 *
 *   node verify.js zork1.z3 out/zork1-flossie-store.csv out/zork1-flossie-layout.json
 */
'use strict';
const fs = require('fs');
const Z = require('./zmachine');
const F = require('./flexo');

const [storyFile, storeFile, layoutFile] = process.argv.slice(2);
const st = new Z.Story(fs.readFileSync(storyFile));
const L = JSON.parse(fs.readFileSync(layoutFile));
const C = L.constants, R = L.regions;

// Read the store file the way the simulator's loadDumpData() does
const rows = fs.readFileSync(storeFile, 'utf8').split('\n');
const drum = [];
for (let d = 0; d < 3; d++) {
  const h = rows.findIndex(r => r.startsWith(`Drum ${d},`));
  for (let a = 0; a < 1200; a++) {
    const row = rows[h + 1 + a].split(',');
    for (let b = 1; b <= 10; b++) drum.push(row[b].replace('-', ''));
  }
}
if (drum.length !== 36000 || drum.some(w => !/^[0-9A-F]{12}$/.test(w))) throw new Error('Bad store file');

let fails = 0;
const fail = m => { if (fails++ < 20) console.log('FAIL ' + m); };

// ---- memory, as the interpreter sees it
const pageWord = p => 70 * p;
const byte = a => { const w = drum[pageWord(a >> 8) + ((a & 255) >> 2)]; const p = 4 + 2 * (a & 3); return parseInt(w.substr(p, 2), 16); };
const word = a => (byte(a) << 8) | byte(a + 1);

// ---- the Flexowriter printer: follows text pointers, abbreviations, skips redundant shifts
const KEY = { L: {}, U: {} };
for (const [ch, k] of Object.entries(F.LOWER)) KEY.L[k] = ch;
for (const [ch, k] of Object.entries(F.UPPER)) KEY.U[k] = ch;
const dev = { shift: null, sent: 0, skipped: 0 };
function printPtr(ptr) {
  let pos = parseInt(ptr[0], 10), addr = parseInt(ptr.substr(1), 10);
  let w = drum[addr];
  const nextCode = () => {
    if (pos === 6) { pos = 0; w = drum[++addr]; }
    const c = parseInt(w.substr(10 - 2 * pos, 2), 16); pos++; return c;
  };
  let out = '';
  for (;;) {
    const c = nextCode();
    if (c === F.EOS) return out;
    if (c >= F.FIRST_ABBREV) {
      const dec = b => 10 * (b >> 4) + (b & 15);
      const n = c === F.EXT_ABBREV ? 40 + dec(nextCode()) : c === F.EXT_ABBREV2 ? 140 + dec(nextCode()) : dec(c - F.FIRST_ABBREV);
      out += printPtr('0' + String(R.abbrevs.start + n).padStart(5, '0')); continue;
    }
    if (c === F.SHIFT_UPPER || c === F.SHIFT_LOWER) {
      const s = c === F.SHIFT_UPPER ? 'U' : 'L';
      if (dev.shift === s) { dev.skipped++; continue; }      // indicator 69 says we're there already
      dev.shift = s; dev.sent++; continue;
    }
    dev.sent++;
    out += c === F.NL ? '\n' : c === F.TAB ? '\t' : c === F.SPACE ? ' ' : KEY[dev.shift][c];
  }
}
const bcdIndex = w => parseInt((w & 0x7fff).toString(16), 10);
function printInMemory(a) {           // the string whose first Z-word is at a
  const i = bcdIndex(word(a));
  if (i < 2000) return { text: printPtr(drum[R.strInline.start + i].substr(6)), len: parseInt(drum[R.strInline.start + i].substr(0, 4), 16) };
  if (i < 5000) return { text: printPtr(drum[R.strNames.start + i - 2000].substr(0, 6)) };
  return { text: printPtr(drum[R.strNames.start + i - 5000].substr(6)) };
}
function printPaddr(p) {
  const a = 2 * p;
  let lo = 0, hi = R.strArea.words - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, w = drum[R.strArea.start + mid];
    const k = parseInt(w.substr(1, 5), 16);
    if (k === a) return printPtr(w.substr(6));
    if (k < a) lo = mid + 1; else hi = mid - 1;
  }
  return null;
}

// ---- 1. memory image matches the story, except the string words and header flags
const code = Z.findCode(st);
const patched = new Set([1]);
const objs = Z.objects(st), dict = Z.dictionary(st);
for (const r of code.routines) for (const i of r.instrs) if (i.text) { patched.add(i.text.addr); patched.add(i.text.addr + 1); }
for (const o of objs) if (o.nameAddr) { patched.add(o.nameAddr); patched.add(o.nameAddr + 1); }
for (const e of dict.entries) { patched.add(e.addr); patched.add(e.addr + 1); }
let diffs = 0;
for (let a = 0; a < C.imageBytes; a++) if (!patched.has(a) && byte(a) !== st.b(a)) diffs++;
if (diffs) fail(diffs + ' memory bytes differ'); else console.log(`ok   memory image: ${C.imageBytes} bytes match (${patched.size} patched)`);
for (let k = 0; k < R.pristine.words; k++) if (drum[R.pristine.start + k] !== drum[R.imageDynamic.start + k]) { fail('pristine copy differs at ' + k); break; }

// ---- 2. inline print / print_ret: text and skip length
let n = 0;
for (const r of code.routines) for (const i of r.instrs) if (i.text) {
  const got = printInMemory(i.text.addr);
  if (got.text !== F.rewrite(i.text.value)) fail(`inline ${i.text.addr}: ${JSON.stringify(got.text)}`);
  if (got.len !== i.text.end - i.text.addr) fail(`inline ${i.text.addr}: skip ${got.len}`);
  n++;
}
console.log(`ok   ${n} inline strings print and skip correctly`);

// ---- 3. print_obj: object entry -> property table -> name
n = 0;
for (const o of objs) {
  const prop = word(C.objectTable + 62 + 9 * (o.n - 1) + 7);
  if (byte(prop) === 0) continue;
  const got = printInMemory(prop + 1).text;
  if (got !== F.rewrite(o.name)) fail(`object ${o.n}: ${JSON.stringify(got)}`);
  n++;
}
console.log(`ok   ${n} object names`);

// ---- 4. print_addr on dictionary words
n = 0;
for (const e of dict.entries) { if (printInMemory(e.addr).text !== F.rewrite(e.text)) fail('dict ' + e.text); n++; }
console.log(`ok   ${n} dictionary words print`);

// ---- 5. print_paddr into the strings area
n = 0;
for (const s of code.strings) { const got = printPaddr(s.addr / 2); if (got !== F.rewrite(s.text)) fail(`area ${s.addr}: ${JSON.stringify(got)}`); n++; }
console.log(`ok   ${n} strings-area strings found by binary search`);

// ---- 6. print_char for every ZSCII character
n = 0;
for (let z = 32; z < 127; z++) {
  const got = printPtr('0' + String(R.zsciiOut.start + z).padStart(5, '0'));
  if (got !== F.printCharText(z)) fail(`print_char ${z}: ${JSON.stringify(got)}`);
  n++;
}
console.log(`ok   ${n} print_char codes`);

// ---- 7. tokeniser: typed 1301 codes -> z-chars -> dictKeys binary search
const TYPE = { '0':'10','1':'11','2':'12','3':'13','4':'14','5':'15','6':'16','7':'17','8':'18','9':'19',
  a:'21',b:'22',c:'23',d:'24',e:'25',f:'26',g:'27',h:'28',i:'29',j:'31',k:'32',l:'33',m:'34',n:'35',o:'36',p:'37',q:'38',r:'39',
  s:'42',t:'43',u:'44',v:'45',w:'46',x:'47',y:'48',z:'49','.':'57',',':'59','-':'54','(':'55',')':'53','/':'56','*':'40','&':'41','$':'51','%':'52','@':'58' };
function lookup(codes1301) {
  const zc = [];
  for (const c of codes1301) {
    const k = drum[R.keyboard.start + parseInt(c, 10)];
    const cnt = parseInt(k[1], 10);
    for (let j = 0; j < cnt; j++) zc.push(parseInt(k.substr(4 + 2 * j, 2), 16));
  }
  while (zc.length < 6) zc.push(5);
  zc.length = 6;
  const w1 = (zc[0] << 10) | (zc[1] << 5) | zc[2], w2 = 0x8000 | (zc[3] << 10) | (zc[4] << 5) | zc[5];
  const key = w1.toString(16).toUpperCase().padStart(4, '0') + w2.toString(16).toUpperCase().padStart(4, '0');
  let lo = 0, hi = R.dictKeys.words - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, w = drum[R.dictKeys.start + mid], k = w.substr(0, 8);
    if (k === key) return parseInt(w.substr(8), 16);
    if (k < key) lo = mid + 1; else hi = mid - 1;
  }
  return 0;
}
n = 0; let untypable = 0;
for (const e of dict.entries) {
  if (![...e.text].every(ch => ch in TYPE)) { untypable++; continue; }
  const got = lookup([...e.text].map(ch => TYPE[ch]));
  if (got !== e.addr) fail(`tokeniser: ${e.text} -> ${got} (want ${e.addr})`);
  n++;
}
// longer words truncate to the same entry
for (const [typed, want] of [['lantern', 'lanter'], ['mailbox', 'mailbo'], ['northeast', 'northe']]) {
  const e = dict.entries.find(x => x.text === want);
  if (lookup([...typed].map(ch => TYPE[ch])) !== e.addr) fail('truncation ' + typed);
}
if (lookup([...'xyzzyq'].map(ch => TYPE[ch])) !== 0) fail('unknown word found');
console.log(`ok   ${n} dictionary words found from typed codes (${untypable} cannot be typed on the Flexowriter)`);

// ---- 8. typing time
dev.sent = 0; dev.skipped = 0; dev.shift = null;
let chars = 0;
for (const s of code.strings) chars += printPaddr(s.addr / 2).length;
console.log(`info strings area: ${chars} characters, ${dev.sent} codes typed (${dev.sent - chars} shifts, ${dev.skipped} redundant shifts skipped) ≈ ${(dev.sent / 10 / 60).toFixed(1)} minutes at 10 cps`);

const header = byte(1);
if (!(header & 0x10) || (header & 0x20)) fail('header flags');
console.log(fails ? `\n${fails} FAILURES` : '\nAll checks passed.');
process.exit(fails ? 1 : 0);
