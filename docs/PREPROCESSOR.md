# The preprocessor (zork2flossie)

Turns a Z-machine version 3 story file (Zork I release 119, Zork II release 63 or
Zork III release 25, from Microsoft's MIT-licensed `historicalsource` repositories) into
a drum image for Virtual Flossie, laid out for a 1301 Z-machine interpreter that prints
on the Galdor Flexowriter. The examples below use Zork I; for the others, replace
`zork1` with `zork2` or `zork3`.

```
node zork2flossie.js zork1.z3 --out out      # build
node verify.js zork1.z3 out/zork1-flossie-store.csv out/zork1-flossie-layout.json
```

Options: `--width N` (line width recorded for the interpreter's word wrap, default 72),
`--code-start N` (override where routines begin, if the automatic search gets it wrong
for another game).

## Files

| File | Purpose |
|---|---|
| `zork2flossie.js` | The preprocessor |
| `zmachine.js` | v3 story reader: Z-strings, instruction decoder, routine scan, objects, dictionary |
| `flexo.js` | Flexowriter codes, punctuation rewriting, abbreviation compression, packing |
| `asm/` | The interpreter, the 1301 assembler, the build and the tests |
| `headless/` | Runs the simulator's own `computer.js` in Node; `addprogram.js` puts a program into a store CSV |
| `zork1.z3`, `zork2.z3`, `zork3.z3`, `LICENSE-ZORK` | Zork I, II and III from Microsoft's `historicalsource` repositories (MIT licence) |
| `verify.js` | Reads the store file as the simulator does, does every lookup the interpreter will do, and checks it against the story file |
| `out/zork1-flossie-store.csv` | Store file for the Store Viewer's Import/Export IAS & Drums |
| `out/zork1-flossie-layout.json` | Region addresses, constants and word formats, for the interpreter |
| `out/zork1-flossie-report.md` | Layout table and substitution counts |
| `out/zork1-punctuation-changes.txt` | Every string whose text changed, before and after, for proofreading |

## Layout (Zork I)

Zork's data fills the main drums up to word 29187, and the interpreter's five overlays
follow it, to word 29809. The build (`asm/build.js`) then puts RESTART's copy of dynamic
memory on the next multiple of 20 decades; the installation tape's loader makes the copy
(see [INSTALL-TAPE.md](INSTALL-TAPE.md)). The reserved bands are untouched. All three
games are laid out this way.

| Region | Drum words | Words |
|---|---|---|
| Dynamic memory, pages 0–44 | 00000–02699 | 2,700 |
| The rest of memory, pages 45–274 | 02700–16499 | 13,800 |
| Flexowriter text | 16500–26265 | 9,766 |
| String, abbreviation, dictionary, keyboard and character tables | 26270–29187 | 2,918 |
| The interpreter's five overlays (605 words, each starting on a fresh decade) | 29190–29809 | 620 |
| Unused, so that the copy starts on a multiple of 20 decades | 29810–29999 | 190 |
| RESTART's copy of decades 0–279 (dynamic memory) | 30000–32799 | 2,800 |
| Free | 32800–35999 | 3,200 |

`out/zork1-flossie-report.md` lists every table, and `out/zork1-flossie-layout.json`
gives their formats.

Memory is in 256-byte pages of 52 words, 5 bytes a word; the last word holds only
byte 255. Digits 1-2 of each word give the number of bytes in it less one (4, or 0 in the
last word) and digits 3-12 hold the bytes, first byte first. Every page starts on a decade
boundary 60 words apart (page p is at decade 6p), so any page is read, or written back,
with one 6-decade transfer.

Until January 2027 pages were 64 words of 4 bytes, 70 words apart. Packing five bytes
into a word was Roger Holmes's suggestion; the shorter pages leave room in the IAS for
more page frames (five instead of four at first, seven now), and free 2,700 to 2,900 drum words in each game.

Saved games go to magnetic tape, which keeps the drum free for the interpreter.

## Layout (Zork II)

Zork II is bigger, and only fits with RESTART's copy because of five bytes a word: at
four bytes a word the copy would have needed about 38,550 words, 2,550 more than the
drums hold, so until January 2027 RESTART reloaded from the installation tape instead.

| Region | Drum words | Words |
|---|---|---|
| Dynamic memory, pages 0–45 | 00000–02759 | 2,760 |
| The rest of memory, pages 46–293 | 02760–17639 | 14,880 |
| Flexowriter text | 17640–28796 | 11,157 |
| String, abbreviation, dictionary, keyboard and character tables | 28800–31777 | 2,978 |
| The interpreter's five overlays (605 words, each starting on a fresh decade) | 31780–32399 | 620 |
| RESTART's copy of decades 0–279 (dynamic memory) | 32400–35199 | 2,800 |
| Free | 35200–35999 | 800 |

The punctuation rules are the same as for Zork I. Zork II's text has its own
abbreviations, chosen by the same method.

## Layout (Zork III)

| Region | Drum words | Words |
|---|---|---|
| Dynamic memory, pages 0–49 | 00000–02999 | 3,000 |
| The rest of memory, pages 50–295 | 03000–17759 | 14,760 |
| Flexowriter text | 17760–27873 | 10,114 |
| String, abbreviation, dictionary, keyboard and character tables | 27880–30567 | 2,688 |
| The interpreter's five overlays (605 words, each starting on a fresh decade) | 30570–31189 | 620 |
| Unused, so that the copy starts on a multiple of 20 decades | 31190–31199 | 10 |
| RESTART's copy of decades 0–299 (dynamic memory) | 31200–34199 | 3,000 |
| Free | 34200–35999 | 1,800 |

## Text

Game text is stored as Flexowriter key codes with the shift codes already in place, so
the interpreter only types codes out. A string starts with a shift before its first
case-dependent character; the interpreter skips any shift code that indicator 69 says is
already in effect. Across all of the strings area that costs 2,005 shifts for 29,381
characters (about 7% more typing).

Text is compressed with 80 abbreviations chosen for this text. Each is one word (at
most five codes and FF), so the interpreter keeps them all in the IAS and abbreviation n
is simply word n. The reference codes are chosen so the 1301 never converts hex to
decimal: C0–C9, D0–D9, E0–E9 and F0–F9 are abbreviations 0–39 (the code minus C0, done in
hex, leaves the number in decimal digits), and FE nn is abbreviation 40+nn with nn in
decimal. `--abbrevs N` changes the number (up to 240, using FD nn for 140 onwards).

## Punctuation (best efforts)

| Zork | Flexowriter | Why |
|---|---|---|
| `can't`, `don't`, `It's`, `you're`, `I'm` … | `cannot`, `do not`, `It is`, `you are`, `I am` | No apostrophe; contractions are written out |
| `troll's axe` | `trolls axe` | Possessives lose the apostrophe |
| `"` | `*` | No quotation marks |
| `?` `!` | `.` | |
| `:` | ` -` | |
| `;` | `,` | |
| `#3` | `No.3` | |
| `>` prompt, `<` | `*` | |

What the Flexowriter prints in upper case for five keys (0, 1, 11, `*` and `&`) isn't
known yet, so the preprocessor doesn't use them. If they turn out to print characters the
games need, add them to the tables at the top of `flexo.js` and rebuild.

Six dictionary words cannot be typed (`"`, `fcd#` and four `#` debugging commands).

## How the interpreter finds text

* Inline `print`/`print_ret` text, object names and dictionary words stay in memory, but
  their first Z-word is replaced by the original terminator bit plus a BCD index. Because
  the index is BCD it can be added to a table address without conversion.
* `print_paddr` and `print_addr` above the strings-area start binary-search `strArea`.
* `strInline` also gives each inline string's length, so the interpreter skips it in one add.
* The tokeniser encodes a typed word to z-chars with the `keyboard` table and binary-searches
  `dictKeys`, which holds each dictionary word's encoded bytes and its address.

Full formats are in `zork1-flossie-layout.json` under `formats`.

## Loading the image into the simulator

Open the Store Viewer, choose Import/Export IAS & Drums, and upload
`out/zork1-flossie-store.csv`. The import also sets the registers and the IAS to zero.
That file holds the drums only, without the interpreter; `dist/zork-store.csv` has both
and is ready to run.
