#!/usr/bin/env node
/**
 * asm1301 - a small assembler for Virtual Flossie programs.
 *
 *   node asm1301.js source.asm [more.asm ...] -o program.txt [-D NAME=value ...]
 *
 * Output: one IAS word per line, "aaaa XXXXXX XXXXXX  # source", the format read by
 * addprogram.js and flossie-headless.js.
 *
 * Two instructions go in each word. A label always starts a new word (jumps
 * enter a word at its left half); an unfilled right half becomes 000000 (do nothing).
 *
 * Source syntax (case-insensitive mnemonics, ; comments):
 *   NAME  EQU  value          symbol (decimal number, or another symbol, +/- n)
 *         ORG  addr           continue assembling at addr (starts a new word)
 *         ALIGN n             continue at the next address that is a multiple of n
 *         TALIGN m            move on until the address's last digit + m <= 19.
 *                             Function 28 adds a hex digit to a decimal address
 *                             correctly only while last digit + digit <= 19
 *                             (the adder carries one, not two), so a table
 *                             indexed by a hex digit up to m starts here.
 *         SEGMENT name        start an overlay: its words are kept apart from the
 *                             main program (to be put on the drum) and may share
 *                             IAS addresses with other overlays; ORG sets where
 *                             it runs. Labels are shared with the main program.
 *         ENDSEG              back to the main program, where it left off
 * label:  mnemonic operand
 *         WORD hex12          a data word (12 hex digits, '-' allowed; or =symbol for 00000000aaaa)
 *         DEC  n              a data word holding the decimal number n
 *         RES  n              n words of zeros
 *
 * Instructions (a = IAS address, decimal or symbol):
 *   LDB a  37  B := (a)              STB a  42  (a) := B         STA a  41  (a) := A
 *   CLR a  40  (a) := 0              AND a  35  B := B and (a)   OR  a  36  B := (a) := B or (a)
 *   DLD a  60  B := (a)    decimal   DADD a 62  B += (a)         DSUB a 63  B -= (a)
 *   DINC a 66  (a) += 1    decimal   DDEC a 67  (a) -= 1
 *   HLD a  70  B := (a)    mill      HADD a 72  B += (a)         HSUB a 73  B -= (a)
 *   DCMP a 68, HCMP a 78   A := (a) - B, decimal or mill: sets indicators 1-3, B unchanged
 *   COPY a,n,b  45: n words (1-20) from a to b (whole word)
 *   SRB n  57  shift B right n digits, zeros in
 *   SLB n  55  shift B left n digits, zeros in
 *   SRBC n 59  shift B right n digits, zeros in; the n digits shifted out go to
 *              the bottom of C and the rest of C is cleared (Flossie only)
 *   STC a  43  (a) := C
 *   MOD a  28  add the low 6 digits of (a) to the next instruction (always a left half;
 *              the instruction after it is placed in the same word's right half)
 *   TYPE      38 0057  type out the code in B digits 11-12
 *   JW label  a whole word holding a jump (for jump tables)
 *   DBL xxxxxx, a  a whole word: a double-length order (tape read/write) with
 *               IAS address a in its second half
 *   J label   00 4aaa  jump           JI ind,label  ind 4aaa  jump if indicator set
 *   SET ind   ind 8000                UNSET ind     ind 9000
 *   CALL label  jump from a left half (link left in A); the instruction after it
 *               goes in the same word's right half and is obeyed on return
 *   ENTER link  41 link: first instruction of a subroutine
 *   RET link    jump to the link word saved by ENTER
 *   DRUMRD a,count,decade   81: drum decades -> IAS (whole word)
 *   DRUMWR a,count,decade   80: IAS -> drum decades (whole word)
 *   STOP      11 0000                 NOP       000000
 *   RAW xxxxxx  any instruction as 6 hex digits
 */
'use strict';
const fs = require('fs');

const args = process.argv.slice(2);
const files = [];
let outFile = null;
const defs = {};
for (let i = 0; i < args.length; i++) {
  if (args[i] === '-o') outFile = args[++i];
  else if (args[i] === '-D') { const [k, v] = args[++i].split('='); defs[k.toUpperCase()] = v; }
  else files.push(args[i]);
}

