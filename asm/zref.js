#!/usr/bin/env node
/**
 * zref - a reference Z-machine (version 3) that runs on the zork2flossie drum
 * image, the way the 1301 interpreter does: memory from the image pages, text
 * through the Flexowriter text tables, the same word wrap and random numbers.
 * It is the yardstick for the 1301 interpreter: same instruction trace, same
 * output.
 *
 *   node zref.js [--zf ..] [--trace pcs.txt] [--max N] [--keys "open mailbox\n..."]
 *
 * Stops at quit, after --max instructions, or at a read when no keys are left.
 */
'use strict';
const fs = require('fs');
const path = require('path');

function load(zf) {
  const L = JSON.parse(fs.readFileSync(path.join(zf, 'out/zork1-flossie-layout.json')));
  const rows = fs.readFileSync(path.join(zf, 'out/zork1-flossie-store.csv'), 'utf8').split('\n');
  const drum = [];
  for (let d = 0; d < 3; d++) {
    const h = rows.findIndex(r => r.startsWith(`Drum ${d},`));
    for (let a = 0; a < 1200; a++) { const row = rows[h + 1 + a].split(','); for (let b = 1; b <= 10; b++) drum.push(row[b].replace('-', '')); }
  }
  return { L, drum };
}

class ZRef {
  constructor(zf, opts = {}) {
    const { L, drum } = load(zf);
    this.L = L; this.drum = drum; this.R = L.regions; this.C = L.constants;
    const C = this.C, R = this.R;
    const pageWord = p => 70 * p;
    this.mem = [];
    for (let a = 0; a < C.imageBytes; a++) this.mem.push(parseInt(drum[pageWord(a >> 8) + ((a & 255) >> 2)].substr(4 + 2 * (a & 3), 2), 16));
    this.pc = C.initialPC;
    this.pristine = this.mem.slice(0, C.dynamicBytes);
    this.stack = []; this.frames = [];
    this.out = ''; this.trace = []; this.keys = opts.keys || '';
    this.rnd = 0x1234;
    this.width = C.lineWidth;
    this.col = 0; this.pend = false; this.wbuf = ''; this.output = '';
    this.count = 0;
    // Flexowriter code -> character
    this.KEY = { L: {}, U: {} };
    const F = require(path.join(zf, 'flexo'));
    this.F = F;
    for (const [ch, k] of Object.entries(F.LOWER)) this.KEY.L[k] = ch;
    for (const [ch, k] of Object.entries(F.UPPER)) this.KEY.U[k] = ch;
    this.shift = null;
  }
  b(a) { return this.mem[a]; }
  w(a) { return (this.mem[a] << 8) | this.mem[a + 1]; }
  sb(a, v) { this.mem[a] = v & 255; }
  sw(a, v) { this.mem[a] = (v >> 8) & 255; this.mem[a + 1] = v & 255; }
  fetch() { return this.mem[this.pc++]; }
  fetchw() { const v = this.w(this.pc); this.pc += 2; return v; }

