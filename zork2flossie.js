#!/usr/bin/env node
/**
 * zork2flossie - turn a Z-machine version 3 story file (e.g. Zork I) into a
 * drum image for the Virtual ICT 1301 (Flossie), ready for a 1301 Z-machine
 * interpreter that prints on the Galdor Flexowriter.
 *
 *   node zork2flossie.js zork1.z3 [--out dir] [--width 72] [--code-start N] [--program prog.txt]
 *
 * There is no copy of dynamic memory on the drum: RESTART reloads it from the
 * installation tape on deck 1, which leaves room for Zork II and III.
 *
 * --program puts a 1301 program (lines of "aaaa XXXXXX XXXXXX") into the IAS
 * rows of the store file and sets CR1 to jump to its first address, so the
 * import loads it and Start runs it.
 *
 * What it does
 *  - Packs the game's memory 5 bytes to a 1301 word (digits 3-12, big-endian),
 *    with the number of bytes the word holds less one (4, or 0 for a page's last word) in
 *    digits 1-2.
 *  - Converts every piece of game text to Flexowriter codes with the shift
 *    codes already in place, rewrites punctuation the Flexowriter cannot
 *    print, and compresses the text with its own abbreviations.
 *  - Replaces the first Z-word of every string that stays in memory (inline
 *    print text, object names, dictionary words) with an index to its
 *    Flexowriter text, so the 1301 never decodes Z-characters.
 *  - Leaves the strings area (the end of the story file) out of the memory
 *    image; print_paddr into it is resolved through a sorted table.
 *  - Writes a store file for the Store Viewer's Import/Export IAS & Drums, a layout file for the
 *    interpreter, a report, and a text transcript for proofreading.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Z = require('./zmachine');
const F = require('./flexo');

// ---------------------------------------------------------------- options
const args = process.argv.slice(2);
const opt = { out: 'out', width: 72, abbrevs: 80 };
let storyFile = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') opt.out = args[++i];
  else if (args[i] === '--width') opt.width = parseInt(args[++i], 10);
  else if (args[i] === '--code-start') opt.codeStart = parseInt(args[++i], 10);
  else if (args[i] === '--abbrevs') opt.abbrevs = parseInt(args[++i], 10);
  else if (args[i] === '--program') opt.program = args[++i];
  else storyFile = args[i];
}
if (!storyFile) { console.error('usage: node zork2flossie.js story.z3 [--out dir] [--width 72] [--code-start N]'); process.exit(1); }
const base = path.basename(storyFile).replace(/\.[^.]*$/, '');
fs.mkdirSync(opt.out, { recursive: true });
const log = [];
const say = s => { log.push(s); console.log(s); };

// ---------------------------------------------------------------- analyse
const buf = fs.readFileSync(storyFile);
const st = new Z.Story(buf);
const mem = Buffer.from(buf);           // memory image we will patch
say(`Story: release ${st.release} serial ${st.serial}, ${st.filelen} bytes`);

const code = Z.findCode(st, { codeStart: opt.codeStart });
if (code.missing.length) throw new Error('Routines reached by calls but not found by the scan: ' + code.missing.join(', '));
if (code.stringsEnd !== st.filelen) throw new Error(`Strings area does not end at the end of the file (${code.stringsEnd} vs ${st.filelen})`);
say(`Code ${code.start}-${code.end - 1} (${code.routines.length} routines), strings area ${code.end}-${st.filelen - 1} (${code.strings.length} strings)`);
const objs = Z.objects(st);
const dict = Z.dictionary(st);
say(`${objs.length} objects, ${dict.count} dictionary words (${dict.entryLen}-byte entries)`);

// ---------------------------------------------------------------- collect strings
// kind: inline | name (object name) | dict | area
const strings = [];
for (const r of code.routines) for (const i of r.instrs)
  if (i.text) strings.push({ kind: 'inline', addr: i.text.addr, end: i.text.end, raw: i.text.value });
for (const o of objs) if (o.nameAddr) {
  const z = st.zstring(o.nameAddr);
  strings.push({ kind: 'name', addr: o.nameAddr, end: z.end, raw: z.text });
}
for (const e of dict.entries) strings.push({ kind: 'dict', addr: e.addr, end: e.addr + 4, raw: e.text });
for (const s of code.strings) strings.push({ kind: 'area', addr: s.addr, end: s.end, raw: s.text });

const subst = {};
for (const s of strings) s.text = F.rewrite(s.raw, subst);

// ---------------------------------------------------------------- compress & encode
const uniqueTexts = [...new Set(strings.map(s => s.text))];
const A = F.chooseAbbreviations(uniqueTexts, opt.abbrevs, say);
const abbrevInfo = A.abbrevs.map(a => ({ text: a, finalCase: F.finalCase(a) }));
const compressed = new Map(uniqueTexts.map((t, k) => [t, A.corpus[k]]));

// Abbreviations: one word each. Text area: the unique strings, packed with no gaps.
const abbrevWordsList = A.abbrevs.map(a => { const w = F.packWords(F.encode(a, [], undefined)); if (w.length !== 1) throw new Error('abbreviation too long: ' + a); return w[0]; });
const textCodes = [];
const textPos = new Map();             // key -> code offset in the text area
function place(key, codes) { textPos.set(key, textCodes.length); for (const c of codes) textCodes.push(c); }
for (const t of uniqueTexts) place('T' + t, F.encode(compressed.get(t), abbrevInfo, A.PLACE));

// Round-trip check: decode every string back from its codes
const KEY2CH = { L: {}, U: {} };
for (const [ch, k] of Object.entries(F.LOWER)) KEY2CH.L[k] = ch;
for (const [ch, k] of Object.entries(F.UPPER)) KEY2CH.U[k] = ch;
function decodeCodes(codes, start, state) {
  let s = '';
  for (let p = start; ; p++) {
    const c = codes[p];
    if (c === F.EOS || c === undefined) return s;
    if (c === F.SHIFT_UPPER) { state.c = 'U'; continue; }
    if (c === F.SHIFT_LOWER) { state.c = 'L'; continue; }
    if (c >= F.FIRST_ABBREV) {
      const [n, used] = F.abbrevNumber(codes, p); p += used - 1;
      s += decodeCodes(F.encode(A.abbrevs[n], [], undefined), 0, state); continue;
    }
    if (c === F.NL) { s += '\n'; continue; }
    if (c === F.TAB) { s += '\t'; continue; }
    if (c === F.SPACE) { s += ' '; continue; }
    if (!state.c) throw new Error('character before any shift');
    s += KEY2CH[state.c][c];
  }
}
const decodeAt = off => decodeCodes(textCodes, off, { c: null });
for (const t of uniqueTexts) {
  const back = decodeAt(textPos.get('T' + t));
  if (back !== t) throw new Error('Round trip failed for ' + JSON.stringify(t) + ' -> ' + JSON.stringify(back));
}
say(`Text: ${uniqueTexts.length} unique strings, ${A.abbrevs.length} abbreviations, ${textCodes.length} codes`);

// ---------------------------------------------------------------- string indexes
// Inline strings: BCD index 0000-1999, one table word each.
// Object names and dictionary words: BCD 2000-2999 (high half of a table word)
// and 5000-5999 (low half of the same word).
const bcd = n => parseInt(String(n), 16);
const inl = strings.filter(s => s.kind === 'inline');
const names = strings.filter(s => s.kind === 'name' || s.kind === 'dict');
const area = strings.filter(s => s.kind === 'area').sort((a, b) => a.addr - b.addr);
if (inl.length > 2000) throw new Error('More than 2000 inline strings');
if (names.length > 2000) throw new Error('More than 2000 object names and dictionary words');
inl.forEach((s, k) => { s.index = k; });
const half = Math.ceil(names.length / 2);
names.forEach((s, k) => { s.index = k < half ? 2000 + k : 5000 + (k - half); });

// Patch the memory image: first Z-word := terminator bit | BCD index
for (const s of [...inl, ...names]) {
  const w = st.w(s.addr);
  const nw = (w & 0x8000) | bcd(s.index);
  mem[s.addr] = nw >> 8; mem[s.addr + 1] = nw & 0xff;
}
// Header: no status line (Flexowriter), no split screen
mem[1] = (mem[1] | 0x10) & ~0x20;

// ---------------------------------------------------------------- drum layout
const DRUM_WORDS = 36000;
const drum = new Array(DRUM_WORDS).fill('000000000000');
const layout = { story: { file: path.basename(storyFile), release: st.release, serial: st.serial, length: st.filelen }, regions: {}, constants: {}, formats: {} };
let next = 0;
const alignDecade = a => Math.ceil(a / 10) * 10;
function region(name, words, desc) {
  const start = alignDecade(next);
  if (start + words > DRUM_WORDS) throw new Error(`Drum full placing ${name}`);
  layout.regions[name] = { start, words, end: start + words - 1, startDecade: start / 10, decades: Math.ceil(words / 10), desc };
  next = start + words;
  return start;
}
const hex = (n, d) => n.toString(16).toUpperCase().padStart(d, '0');
const dec = (n, d) => String(n).padStart(d, '0');

// Memory image: bytes 0 .. start of strings area, in 256-byte pages of 52 words
// (51 of five bytes, then one holding byte 255). Every page starts on a decade
// boundary, 60 words (6 decades) apart, so any page is read or written back
// with one 6-decade transfer: page p is at decade 6p. Dynamic memory (the pages
// the game can write) comes first.
const imageBytes = code.end;
const pages = Math.ceil(imageBytes / 256);
const dynPages = Math.ceil(st.staticbase / 256);
const packPage = p => {
  const ws = [];
  for (let k = 0; k < 52; k++) {
    const n = Math.min(5, 256 - 5 * k);          // bytes in this word
    let s = hex(n - 1, 2);
    for (let b = 0; b < 5; b++) { const a = 256 * p + 5 * k + b; s += hex(b < n && a < imageBytes ? mem[a] : 0, 2); }
    ws.push(s);
  }
  return ws;
};
const IMGD = region('imageDynamic', dynPages * 60, `Z-memory pages 0-${dynPages - 1} (bytes 0-${dynPages * 256 - 1}), the ones the game can write: page p at word 60p (decade 6p), 52 words used, 5 bytes per word in digits 3-12 (big-endian), digits 1-2 the number of bytes in the word less one`);
const IMGS = region('imageStatic', (pages - dynPages) * 60, `Z-memory pages ${dynPages}-${pages - 1}, likewise (page p at word 60p)`);
if (IMGS !== IMGD + 60 * dynPages || IMGD !== 0) throw new Error('image pages must start at drum word 0 and run on');
for (let p = 0; p < pages; p++) packPage(p).forEach((w, k) => { drum[60 * p + k] = w; });

// Text area
const textWords = Math.ceil(textCodes.length / 6);
const TXT = region('text', textWords, 'Flexowriter text, six codes per word, first code in digits 11-12');
F.packWords(textCodes).forEach((w, k) => { drum[TXT + k] = w; });
// text pointer: digit 1 = code position in word (0-5), digits 2-6 = drum word address
const tptr = off => String(off % 6) + dec(TXT + Math.floor(off / 6), 5);
const textPtrOf = s => tptr(textPos.get('T' + s.text));

const STRI = region('strInline', inl.length, 'Inline strings by BCD index: digits 1-4 Z length in bytes (hex), 5-6 zero, 7-12 text pointer');
inl.forEach((s, k) => { drum[STRI + k] = hex(s.end - s.addr, 4) + '00' + textPtrOf(s); });
const STRN = region('strNames', half, 'Object names and dictionary words: word (i-2000) holds index i in digits 1-6 and index i+3000 in digits 7-12 (text pointers)');
for (let k = 0; k < half; k++) {
  const a = names[k], b = names[k + half];
  drum[STRN + k] = textPtrOf(a) + (b ? textPtrOf(b) : '000000');
}
const STRA = region('strArea', area.length, 'Strings area, sorted by byte address: digit 1 zero, digits 2-6 byte address (hex), 7-12 text pointer');
area.forEach((s, k) => { drum[STRA + k] = '0' + hex(s.addr, 5) + textPtrOf(s); });
const ABBR = region('abbrevs', A.abbrevs.length, 'Abbreviation n is word n: its codes (at most five) and FF, first code in digits 11-12. Copy to the IAS before printing.');
abbrevWordsList.forEach((w, n) => { drum[ABBR + n] = w; });
const DICT = region('dictKeys', dict.count, 'Dictionary in order: digits 1-8 the encoded word (4 bytes, hex), 9-12 entry address (hex)');
dict.entries.forEach((e, k) => {
  drum[DICT + k] = hex(st.w(e.addr), 4) + hex(st.w(e.addr + 2), 4) + hex(e.addr, 4);
});

// Keyboard: 1301 code (00-59) -> how the tokeniser treats it
// digit 1: class (0 ignore, 1 word char, 2 separator, 3 space, 7 cancel, 9 accept)
// digit 2: number of z-chars (1, 2 or 4); digits 3-4 ZSCII (hex); 5-12 the z-chars, two hex digits each
const KEY_TO_1301 = {
  ' ':'00', '\n':'09', '\t':'02', CANCEL:'07',
  '0':'10','1':'11','2':'12','3':'13','4':'14','5':'15','6':'16','7':'17','8':'18','9':'19',
  a:'21',b:'22',c:'23',d:'24',e:'25',f:'26',g:'27',h:'28',i:'29',j:'31',k:'32',l:'33',m:'34',n:'35',o:'36',p:'37',q:'38',r:'39',
  s:'42',t:'43',u:'44',v:'45',w:'46',x:'47',y:'48',z:'49',
  '*':'40','&':'41','$':'51','%':'52',')':'53','-':'54','(':'55','/':'56','.':'57','@':'58',',':'59',
};
const KEYS = region('keyboard', 60, 'Indexed by 1301 code: class, z-chars and ZSCII for each typed character');
const A2 = Z.A2;
for (const [ch, code1301] of Object.entries(KEY_TO_1301)) {
  let w;
  if (ch === '\n') w = '9' + '0'.repeat(11);
  else if (ch === 'CANCEL') w = '7' + '0'.repeat(11);
  else if (ch === ' ' || ch === '\t') w = '3' + '0' + '20' + '0'.repeat(8);
  else {
    const zs = ch.charCodeAt(0);
    let zc;
    if (/[a-z]/.test(ch)) zc = [ch.charCodeAt(0) - 97 + 6];
    else { const k = A2.indexOf(ch); zc = k >= 2 ? [5, k + 6] : [5, 6, zs >> 5, zs & 31]; }
    const cls = dict.seps.includes(ch) ? '2' : '1';
    w = cls + zc.length + hex(zs, 2) + zc.map(z => hex(z, 2)).join('').padEnd(8, '0');
  }
  drum[KEYS + parseInt(code1301, 10)] = w;
}

// print_char: ZSCII 0-127 -> a one-word Flexowriter string (with its shift)
const ZCH = region('zsciiOut', 128, 'Indexed by ZSCII: Flexowriter codes for print_char/print_num, packed like the text area, ending FF');
for (let z = 0; z < 128; z++) drum[ZCH + z] = F.packWords(F.encode(F.printCharText(z), [], undefined))[0];

layout.free = { start: alignDecade(next), words: DRUM_WORDS - alignDecade(next), desc: 'Free: interpreter code, overlays and anything else' };

// ---------------------------------------------------------------- constants for the interpreter
Object.assign(layout.constants, {
  imageBytes, dynamicBytes: st.staticbase, staticBase: st.staticbase, highMemBase: st.himem,
  pages, dynamicPages: dynPages,
  initialPC: st.initpc, codeStart: code.start, stringsAreaStart: code.end,
  objectTable: st.objtab, globals: st.globals, dictionary: st.dict, dictEntries: dict.start,
  dictEntryLength: dict.entryLen, dictCount: dict.count, separators: dict.seps,
  inlineStrings: inl.length, nameStrings: names.length, nameHalf: half, areaStrings: area.length,
  abbreviations: A.abbrevs.length, textCodes: textCodes.length, lineWidth: opt.width,
});
Object.assign(layout.formats, {
  flexowriter: {
    newline: '00', tab: 'AD', space: '20', shiftUpper: 'B5', shiftLower: 'BC',
    endOfString: 'FF',
    abbrev: 'C0-C9, D0-D9, E0-E9, F0-F9 = abbreviation 0-39 (code minus C0 in hex leaves the number in decimal digits); FE nn = abbreviation 40+nn; FD nn = abbreviation 140+nn (nn decimal)',
    note: 'Codes are the key codes from flexowriter.js with the case bit (40) clear. Each string starts with a shift before its first case-dependent character; skip a shift code when indicator 69 already shows that case.',
  },
  textPointer: 'digit 1 = code position in the word (0 = digits 11-12 ... 5 = digits 1-2); digits 2-6 = drum word address (decimal)',
  stringIndex: 'In memory, the first Z-word of each inline string, object name and dictionary word is (original terminator bit) | BCD index. Index 0000-1999: strInline. 2000-2999: strNames word (i-2000), digits 1-6. 5000-5999: strNames word (i-5000), digits 7-12.',
  inlineSkip: 'Inline print text: after the opcode, PC += strInline digits 1-4 (hex byte length).',
  printPaddr: 'Packed address * 2 = byte address. If >= stringsAreaStart, binary search strArea on digits 2-6.',
  dictionary: 'Tokeniser encodes the typed word as 6 z-chars (pad with 5) into two 16-bit words, sets bit 15 of the second, and binary searches dictKeys on digits 1-8 (hex compare: all keys are positive). Digits 9-12 give the address for the parse table.',
  image: 'Byte address A: page p = A div 256, o = A mod 256, word in page = o div 5, byte = o mod 5 (digits 3-4, 5-6, 7-8, 9-10, 11-12); digits 1-2 hold the number of bytes in the word less one (4, or 0 for word 51). Page p starts at drum word 60p (decade 6p).',
});

// ---------------------------------------------------------------- write outputs
// Store file in the format of the Store Viewer's Import/Export IAS & Drums
// (registers and IAS are written as zeros; the import replaces them too)
const fmt = w => w.slice(0, 6) + '-' + w.slice(6);
const ias = new Array(2000).fill('000000000000');
let cr1 = '000000';
if (opt.program) {
  let first = null;
  for (const line of fs.readFileSync(opt.program, 'utf8').split('\n')) {
    const t = line.replace(/#.*/, '').trim();
    if (!t) continue;
    const mm = t.match(/^(\d{4})\s+([0-9A-Fa-f]{6})\s*([0-9A-Fa-f]{6})$/);
    if (!mm) throw new Error('bad program line: ' + line);
    const a = parseInt(mm[1], 10);
    if (a >= 2000) throw new Error('program address beyond IAS 1999: ' + mm[1]);
    ias[a] = (mm[2] + mm[3]).toUpperCase();
    if (first === null) first = a;
  }
  // jump instruction: function 00, address digit 1 has the jump bit (4) added
  cr1 = '00' + (4 + Math.floor(first / 1000)) + String(first % 1000).padStart(3, '0');
  say(`Program ${path.basename(opt.program)} placed in the IAS; CR1 = ${cr1}`);
}
const csv = [];
csv.push("Registers,'A','B','C','1','2','3',0,0,0,0");
csv.push(`0,000000-000000,000000-000000,000000-000000,${cr1},000000,000000,0,0,0,0`);
csv.push('IAS Store,0,1,2,3,4,5,6,7,8,9');
for (let a = 0; a < 200; a++) csv.push(a * 10 + ',' + ias.slice(a * 10, a * 10 + 10).map(fmt).join(','));
for (let d = 0; d < 3; d++) {
  csv.push(`Drum ${d},0,1,2,3,4,5,6,7,8,9`);
  for (let a = 0; a < 1200; a++) {
    const row = [];
    for (let b = 0; b < 10; b++) row.push(fmt(drum[d * 12000 + a * 10 + b]));
    csv.push(a * 10 + ',' + row.join(','));
  }
}
fs.writeFileSync(path.join(opt.out, base + '-flossie-store.csv'), csv.join('\n') + '\n');
fs.writeFileSync(path.join(opt.out, base + '-flossie-layout.json'), JSON.stringify(layout, null, 2));