function assemble(src, predefined = {}) {
  const lines = [];
  for (const { text, file } of src)
    text.split('\n').forEach((l, n) => lines.push({ text: l, where: `${file}:${n + 1}` }));

  const syms = {};
  for (const [k, v] of Object.entries(predefined)) syms[k.toUpperCase()] = { value: v };

  const OPS = { LDB: 37, STB: 42, STA: 41, CLR: 40, AND: 35, OR: 36, DLD: 60, DADD: 62, DSUB: 63, DINC: 66, DDEC: 67,
    HLD: 70, HADD: 72, HSUB: 73, SRB: 57, SLB: 55, SRBC: 59, STC: 43, HINC: 76, HDEC: 77, HCMP: 78, DCMP: 68, MOD: 28, ENTER: 41 };

  // Two passes: pass 1 lays out addresses, pass 2 emits.
  let words, listing, segments;
  for (let pass = 1; pass <= 2; pass++) {
    const mainWords = new Map();
    words = mainWords; listing = []; segments = {};
    let addr = 0, half = 0, cur = null, saved = null;
    const val = (expr, where) => {
      expr = String(expr).trim();
      const m = expr.match(/^([A-Za-z_][\w]*|\d+)\s*(?:([+-])\s*(\d+))?$/);
      if (!m) throw new Error(`${where}: bad operand ${expr}`);
      let v;
      if (/^\d+$/.test(m[1])) v = parseInt(m[1], 10);
      else {
        const s = syms[m[1].toUpperCase()];
        if (!s) { if (pass === 1) v = 0; else throw new Error(`${where}: undefined symbol ${m[1]}`); }
        else v = typeof s.value === 'number' ? s.value : val(s.value, where);
      }
      if (m[2]) v += (m[2] === '+' ? 1 : -1) * parseInt(m[3], 10);
      return v;
    };
    // An unfilled right half is a jump to the next word: 12 us, where a 000000
    // (12 us) followed by the automatic jump to the next word (12 us) took 24.
    const padHalf = a => (a + 1 <= 1999 ? '00' + String(4 + Math.floor((a + 1) / 1000)) + String((a + 1) % 1000).padStart(3, '0') : '000000');
    const flush = () => { if (cur) { if (half === 1) cur.r = padHalf(cur.addr); if (words.has(cur.addr)) throw new Error(`two things assembled at ${cur.addr}: ${words.get(cur.addr).src.join(' ')} / ${cur.src.join(' ')}`); words.set(cur.addr, cur); addr++; cur = null; half = 0; } };
    const startWord = () => { if (!cur) cur = { addr, l: null, r: null, src: [] }; };
    const emit = (ins, srcText) => {
      startWord();
      if (half === 0) { cur.l = ins; half = 1; } else { cur.r = ins; half = 2; }
      cur.src.push(srcText);
      if (half === 2) flush();
    };
    const emitWord = (l, r, srcText) => { flush(); startWord(); cur.l = l; cur.r = r; cur.src.push(srcText); half = 2; flush(); };
    const addrField = (a, where) => { if (a < 0 || a > 3999) throw new Error(`${where}: address ${a} out of range`); return String(a).padStart(4, '0'); };
    const jumpField = (a, where) => { if (pass === 2 && (a < 0 || a > 1999)) throw new Error(`${where}: jump address ${a} out of range`); a = Math.max(a, 0); return String(4 + Math.floor(a / 1000)) + String(a % 1000).padStart(3, '0'); };
    const fn = n => String(n).padStart(2, '0');

    for (const { text, where } of lines) {
      let t = text.replace(/;.*/, '').trim();
      if (!t) continue;
      let label = null;
      const lm = t.match(/^([A-Za-z_][\w]*):\s*(.*)$/);
      if (lm) { label = lm[1].toUpperCase(); t = lm[2].trim(); }
      const em = t.match(/^([A-Za-z_][\w]*)\s+EQU\s+(.+)$/i);
      if (em) { syms[em[1].toUpperCase()] = { value: em[2].trim() }; continue; }
      if (label) {
        flush();
        if (pass === 1 && syms[label] && syms[label].label) throw new Error(`${where}: duplicate label ${label}`);
        syms[label] = { value: addr, label: true };
      }
      if (!t) continue;
      const [mn0, ...rest] = t.split(/\s+/);
      const mn = mn0.toUpperCase();
      const opnd = rest.join(' ');
      const ops = opnd ? opnd.split(',').map(x => x.trim()) : [];
      const src = (label ? label + ': ' : '') + t;
      switch (mn) {
        case 'ORG': flush(); addr = val(ops[0], where); break;
        case 'ALIGN': flush(); { const n = val(ops[0], where); addr = Math.ceil(addr / n) * n; } break;
        case 'TALIGN':    // a table indexed by a hex digit up to m: see below
          flush(); { const m = val(ops[0], where); while ((addr % 10) + m > 19) addr++; } break;
        case 'SEGMENT':   // an overlay: its own words, kept on the drum, loaded at ORG
          flush(); if (saved) throw new Error(`${where}: SEGMENT inside a SEGMENT`);
          saved = { addr }; words = segments[ops[0].toUpperCase()] = new Map(); break;
        case 'ENDSEG':
          flush(); if (!saved) throw new Error(`${where}: ENDSEG without SEGMENT`);
          addr = saved.addr; saved = null; words = mainWords; break;
        case 'WORD': {
          let w;
          if (ops[0].startsWith('=')) w = '00000000' + String(val(ops[0].slice(1), where)).padStart(4, '0');
          else w = ops[0].replace(/-/g, '').toUpperCase();
          if (!/^[0-9A-F]{12}$/.test(w)) throw new Error(`${where}: bad word ${ops[0]}`);
          emitWord(w.slice(0, 6), w.slice(6), src); break;
        }
        case 'DEC': { const w = String(val(ops[0], where)).padStart(12, '0'); emitWord(w.slice(0, 6), w.slice(6), src); break; }
        case 'RES': { const n = val(ops[0], where); for (let k = 0; k < n; k++) emitWord('000000', '000000', k ? '' : src); break; }
        case 'MOD': if (half === 1) emit(padHalf(cur ? cur.addr : addr), '(pad)'); emit(fn(28) + addrField(val(ops[0], where), where), src); break;
        case 'SRB': case 'SLB': emit(fn(OPS[mn]) + String(val(ops[0], where)).padStart(4, '0'), src); break;
        case 'TYPE': emit('380057', src); break;
        case 'STOP': emit('110000', src); break;
        case 'NOP': emit('000000', src); break;
        case 'RAW': emit(ops[0].toUpperCase(), src); break;
        case 'J': emit('00' + jumpField(val(ops[0], where), where), src); break;
        case 'DBL':     // a double-length order: first half as given, second half 00 + address
          emitWord(ops[0].toUpperCase(), '00' + addrField(val(ops[1], where), where), src); break;
        case 'JW': emitWord('00' + jumpField(val(ops[0], where), where), '000000', src); break;
        case 'JI': emit(fn(val(ops[0], where)) + jumpField(val(ops[1], where), where), src); break;
        case 'SET': emit(fn(val(ops[0], where)) + '8000', src); break;
        case 'UNSET': emit(fn(val(ops[0], where)) + '9000', src); break;
        case 'CALL':
          // the jump goes in a left half; the next instruction (if any) goes in the
          // right half and is obeyed when the subroutine returns
          if (half === 1) emit(padHalf(cur ? cur.addr : addr), '(pad)');
          emit('00' + jumpField(val(ops[0], where), where), src); break;
        case 'RET': emit('00' + jumpField(val(ops[0], where), where), src); break;
        case 'DRUMRD': emitWord('81' + addrField(val(ops[0], where), where), fn(val(ops[1], where)) + addrField(val(ops[2], where), where), src); break;
        case 'COPY': emitWord('45' + addrField(val(ops[0], where), where), fn(val(ops[1], where)) + addrField(val(ops[2], where), where), src); break;
        case 'DRUMWR': emitWord('80' + addrField(val(ops[0], where), where), fn(val(ops[1], where)) + addrField(val(ops[2], where), where), src); break;
        default:
          if (OPS[mn] === undefined) throw new Error(`${where}: unknown mnemonic ${mn0}`);
          emit(fn(OPS[mn]) + addrField(val(ops[0], where), where), src);
      }
    }
    flush();
    words = mainWords;
  }
  // a MOD must be followed, in the same word, by the instruction it modifies
  for (const m of [words, ...Object.values(segments)])
    for (const w of m.values()) if (w.l.startsWith('28') && w.src.length < 2) throw new Error(`MOD at ${w.addr} has nothing after it in its word`);
  const fmt = m => [...m.values()].sort((a, b) => a.addr - b.addr)
    .map(w => `${String(w.addr).padStart(4, '0')} ${w.l} ${w.r}  # ${w.src.filter(Boolean).join(' | ')}`).join('\n') + '\n';
  const segText = {};
  for (const [k, m] of Object.entries(segments)) segText[k] = fmt(m);
  const symbols = {};
  for (const [k, s] of Object.entries(syms)) if (s.label) symbols[k] = s.value;
  return { text: fmt(words), symbols, words, segments, segText };
}

module.exports = { assemble };

if (require.main === module) {
  if (!files.length || !outFile) { console.error('usage: node asm1301.js source.asm ... -o program.txt [-D NAME=value]'); process.exit(1); }
  const r = assemble(files.map(f => ({ file: f, text: fs.readFileSync(f, 'utf8') })), defs);
  fs.writeFileSync(outFile, r.text);
  console.log(`${outFile}: ${r.words.size} words`);
}
