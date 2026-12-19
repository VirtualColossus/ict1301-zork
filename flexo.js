// Flexowriter character set, Zork punctuation rewriting, and text compression.
// Character codes are those in the simulator's flexowriter.js (decoded from
// Whoosh, Tape 230). The case bit (0x40) is never set: the interface ignores it,
// and every case change is made with an explicit shift code instead.
'use strict';

const NL = 0x00, TAB = 0xAD, SPACE = 0x20;
const SHIFT_UPPER = 0xB5, SHIFT_LOWER = 0xBC;
const EOS = 0xFF;              // end of string (never sent to the Flexowriter)
// Abbreviations are one word each (at most five codes and an end code), kept
// in the IAS while printing. Their reference codes are chosen so that the
// hex arithmetic the 1301 does on them leaves decimal digits:
//   C0-C9, D0-D9, E0-E9, F0-F9   abbreviation 0-39   (code - C0, read as decimal)
//   FE nn  (nn = 00-99, decimal)  abbreviation 40-139
//   FD nn                         abbreviation 140-239
const FIRST_ABBREV = 0xC0;
const EXT_ABBREV = 0xFE, EXT_ABBREV2 = 0xFD;
const MAX_ABBREV = 240;
const decByte = k => 16 * Math.floor(k / 10) + (k % 10);   // 0-99 as two decimal digits
function abbrevCodes(n) {
  if (n < 40) return [FIRST_ABBREV + decByte(n)];
  if (n < 140) return [EXT_ABBREV, decByte(n - 40)];
  return [EXT_ABBREV2, decByte(n - 140)];
}
function abbrevNumber(codes, i) {   // -> [n, codes used] for a reference starting at codes[i]
  const c = codes[i], dec = b => 10 * (b >> 4) + (b & 15);
  if (c === EXT_ABBREV) return [40 + dec(codes[i + 1]), 2];
  if (c === EXT_ABBREV2) return [140 + dec(codes[i + 1]), 2];
  return [dec(c - FIRST_ABBREV), 1];
}

const LOWER = { // character -> key code, needs lower case
  '0':0x80,'1':0x02,'2':0x08,'3':0x2A,'4':0x01,'5':0x23,'6':0x29,'7':0x0B,'8':0x04,'9':0x26,
  '*':0x15,'&':0xA2,
  a:0x92,b:0x98,c:0xBA,d:0x91,e:0xB3,f:0xB9,g:0x9B,h:0x94,i:0xB6,j:0x32,k:0x38,l:0x1A,m:0x31,
  n:0x13,o:0x19,p:0x3B,q:0x34,r:0x16,s:0xA8,t:0x8A,u:0xA1,v:0x83,w:0x89,x:0xAB,y:0xA4,z:0x86,
};
const UPPER = { // character -> key code, needs upper case
  '$':0xB0,'%':0x08,')':0x2A,'-':0x01,'(':0x23,'/':0x29,'.':0x0B,'@':0x04,',':0x26,
};
for (const ch of 'abcdefghijklmnopqrstuvwxyz') UPPER[ch.toUpperCase()] = LOWER[ch];
const CONTROL = { '\n': NL, '\t': TAB, ' ': SPACE };