  // ---- text, as the 1301 prints it
  textAt(ptr) {
    let pos = parseInt(ptr[0], 10), addr = parseInt(ptr.substr(1), 10), w = this.drum[addr];
    const codes = [];
    for (;;) {
      if (pos === 6) { pos = 0; w = this.drum[++addr]; }
      const c = parseInt(w.substr(10 - 2 * pos, 2), 16); pos++;
      codes.push(c);
      if (c === 0xFF) return codes;
    }
  }
  printCodes(codes) {
    const F = this.F;
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i];
      if (c === F.EOS) return;
      if (c >= F.FIRST_ABBREV) {
        const [n, used] = F.abbrevNumber(codes, i); i += used - 1;
        const w = this.drum[this.R.abbrevs.start + n];
        const ab = []; for (let k = 0; k < 6; k++) ab.push(parseInt(w.substr(10 - 2 * k, 2), 16));
        this.printCodes(ab); continue;
      }
      this.outc(c);
    }
  }
  outc(c) {        // the word-wrap layer, as print.asm
    const F = this.F;
    if (c === F.NL) { this.flush(); this.typ('\n'); this.col = 0; this.pend = false; return; }
    if (c === F.SPACE) { this.flush(); this.pend = true; return; }
    if (c === F.SHIFT_UPPER) { this.wbuf += '\u0001'; }
    else if (c === F.SHIFT_LOWER) { this.wbuf += '\u0002'; }
    else this.wbuf += String.fromCharCode(0x100 + c);
    if (this.wbuf.length >= 40) this.flush();
  }
  flush() {
    if (!this.wbuf.length) return;
    const wlen = [...this.wbuf].filter(ch => ch.charCodeAt(0) >= 0x100).length;
    if (this.col > 0 && this.col + wlen + (this.pend ? 1 : 0) > this.width) { this.typ('\n'); this.col = 0; this.pend = false; }
    if (this.pend) { this.typ(' '); this.col++; this.pend = false; }
    for (const ch of this.wbuf) {
      const k = ch.charCodeAt(0);
      if (k === 1) this.shift = 'U'; else if (k === 2) this.shift = 'L';
      else { const c = k - 0x100; this.typ(c === this.F.TAB ? '\t' : this.KEY[this.shift][c]); }
    }
    this.col += wlen; this.wbuf = '';
  }
  typ(s) { this.output += s; }
  ptrInMemory(a) {
    const i = parseInt((this.w(a) & 0x7fff).toString(16), 10), R = this.R;
    if (i < 2000) return { ptr: this.drum[R.strInline.start + i].substr(6), len: parseInt(this.drum[R.strInline.start + i].substr(0, 4), 16) };
    if (i < 5000) return { ptr: this.drum[R.strNames.start + i - 2000].substr(0, 6) };
    return { ptr: this.drum[R.strNames.start + i - 5000].substr(6) };
  }
  printAddr(a) {
    if (a >= this.C.stringsAreaStart) {
      const R = this.R;
      for (let k = 0; k < R.strArea.words; k++) { const w = this.drum[R.strArea.start + k]; if (parseInt(w.substr(1, 5), 16) === a) return this.printCodes(this.textAt(w.substr(6))); }
      throw new Error('no string at ' + a);
    }
    this.printCodes(this.textAt(this.ptrInMemory(a).ptr));
  }
  printChar(z) { this.printCodes(this.textAt('0' + String(this.R.zsciiOut.start + z).padStart(5, '0'))); }
  printNum(v) { if (v & 0x8000) v -= 0x10000; for (const ch of String(v)) this.printChar(ch.charCodeAt(0)); }

  // ---- variables
  get(v, indirect) {
    if (v === 0) return indirect ? this.stack[this.stack.length - 1] : this.stack.pop();
    if (v < 16) return this.frames[this.frames.length - 1].locals[v - 1];
    return this.w(this.C.globals + 2 * (v - 16));
  }
  set(v, x, indirect) {
    x &= 0xffff;
    if (v === 0) { if (indirect) this.stack[this.stack.length - 1] = x; else this.stack.push(x); }
    else if (v < 16) this.frames[this.frames.length - 1].locals[v - 1] = x;
    else this.sw(this.C.globals + 2 * (v - 16), x);
  }
  store(x) { this.set(this.fetch(), x); }
  branch(cond) {
    const b1 = this.fetch();
    let off;
    if (b1 & 0x40) off = b1 & 0x3f; else { off = ((b1 & 0x3f) << 8) | this.fetch(); if (off & 0x2000) off -= 0x4000; }
    if (!!(b1 & 0x80) !== cond) return;
    if (off === 0 || off === 1) this.ret(off); else this.pc += off - 2;
  }
  call(args, storeVar) {
    const p = args[0];
    if (p === 0) { this.set(storeVar, 0); return; }
    let a = 2 * p;
    const n = this.b(a++);
    const locals = [];
    for (let i = 0; i < n; i++) { locals.push(this.w(a)); a += 2; }
    for (let i = 1; i < args.length && i <= n; i++) locals[i - 1] = args[i];
    this.frames.push({ ret: this.pc, storeVar, locals, sp: this.stack.length });
    this.pc = a;
  }
  ret(x) {
    const f = this.frames.pop();
    this.stack.length = f.sp;
    this.pc = f.ret;
    this.set(f.storeVar, x);
  }
  // ---- objects
  obj(n) { return this.C.objectTable + 62 + 9 * (n - 1); }
  parent(n) { return this.b(this.obj(n) + 4); }
  sibling(n) { return this.b(this.obj(n) + 5); }
  child(n) { return this.b(this.obj(n) + 6); }
  propTable(n) { return this.w(this.obj(n) + 7); }
  firstProp(n) { const t = this.propTable(n); return t + 1 + 2 * this.b(t); }
  propAddr(n, p) {
    let a = this.firstProp(n);
    for (;;) {
      const sb = this.b(a); if (!sb) return 0;
      const num = sb & 31, len = (sb >> 5) + 1;
      if (num === p) return a + 1;
      if (num < p) return 0;
      a += 1 + len;
    }
  }
  remove(o) {
    const p = this.parent(o);
    if (!p) return;
    if (this.child(p) === o) this.sb(this.obj(p) + 6, this.sibling(o));
    else { let c = this.child(p); while (this.sibling(c) !== o) c = this.sibling(c); this.sb(this.obj(c) + 5, this.sibling(o)); }
    this.sb(this.obj(o) + 4, 0); this.sb(this.obj(o) + 5, 0);
  }
  random(r) {
    if (r & 0x8000) r -= 0x10000;
    if (r <= 0) { this.rnd = (-r) & 0xffff; if (!this.rnd) this.rnd = 0x1234; return 0; }
    this.rnd = (5 * this.rnd + 0x3619) & 0xffff;
    return (this.rnd % r) + 1;
  }

  // ---- read: the typed line is echoed (lower case, as typed), stored, tokenised
  sread(tb, pb, line) {
    const max = this.b(tb);
    const typable = 'abcdefghijklmnopqrstuvwxyz0123456789 .,-()/*&$%@';
    let s = '';
    for (const ch of line) if (typable.includes(ch) && s.length < max - 1) s += ch;
    for (const ch of s) this.typ(ch);           // echo, straight to the Flexowriter
    this.typ('\n'); this.col = 0; this.pend = false;
    for (let i = 0; i < s.length; i++) this.sb(tb + 1 + i, s.charCodeAt(i));
    this.sb(tb + 1 + s.length, 0);
    // words: spaces separate; separators are words of their own
    const seps = this.C.separators;
    const words = [];
    let i = 0;
    while (i < s.length) {
      if (s[i] === ' ') { i++; continue; }
      if (seps.includes(s[i])) { words.push([i, 1]); i++; continue; }
      let j = i; while (j < s.length && s[j] !== ' ' && !seps.includes(s[j])) j++;
      words.push([i, j - i]); i = j;
    }
    const maxw = this.b(pb);
    const n = Math.min(words.length, maxw);
    this.sb(pb + 1, n);
    for (let k = 0; k < n; k++) {
      const [p, len] = words[k];
      this.sw(pb + 2 + 4 * k, this.lookup(s.substr(p, len)));
      this.sb(pb + 4 + 4 * k, len);
      this.sb(pb + 5 + 4 * k, p + 1);
    }
  }
  zchars(word) {
    const A2 = ' \n0123456789.,!?_#\'"/\\-:()';
    const zc = [];
    for (const ch of word) {
      const c = ch.charCodeAt(0);
      if (c >= 0x61 && c <= 0x7a) zc.push(c - 0x5b);
      else { const k = A2.indexOf(ch); if (k >= 2) zc.push(5, k + 6); else zc.push(5, 6, c >> 5, c & 31); }
    }
    while (zc.length < 6) zc.push(5);
    return zc.slice(0, 6);
  }
  lookup(word) {
    const z = this.zchars(word);
    const w1 = (z[0] << 10) | (z[1] << 5) | z[2], w2 = 0x8000 | (z[3] << 10) | (z[4] << 5) | z[5];
    const key = ((w1 << 16) | w2) >>> 0;
    const R = this.R;
    for (let k = 0; k < R.dictKeys.words; k++) {
      const w = this.drum[R.dictKeys.start + k];
      if (parseInt(w.substr(0, 8), 16) === key) return parseInt(w.substr(8), 16);
    }
    return 0;
  }

  // ---- one instruction; returns false to stop
  step() {
    const start = this.pc;
    this.trace.push(start);
    this.count++;
    const op = this.fetch();
    let kind, num, types = [];
    if (op < 0x80) { kind = 2; num = op & 31; types = [op & 0x40 ? 2 : 1, op & 0x20 ? 2 : 1]; }
    else if (op < 0xc0) { num = op & 15; const t = (op >> 4) & 3; if (t === 3) kind = 0; else { kind = 1; types = [t]; } }
    else { kind = op & 0x20 ? 4 : 2; num = op & 31; const tb = this.fetch(); for (let s = 6; s >= 0; s -= 2) { const t = (tb >> s) & 3; if (t === 3) break; types.push(t); } }
    const a = types.map(t => t === 0 ? this.fetchw() : t === 1 ? this.fetch() : this.get(this.fetch()));
    const s16 = x => (x & 0x8000 ? x - 0x10000 : x);
    const [x, y] = a;
    const key = kind + ':' + num;
    switch (key) {
      case '2:1': this.branch(a.slice(1).some(v => v === x)); break;                 // je
      case '2:2': this.branch(s16(x) < s16(y)); break;                               // jl
      case '2:3': this.branch(s16(x) > s16(y)); break;                               // jg
      case '2:4': { const v = (s16(this.get(x, true)) - 1) & 0xffff; this.set(x, v, true); this.branch(s16(v) < s16(y)); break; }   // dec_chk
      case '2:5': { const v = (s16(this.get(x, true)) + 1) & 0xffff; this.set(x, v, true); this.branch(s16(v) > s16(y)); break; }   // inc_chk
      case '2:6': this.branch(this.parent(x) === y); break;                          // jin
      case '2:7': this.branch((x & y) === y); break;                                 // test
      case '2:8': this.store(x | y); break;                                          // or
      case '2:9': this.store(x & y); break;                                          // and
      case '2:10': this.branch(!!(this.b(this.obj(x) + (y >> 3)) & (0x80 >> (y & 7)))); break;   // test_attr
      case '2:11': { const ad = this.obj(x) + (y >> 3); this.sb(ad, this.b(ad) | (0x80 >> (y & 7))); break; }
      case '2:12': { const ad = this.obj(x) + (y >> 3); this.sb(ad, this.b(ad) & ~(0x80 >> (y & 7))); break; }
      case '2:13': this.set(x, y, true); break;                                      // store
      case '2:14': this.remove(x); this.sb(this.obj(x) + 4, y); this.sb(this.obj(x) + 5, this.child(y)); this.sb(this.obj(y) + 6, x); break;   // insert_obj
      case '2:15': this.store(this.w((x + 2 * y) & 0xffff)); break;                  // loadw
      case '2:16': this.store(this.b((x + y) & 0xffff)); break;                      // loadb
      case '2:17': { const pa = this.propAddr(x, y); if (!pa) this.store(this.w(this.C.objectTable + 2 * (y - 1))); else { const len = (this.b(pa - 1) >> 5) + 1; this.store(len === 1 ? this.b(pa) : this.w(pa)); } break; }
      case '2:18': this.store(this.propAddr(x, y)); break;                           // get_prop_addr
      case '2:19': { let r; if (y === 0) r = this.b(this.firstProp(x)) & 31; else { const pa = this.propAddr(x, y); const n = this.b(pa + (this.b(pa - 1) >> 5) + 1); r = n & 31; } this.store(r); break; }  // get_next_prop
      case '2:20': this.store(x + y); break;
      case '2:21': this.store(x - y); break;
      case '2:22': this.store(s16(x) * s16(y)); break;
      case '2:23': this.store(Math.trunc(s16(x) / s16(y))); break;
      case '2:24': { const q = s16(x) % s16(y); this.store(q); break; }
      case '1:0': this.branch(x === 0); break;                                       // jz
      case '1:1': { const v = this.sibling(x); this.store(v); this.branch(v !== 0); break; }
      case '1:2': { const v = this.child(x); this.store(v); this.branch(v !== 0); break; }
      case '1:3': this.store(this.parent(x)); break;
      case '1:4': this.store(x === 0 ? 0 : (this.b(x - 1) >> 5) + 1); break;         // get_prop_len
      case '1:5': this.set(x, this.get(x, true) + 1, true); break;                   // inc
      case '1:6': this.set(x, this.get(x, true) - 1, true); break;                   // dec
      case '1:7': this.printAddr(x); break;
      case '1:9': this.remove(x); break;
      case '1:10': { const t = this.propTable(x); if (this.b(t)) this.printCodes(this.textAt(this.ptrInMemory(t + 1).ptr)); break; }  // print_obj
      case '1:11': this.ret(x); break;
      case '1:12': this.pc += s16(x) - 2; break;                                     // jump
      case '1:13': this.printAddr(2 * x); break;                                     // print_paddr
      case '1:14': this.store(this.get(x, true)); break;                             // load
      case '1:15': this.store(~x); break;                                            // not
      case '0:0': this.ret(1); break;
      case '0:1': this.ret(0); break;
      case '0:2': case '0:3': {                                                      // print, print_ret
        const s = this.ptrInMemory(this.pc); this.pc += s.len; this.printCodes(this.textAt(s.ptr));
        if (num === 3) { this.outc(0); this.ret(1); }
        break;
      }
      case '0:4': break;
      case '0:5':                                                                    // save
        this.saved = { mem: this.mem.slice(0, this.C.dynamicBytes), stack: this.stack.slice(), frames: JSON.parse(JSON.stringify(this.frames)), pc: this.pc, rnd: this.rnd };
        this.branch(true); break;
      case '0:6':                                                                    // restore
        if (!this.saved) { this.branch(false); break; }
        { const s = this.saved; for (let i = 0; i < s.mem.length; i++) this.mem[i] = s.mem[i];
          this.stack = s.stack.slice(); this.frames = JSON.parse(JSON.stringify(s.frames)); this.pc = s.pc; this.rnd = s.rnd; }
        this.branch(true); break;
      case '0:7':                                                                    // restart
        for (let i = 0; i < this.C.dynamicBytes; i++) this.mem[i] = this.pristine[i];
        this.stack = []; this.frames = []; this.pc = this.C.initialPC; break;
      case '0:8': this.ret(this.stack.pop()); break;
      case '0:9': this.stack.pop(); break;
      case '0:10': this.flush(); return 'quit';
      case '0:11': this.outc(0); break;                                              // new_line
      case '0:12': break;                                                            // show_status
      case '0:13': this.branch(true); break;                                         // verify
      case '4:0': this.call(a, this.fetch()); break;
      case '4:1': this.sw((x + 2 * y) & 0xffff, a[2]); break;                        // storew
      case '4:2': this.sb((x + y) & 0xffff, a[2]); break;                            // storeb
      case '4:3': { const pa = this.propAddr(x, y); const len = (this.b(pa - 1) >> 5) + 1; if (len === 1) this.sb(pa, a[2]); else this.sw(pa, a[2]); break; }   // put_prop
      case '4:4': {                                                                  // sread
        this.flush();
        const nl = this.keys.indexOf('\n');
        if (nl < 0) { this.pc = start; this.count--; this.trace.pop(); return 'read'; }
        const line = this.keys.slice(0, nl).toLowerCase(); this.keys = this.keys.slice(nl + 1);
        this.sread(x, y, line);
        break;
      }
      case '4:5': this.printChar(x); break;
      case '4:6': this.printNum(x); break;
      case '4:7': this.store(this.random(x)); break;
      case '4:8': this.stack.push(x); break;
      case '4:9': this.set(x, this.stack.pop(), true); break;                        // pull
      case '4:10': case '4:11': case '4:19': case '4:20': case '4:21': break;
      default: throw new Error(`unknown opcode ${key} at ${start.toString(16)}`);
    }
    return true;
  }
}

module.exports = { ZRef };

if (require.main === module) {
  const args = process.argv.slice(2);
  const opt = { zf: path.join(__dirname, '..'), max: 1e6, trace: null, keys: '' };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--zf') opt.zf = args[++i];
    else if (args[i] === '--max') opt.max = parseInt(args[++i], 10);
    else if (args[i] === '--trace') opt.trace = args[++i];
    else if (args[i] === '--keys') opt.keys = args[++i].replace(/\\n/g, '\n');
  }
  const z = new ZRef(opt.zf, { keys: opt.keys });
  let r = true;
  while (r === true && z.count < opt.max) r = z.step();
  z.flush();
  process.stdout.write(z.output);
  console.error(`\n--- ${r === true ? 'max instructions' : r} after ${z.count} instructions, pc ${z.pc.toString(16)}`);
  if (opt.trace) fs.writeFileSync(opt.trace, z.trace.map(p => p.toString(16)).join('\n') + '\n');
}