// transcript of every string as it will print, for proofreading
const tx = [];
for (const s of strings) if (s.raw !== s.text) tx.push(`${s.kind} ${s.addr}\n  Z: ${JSON.stringify(s.raw)}\n  F: ${JSON.stringify(s.text)}`);
fs.writeFileSync(path.join(opt.out, base + '-punctuation-changes.txt'), tx.join('\n'));

// report
const r = [];
r.push(`# ${base} on Flossie — drum layout`, '');
r.push(`Story file: ${layout.story.file}, release ${st.release}, serial ${st.serial}, ${st.filelen} bytes.`, '');
r.push('| Region | Drum words | Words | Contents |', '|---|---|---|---|');
for (const [n, g] of Object.entries(layout.regions)) r.push(`| ${n} | ${dec(g.start, 5)}–${dec(g.end, 5)} | ${g.words} | ${g.desc} |`);
r.push(`| free | ${dec(layout.free.start, 5)}–35999 | ${layout.free.words} | ${layout.free.desc} |`, '');
r.push('## Punctuation substitutions', '');
r.push('Characters replaced (count over all strings): ' + Object.entries(subst).map(([k, v]) => `\`${JSON.stringify(k)}\` ×${v}`).join(', ') + '.', '');
r.push(`Contractions are written out and possessive apostrophes dropped; ${tx.length} strings changed in total (see ${base}-punctuation-changes.txt).`, '');
r.push('## Log', '', ...log.map(l => '- ' + l));
fs.writeFileSync(path.join(opt.out, base + '-flossie-report.md'), r.join('\n') + '\n');

say(`Drum used up to word ${next - 1}; ${layout.free.words} words free from ${layout.free.start}`);
