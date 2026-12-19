// Z-machine v3 story-file analysis: header, Z-strings, routines, strings, objects, dictionary
'use strict';

const A0 = 'abcdefghijklmnopqrstuvwxyz';
const A1 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const A2 = ' \n0123456789.,!?_#\'"/\\-:()'; // index 0 = escape (10-bit ZSCII), 1 = newline

class Story {
  constructor(buf) {
    this.d = buf;
    if (buf[0] !== 3) throw new Error('Only Z-machine version 3 story files are supported (got v' + buf[0] + ')');
    this.release = this.w(2);
    this.serial = buf.slice(0x12, 0x18).toString('latin1');
    this.himem = this.w(4);
    this.initpc = this.w(6);
    this.dict = this.w(8);
    this.objtab = this.w(0x0a);
    this.globals = this.w(0x0c);
    this.staticbase = this.w(0x0e);
    this.abbrtab = this.w(0x18);
    this.filelen = this.w(0x1a) * 2;
    this.abbrevs = [];
    for (let i = 0; i < 96; i++) this.abbrevs.push(this.w(this.abbrtab + 2 * i) * 2);
  }
  b(a) { return this.d[a]; }
  w(a) { return (this.d[a] << 8) | this.d[a + 1]; }

  // Decode a Z-string at byte address a. Returns {text, end} (end = address after the string).
  // inAbbrev: abbreviations may not themselves use abbreviations.
  zstring(a, inAbbrev = false) {
    const zc = [];
    let p = a;
    for (;;) {
      const word = this.w(p); p += 2;
      zc.push((word >> 10) & 31, (word >> 5) & 31, word & 31);
      if (word & 0x8000) break;
      if (p > this.d.length) throw new Error('Runaway Z-string at ' + a);
    }
    let out = '', shift = 0;
    for (let i = 0; i < zc.length; i++) {
      const c = zc[i];
      if (c === 0) { out += ' '; shift = 0; continue; }
      if (c >= 1 && c <= 3) {
        if (inAbbrev) throw new Error('Nested abbreviation at ' + a);
        if (i + 1 >= zc.length) break;
        const n = 32 * (c - 1) + zc[++i];
        out += this.zstring(this.abbrevs[n], true).text;
        shift = 0; continue;
      }
      if (c === 4) { shift = 1; continue; }
      if (c === 5) { shift = 2; continue; }
      if (shift === 2 && c === 6) { // 10-bit ZSCII escape
        if (i + 2 >= zc.length) break;
        out += String.fromCharCode((zc[i + 1] << 5) | zc[i + 2]); i += 2; shift = 0; continue;
      }
      out += (shift === 0 ? A0 : shift === 1 ? A1 : A2)[c - 6];
      shift = 0;
    }
    return { text: out, end: p };
  }
}

// ---- v3 instruction decoder ----
// flags: s = store, b = branch, t = inline text, x = terminates flow (no fall-through)
const OP2 = { 1:'b',2:'b',3:'b',4:'b',5:'b',6:'b',7:'b',8:'s',9:'s',10:'b',11:'',12:'',13:'',14:'',15:'s',16:'s',17:'s',18:'s',19:'s',20:'s',21:'s',22:'s',23:'s',24:'s' };
const OP2N = { 1:'je',2:'jl',3:'jg',4:'dec_chk',5:'inc_chk',6:'jin',7:'test',8:'or',9:'and',10:'test_attr',11:'set_attr',12:'clear_attr',13:'store',14:'insert_obj',15:'loadw',16:'loadb',17:'get_prop',18:'get_prop_addr',19:'get_next_prop',20:'add',21:'sub',22:'mul',23:'div',24:'mod' };
const OP1 = { 0:'b',1:'sb',2:'sb',3:'s',4:'s',5:'',6:'',7:'',9:'',10:'',11:'x',12:'x',13:'',14:'s',15:'s' };
const OP1N = { 0:'jz',1:'get_sibling',2:'get_child',3:'get_parent',4:'get_prop_len',5:'inc',6:'dec',7:'print_addr',9:'remove_obj',10:'print_obj',11:'ret',12:'jump',13:'print_paddr',14:'load',15:'not' };
const OP0 = { 0:'x',1:'x',2:'t',3:'tx',4:'',5:'b',6:'b',7:'x',8:'x',9:'',10:'x',11:'',12:'',13:'b' };
const OP0N = { 0:'rtrue',1:'rfalse',2:'print',3:'print_ret',4:'nop',5:'save',6:'restore',7:'restart',8:'ret_popped',9:'pop',10:'quit',11:'new_line',12:'show_status',13:'verify' };
const OPV = { 0:'s',1:'',2:'',3:'',4:'',5:'',6:'',7:'s',8:'',9:'',10:'',11:'',19:'',20:'',21:'' };
const OPVN = { 0:'call',1:'storew',2:'storeb',3:'put_prop',4:'sread',5:'print_char',6:'print_num',7:'random',8:'push',9:'pull',10:'split_window',11:'set_window',19:'output_stream',20:'input_stream',21:'sound_effect' };

