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

Zork's data fills the main drums up to word 31937, and the interpreter's five overlays
follow it, to word 32549. The reserved bands are untouched. There is no spare copy of
dynamic memory for RESTART: it reloads from the installation tape (see
[INSTALL-TAPE.md](INSTALL-TAPE.md)). The same goes for all three games.

| Region | Drum words | Words |
|---|---|---|
| Dynamic memory, pages 0–44 | 00000–03149 | 3,150 |
| The rest of memory, pages 45–274 | 03150–19249 | 16,100 |
| Flexowriter text | 19250–29015 | 9,766 |
| String, abbreviation, dictionary, keyboard and character tables | 29020–31937 | 2,918 |
| The interpreter's five overlays (599 words, each starting on a fresh decade) | 31940–32549 | 610 |
| Free | 32550–35999 | 3,450 |

`out/zork1-flossie-report.md` lists every table, and `out/zork1-flossie-layout.json`
gives their formats.

Memory is in 256-byte pages of 64 words, 4 bytes a word. Every page starts on a
decade boundary 70 words apart (page p is at decade 7p), so any page is read, or
written back, with one 7-decade transfer.

Saved games go to magnetic tape, which keeps the drum free for the interpreter.

## Layout (Zork II)

Zork II is bigger. With a drum copy of dynamic memory, as Zork I first had, it would
need about 38,550 words, 2,550 more than the drums hold; reloading from tape instead is
what makes it fit.

| Region | Drum words | Words |
|---|---|---|
| Dynamic memory, pages 0–45 | 00000–03219 | 3,220 |
| The rest of memory, pages 46–293 | 03220–20579 | 17,360 |
| Flexowriter text | 20580–31736 | 11,157 |
| String, abbreviation, dictionary, keyboard and character tables | 31740–34717 | 2,978 |
| The interpreter's five overlays (599 words, each starting on a fresh decade) | 34720–35329 | 610 |
| Free | 35330–35999 | 670 |

The punctuation rules are the same as for Zork I. Zork II's text has its own
abbreviations, chosen by the same method.

## Layout (Zork III)

With a drum copy of dynamic memory Zork III would need about 37,640 words.

| Region | Drum words | Words |
|---|---|---|
| Dynamic memory, pages 0–49 | 00000–03499 | 3,500 |
| The rest of memory, pages 50–295 | 03500–20719 | 17,220 |
| Flexowriter text | 20720–30833 | 10,114 |
| String, abbreviation, dictionary, keyboard and character tables | 30840–33527 | 2,688 |
| The interpreter's five overlays (599 words, each starting on a fresh decade) | 33530–34139 | 610 |
| Free | 34140–35999 | 1,860 |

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