// ---- Punctuation the Flexowriter cannot print (best efforts) ----
// Apostrophes: contractions are written out; possessives lose the apostrophe.
const CONTRACTIONS = [
  [/\bcan't\b/g, 'cannot'], [/\bCan't\b/g, 'Cannot'],
  [/\bwon't\b/g, 'will not'], [/\bWon't\b/g, 'Will not'],
  [/\bshan't\b/g, 'shall not'],
  [/\b([A-Za-z]+)n't\b/g, '$1 not'],
  [/^n't\b/g, ' not'],                                   // fragment printed after a word
  [/\b(I)'m\b/g, '$1 am'],
  [/\b([A-Za-z]+)'re\b/g, '$1 are'],
  [/\b([A-Za-z]+)'ll\b/g, '$1 will'],
  [/\b([A-Za-z]+)'ve\b/g, '$1 have'],
  [/\b([A-Za-z]+)'d\b/g, '$1 would'],
  [/\b([Ll]et)'s\b/g, '$1 us'],
  [/\b(It|it|That|that|There|there|Here|here|He|he|She|she|What|what|Who|who|Where|where|Nobody|nobody)'s\b/g, '$1 is'],
  [/'em\b/g, 'them'],
  [/([A-Za-z])'s\b/g, '$1s'],                             // possessive
  [/^'s\b/g, 's'],
  [/([sS])'(?=\W|$)/g, '$1'],                             // plural possessive
];
const SUBSTITUTE = {
  "'": '',      // any apostrophe left over
  '"': '*',     // quotation marks
  '?': '.', '!': '.',
  ';': ',',
  '#': 'No.',
  '>': '*', '<': '*',  // includes the > prompt
  '[': '(', ']': ')', '{': '(', '}': ')',
  '_': '-', '+': '&', '=': '-',
  '\\': '/', '|': '/', '^': '', '`': '', '~': '-',
};

function rewrite(text, report) {
  let t = text;
  for (const [re, rep] of CONTRACTIONS) t = t.replace(re, m => { if (report) report["'"] = (report["'"] || 0) + 1; return m.replace(re, rep); });
  t = t.replace(/:/g, () => { if (report) report[':'] = (report[':'] || 0) + 1; return ' -'; });   // colon reads as a dash
  let out = '';
  for (const ch of t) {
    if (ch in CONTROL || ch in LOWER || ch in UPPER) { out += ch; continue; }
    if (ch in SUBSTITUTE) { out += SUBSTITUTE[ch]; if (report) report[ch] = (report[ch] || 0) + 1; continue; }
    if (report) report['?' + ch] = (report['?' + ch] || 0) + 1;   // unknown: dropped
  }
  return out;
}

// Case a character needs: 'L', 'U' or null (prints in either case)
function caseOf(ch) { return ch in CONTROL ? null : ch in LOWER ? 'L' : 'U'; }
function keyOf(ch) { return ch in CONTROL ? CONTROL[ch] : ch in LOWER ? LOWER[ch] : UPPER[ch]; }

// ---- Abbreviation selection (greedy, lazily re-scored) ----
// Abbreviations are referenced by one code (first 62) or two codes (the rest).
function chooseAbbreviations(texts, maxAbbrev = 140, log = () => {}) {
  const PLACE = 0xE000;            // private-use characters stand for chosen abbreviations
  let corpus = texts.slice();
  const counts = new Map();
  for (const t of corpus) {
    for (let i = 0; i < t.length; i++) {
      for (let L = 2; L <= 6 && i + L <= t.length; L++) {
        const s = t.substr(i, L);
        counts.set(s, (counts.get(s) || 0) + 1);
      }
    }
  }
  const fits = s => encode(s, [], undefined).length <= 6;     // one word, end code included
  const refCost = n => (n < 40 ? 1 : 2);
  const score = (s, c, n) => c * (s.length - refCost(n)) - 6;   // storage: one word
  let cands = [];
  for (const [s, c] of counts) if (c >= 3 && fits(s)) cands.push([s, score(s, c, 0)]);
  cands.sort((a, b) => b[1] - a[1]);
  cands = cands.slice(0, 6000);

  const chosen = [];
  const countIn = s => { let n = 0; for (const t of corpus) { let k = 0; while ((k = t.indexOf(s, k)) >= 0) { n++; k += s.length; } } return n; };
  while (chosen.length < Math.min(maxAbbrev, MAX_ABBREV) && cands.length) {
    // re-score the leader until it stays the leader
    let best = null;
    for (;;) {
      cands.sort((a, b) => b[1] - a[1]);
      const [s] = cands[0];
      const fresh = score(s, countIn(s), chosen.length);
      cands[0][1] = fresh;
      if (cands.length === 1 || fresh >= cands[1][1]) { best = cands.shift(); break; }
    }
    if (best[1] <= 0) break;
    const ph = String.fromCharCode(PLACE + chosen.length);
    chosen.push(best[0]);
    corpus = corpus.map(t => t.split(best[0]).join(ph));
    cands = cands.filter(([s]) => !s.includes(best[0]) && !best[0].includes(s) || s.length > best[0].length);
  }
  log('abbreviations chosen: ' + chosen.length);
  return { abbrevs: chosen, corpus, PLACE };
}

// Encode text (with abbreviation placeholders) as Flexowriter codes.
// The case state at the start is unknown, so the first case-dependent
// character always gets a shift. After an abbreviation the state is the
// abbreviation's final state (if it has one).
function encode(text, abbrevInfo, PLACE) {
  const out = [];
  let state = null;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (PLACE !== undefined && cp >= PLACE && cp < PLACE + 0x1000) {
      const n = cp - PLACE;
      out.push(...abbrevCodes(n));
      const fin = abbrevInfo[n].finalCase;
      if (fin) state = fin;
      continue;
    }
    const c = caseOf(ch);
    if (c && c !== state) { out.push(c === 'U' ? SHIFT_UPPER : SHIFT_LOWER); state = c; }
    out.push(keyOf(ch));
  }
  out.push(EOS);
  return out;
}
function finalCase(text) { let s = null; for (const ch of text) { const c = caseOf(ch); if (c) s = c; } return s; }

// Pack codes six to a word, first code in the least significant digits
// (38 0057 types digits 11-12, then the program shifts B right two digits).
function packWords(codes, startDigitPair = 0) {
  const words = [];
  let cur = new Array(6).fill(0), k = startDigitPair;
  const flush = () => { words.push(cur.slice().reverse().map(c => c.toString(16).padStart(2, '0')).join('').toUpperCase()); cur = new Array(6).fill(0); k = 0; };
  for (const c of codes) { cur[k++] = c; if (k === 6) flush(); }
  if (k > 0) flush();
  return words;
}

// What print_char prints for a ZSCII value: the rewritten character, cut back
// to its first character if the codes would not fit one word.
function printCharText(z) {
  let t = z === 13 ? '\n' : z >= 32 && z < 127 ? rewrite(String.fromCharCode(z)) : '';
  const codes = encode(t, [], undefined);
  return codes.length <= 6 ? t : t[0];
}

module.exports = { rewrite, printCharText, chooseAbbreviations, encode, finalCase, packWords, caseOf, keyOf, LOWER, UPPER, CONTROL,
  NL, TAB, SPACE, SHIFT_UPPER, SHIFT_LOWER, EOS, FIRST_ABBREV, EXT_ABBREV, EXT_ABBREV2, MAX_ABBREV, abbrevCodes, abbrevNumber };