// Decode one instruction at address a. Returns null if the bytes are not a valid v3 instruction.
function decode(st, a) {
  const d = st.d;
  const start = a;
  let op = d[a++];
  let kind, num, types = [];
  if (op < 0x80) { // long 2OP
    kind = '2OP'; num = op & 31;
    types = [(op & 0x40) ? 2 : 1, (op & 0x20) ? 2 : 1]; // 1 small, 2 var
  } else if (op < 0xc0) { // short
    num = op & 15;
    const t = (op >> 4) & 3;
    if (t === 3) { kind = '0OP'; } else { kind = '1OP'; types = [t]; }
  } else { // variable
    kind = (op & 0x20) ? 'VAR' : '2OP'; num = op & 31;
    const tb = d[a++];
    for (let s = 6; s >= 0; s -= 2) { const t = (tb >> s) & 3; if (t === 3) break; types.push(t); }
  }
  const table = kind === '2OP' ? OP2 : kind === '1OP' ? OP1 : kind === '0OP' ? OP0 : OPV;
  const names = kind === '2OP' ? OP2N : kind === '1OP' ? OP1N : kind === '0OP' ? OP0N : OPVN;
  const fl = table[num];
  if (fl === undefined) return null;
  const operands = [];
  for (const t of types) {
    if (t === 0) { operands.push({ t: 'L', v: st.w(a) }); a += 2; }
    else if (t === 1) { operands.push({ t: 'S', v: d[a++] }); }
    else { operands.push({ t: 'V', v: d[a++] }); }
  }
  const ins = { addr: start, kind, num, name: names[num], operands };
  if (fl.includes('s')) ins.store = d[a++];
  if (fl.includes('b')) {
    const b1 = d[a++];
    let off;
    if (b1 & 0x40) off = b1 & 0x3f;
    else { off = ((b1 & 0x3f) << 8) | d[a++]; if (off & 0x2000) off -= 0x4000; }
    ins.branch = { on: !!(b1 & 0x80), off };
    if (off !== 0 && off !== 1) ins.branch.target = a + off - 2;
  }
  if (fl.includes('t')) {
    const z = st.zstring(a);
    ins.text = { addr: a, end: z.end, value: z.text };
    a = z.end;
  }
  ins.next = a;
  ins.terminal = fl.includes('x');
  if (kind === '1OP' && num === 12) { // jump
    let off = operands[0].v; if (off & 0x8000) off -= 0x10000;
    ins.jumpTarget = a + off - 2;
  }
  return ins;
}

// Could a new routine start at (or, after one padding byte, just past) pc?
function looksLikeRoutine(st, pc) {
  let c = pc;
  if (c & 1) { if (st.d[c] !== 0) return false; c++; }
  if (c >= st.d.length) return true;
  const n = st.d[c];
  if (n > 15) return false;
  let p = c + 1 + 2 * n;
  for (let k = 0; k < 3; k++) {          // the first few instructions must decode
    if (p >= st.d.length) return false;
    let ins; try { ins = decode(st, p); } catch (e) { return false; }
    if (!ins) return false;
    if (ins.terminal) return true;
    p = ins.next;
  }
  return true;
}

// Walk routines linearly from the start of high memory (txd-style).
// A routine ends at a flow-terminating instruction when no branch inside it points further on.
function scanRoutines(st, from, limit = st.d.length) {
  const routines = [];
  let a = from;
  for (;;) {
    if (a & 1) a++;
    if (a >= st.d.length) break;
    const nloc = st.d[a];
    if (nloc > 15) break;
    const r = { addr: a, locals: nloc, instrs: [] };
    let pc = a + 1 + 2 * nloc;
    let hi = pc, ok = true, safeEnd = null, safeCount = 0;
    for (;;) {
      if (pc >= limit) { ok = false; break; }
      const ins = decode(st, pc);
      if (!ins) { ok = false; break; }
      r.instrs.push(ins);
      const tgt = ins.branch && ins.branch.target !== undefined ? ins.branch.target : ins.jumpTarget;
      if (tgt !== undefined) {
        if (tgt < a + 1 + 2 * nloc) { ok = false; break; }
        if (tgt > hi) hi = tgt;
      }
      pc = ins.next;
      if (ins.terminal && pc > hi) {
        if (looksLikeRoutine(st, pc)) break;
        safeEnd = pc; safeCount = r.instrs.length;   // could be the last routine, followed by data
      }
    }
    if (!ok) {
      // Ran into something that is not code: if this routine could have ended
      // earlier, that is where the code ends; otherwise there is no routine here.
      if (safeEnd !== null) { r.instrs.length = safeCount; r.end = safeEnd; routines.push(r); a = safeEnd; }
      break;
    }
    r.end = pc;
    routines.push(r);
    a = pc;
  }
  return { routines, end: a };
}

// Locate the code: discover routines reachable by constant calls from the
// main routine, then extend backwards to the first routine that chains into
// them, and scan forward to where the strings begin.
function findCode(st, opts = {}) {
  const known = new Set();
  const q = [st.initpc - 1];
  while (q.length) {
    const a = q.pop();
    if (known.has(a)) continue;
    const res = scanRoutines(st, a);
    if (!res.routines.length || res.routines[0].addr !== a) continue;
    known.add(a);
    for (const i of res.routines[0].instrs)
      if (i.name === 'call' && i.operands[0].t === 'L' && i.operands[0].v) q.push(i.operands[0].v * 2);
  }
  let start = opts.codeStart;
  if (start === undefined) {
    // Earlier routines that nothing calls directly: accept c if routines
    // scanned from c chain exactly into the first known routine.
    const first = Math.min(...known);
    start = first;
    for (let c = first - 2; c >= st.himem && c >= start - 512; c -= 2) {
      const res = scanRoutines(st, c, first + 1);
      const hit = res.routines.length && (res.end === first || (res.end === first - 1 && st.d[first - 1] === 0));
      if (hit) start = c;
    }
  }
  const res = scanRoutines(st, start);
  const starts = new Set(res.routines.map(r => r.addr));
  const missing = [...known].filter(a => !starts.has(a));
  // Strings run from the end of the code to the end of the file
  const strings = [];
  let a = res.end;
  while (a < st.filelen) {
    if (a & 1) a++;
    if (a >= st.filelen) break;
    const z = st.zstring(a);
    strings.push({ addr: a, end: z.end, text: z.text });
    a = z.end;
  }
  return { start, end: res.end, routines: res.routines, missing, strings, stringsEnd: a };
}

// Objects (v3): 31 default property words, then 9-byte entries.
function objects(st) {
  const list = [];
  const base = st.objtab + 62;
  let firstProp = Infinity;
  for (let n = 1; ; n++) {
    const e = base + 9 * (n - 1);
    if (e >= firstProp) break;
    const prop = st.w(e + 7);
    firstProp = Math.min(firstProp, prop);
    const len = st.b(prop);
    const name = len ? st.zstring(prop + 1) : null;
    list.push({ n, entry: e, prop, nameAddr: len ? prop + 1 : null, nameWords: len, name: name ? name.text : '' });
  }
  return list;
}

function dictionary(st) {
  let a = st.dict;
  const nsep = st.b(a++);
  const seps = [];
  for (let i = 0; i < nsep; i++) seps.push(String.fromCharCode(st.b(a++)));
  const entryLen = st.b(a++);
  const count = st.w(a); a += 2;
  const entries = [];
  for (let i = 0; i < count; i++) {
    const e = a + i * entryLen;
    const zc = [];
    for (let k = 0; k < 2; k++) { const w = st.w(e + 2 * k); zc.push((w >> 10) & 31, (w >> 5) & 31, w & 31); }
    entries.push({ addr: e, text: st.zstring(e).text, zchars: zc });
  }
  return { seps, entryLen, count, start: a, entries };
}

module.exports = { Story, decode, scanRoutines, findCode, objects, dictionary, A0, A1, A2 };
