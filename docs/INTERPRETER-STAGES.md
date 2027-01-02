> The development log: how the interpreter was built and tested, stage by stage. The
> `stage*` files it mentions are made by the stage tests when you run them.

# The Zork interpreter for Flossie

## Stage 1: printing on the Flexowriter

### Try it in the simulator

1. In the Store Viewer, Import/Export IAS & Drums, upload `stage1-store.csv`
   (the Zork drums plus this program; CR1 is already set to `004100`).
2. Set the Mill Switch to **Hex**.
3. Open the Flexowriter and press Start.

It types Zork's opening: the version banner, release and serial number, then
West of House, its description and the mailbox, followed by the Flood Control
Dam #3 brochure, which tests long text, word wrap and punctuation. About three
minutes at 10 characters a second, then it stops on function 11.

### Files

| File | Purpose |
|---|---|
| `print.asm` | The print routine (stage 1 of the interpreter) |
| `common.asm` | Masks and constants shared by the stages |
| `asm1301.js` | Assembler: two instructions per word, labels, symbols, CALL/ENTER/RET linkage |
| `test-stage1.js` | Builds the test driver, assembles it, makes `stage1-store.csv`, runs it headless and checks the output |
| `stage1.txt` | The assembled program with its source on each line |
| `stage1-output.txt` | What the Flexowriter typed in the headless run |

```
node test-stage1.js --sim /path/to/simulator          # opening text
node test-stage1.js --sim /path/to/simulator --all    # all 383 strings-area strings
```

Both pass: the Flexowriter output matches the expected text character for
character (1,570 characters for the opening, 29,674 for `--all`). At the real
10 cps the opening takes 174 s of simulated time, almost all of it typing.

### How the print routine works

`PRINTS` takes a text pointer in `TPTR`. It reads the drum a decade at a time
into a 10-word buffer, skipping the transfer when that decade is already there,
and takes codes from each word two digits at a time from the right.

* Codes below C0 go to the word-wrap layer.
* C0–F9 are abbreviations 0–39: a hex subtract of C0 leaves the number in
  decimal digits, which then modifies the address of a `LDB` through function 28.
* FE nn is abbreviation 40+nn (decimal add).
* FF ends the string.

Abbreviations are one word each and live in the IAS (copied from the drum with
one `81` transfer at start-up), so they cost no drum time.

The word-wrap layer (`OUTC`, `FLUSHW`) collects a word, then types it on the
current line if it fits within `WIDTH` columns (72) or starts a new line first.
Shift codes are buffered with the word but take no column. Strings run on into
each other, so "There is a " + "small mailbox" + " here." wraps as one sentence.
Call `FLUSHW` before waiting for input.

`TYPEC` waits for indicator 67 and types the code, but skips a shift code when
indicator 69 already shows that case.

### Conventions

* Subroutines are entered by a jump in the left half of a word (`CALL`). The
  jump leaves the return link in A, the subroutine stores it with `ENTER link`
  as its first instruction, and returns with `RET link`.
* Decimal functions (60–68) for counters and addresses, hex functions (70–78)
  for codes, so the Mill Switch must be on Hex.
* IAS used by the test: program 0100–0369, string list 1000+, abbreviations
  1800–1939, drum buffer 1950–1959, word buffer 1960–1999.

## Stage 2: Z-machine memory

`mem.asm` gives the interpreter the game's memory:

| Routine | Does |
|---|---|
| `RDB` | `ZV` := byte at `ZA` |
| `RDW` | `ZV` := 16-bit word at `ZA` (any alignment, across pages too) |
| `WRB`, `WRW` | write a byte or word at `ZA` |
| `MEMFLUSH` | write every changed page back to the drum (before SAVE, or at the end) |

`ZA` and `ZV` hold binary values as hex digits, as the Z-machine uses them.

Memory is cached in the IAS in 8 frames of 80 words, one 256-byte page each,
chosen by the low three bits of the page number. The address is taken apart one
hex digit at a time, and each digit indexes a small decimal table through function
28: the 1301 adder carries 10–15 properly, so a hex digit can be added straight to
a decimal address. That turns the binary address into a decimal IAS address without
any division. A page that isn't cached is read with one `81` transfer (7 decades
for dynamic memory, 8 for the rest), after writing back the page it replaces if the
game changed it.

`gen-memtables.js` builds those tables (`memtables.asm`) from the drum layout.

### Test

```
node test-stage2.js --sim /path/to/simulator [--seed 1] [--ops 220]
```

It does a few hundred random reads and writes: bytes and words, odd addresses,
words split across pages, all over memory so frames are evicted and written back,
and reads of written values after their page has been evicted and read again. It
checks every value read, and after `MEMFLUSH` it checks every byte of memory on the
drum. Five different seeds all pass.

The test now runs the current memory routines: five bytes a word, pages 60 words
apart and seven frames of 60 words, with `MEMFLUSH` taken from overlay 5 in
`ovl.asm`. Since January 2027 it also reads and writes words that straddle two drum
words, and bytes 254 and 255 (the last full word of a page and its one-byte word).
Five seeds, and a run of 229 operations, all pass.

`stage2-store.csv` runs the same test in the simulator: import it, Mill Switch on
Hex, Start. After about 3.5 seconds the Flexowriter types **PASS** (or **FAIL** if any
value read was wrong).

With the stage 2 design (eight frames, pages 70 words apart) a read from a cached page
took about 1.3 ms; a page not in the cache added one drum transfer of 7 decades (about
10 ms on average, 4 to 15 ms depending on where the drum is in its turn), and another if
the page it replaced had to be written back. IAS used by the test now: program
0100–0386, tables 0600–0727, frames 1100–1519.

## Stage 3: the Z-machine

`zmach.asm` is the interpreter proper: all four instruction forms, operand types,
variables, calls and returns, branches, arithmetic, objects, attributes,
properties, printing and `random`. `zref.js` is a reference Z-machine in
JavaScript running on the same drum image, with the same text tables, word wrap
and random numbers, used to check the 1301 instruction by instruction.

## Stage 4: playing

### Try it in the simulator

Import `zork-store.csv`, Mill Switch on **Hex**, open the Flexowriter, Start.
After the opening, type commands at the `*` prompt (Zork's `>`) and press Enter;
Escape (CANCEL) starts the line again. Each key is echoed as you type it.

### What was added

* `read`: waits on indicator 68, takes each key with 38 0056, turns its 1301 code
  into ZSCII, stores it in Zork's text buffer and echoes it.
* The tokeniser: splits the line into words and separators, encodes each word in
  Z-characters, finds it in the dictionary (a search of the sorted `dictKeys` table
  on the drum) and fills Zork's parse buffer.
* Overlays (`ovl.asm`): rarely used code lives on the drum and is read into a
  190-word IAS area when wanted: OV1 divide, remainder, random and print_num;
  OV2 insert_obj, remove_obj, get_next_prop and put_prop; OV3 line input; OV4 the
  tokeniser. A stub loads the overlay (one 81 transfer, skipped if it is already
  there) and jumps in. The assembler's `SEGMENT`/`ENDSEG` keep overlay code apart,
  and `build.js` places it on the drum.
* The memory cache is now fully associative with least-recently-used replacement,
  checking the last page used first; every memory page starts on a decade
  boundary so each frame is 70 words (60 since January 2027; see Speed); and instruction fetch has a fast path that
  remembers where the PC is in the IAS.

### Function 28 and hex digits

Function 28 adds a hex digit (0-15) to a decimal address correctly only while the
address's last digit plus the digit is at most 19: the adder can carry one, not
two. Tables indexed by a hex digit are placed with `TALIGN`, and a hex digit is
made decimal (a decimal clear add) before it is added to any other number.

### Test

```
node test-play.js --sim /path/to/simulator [--keys "open mailbox\ntake leaflet\n"]
```

Builds everything (`build.js`), writes `zork.txt`, `zork-overlays.txt` and
`zork-store.csv`, types the moves on the simulated Flexowriter and compares every
Z-instruction and all the output with the reference. With the default nine moves
(open mailbox ... take lamp): the same 14,135 instructions and the same 1,910
characters of output.

### IAS map

| IAS | Use |
|---|---|
| 0010-920 | Interpreter code and data (9 words spare after it) |
| 930-1039 | Z-machine stack, 110 words (the most seen in play is 90) |
| 1040-1135 | Dispatch tables |
| 1140-1267 | Memory tables |
| 1270-1459 | Overlay area |
| 1460-1879 | 7 page frames of 60 words |
| 1880-1959 | 80 abbreviations |
| 1960-1999 | Drum buffer, word-wrap buffer |

### Speed

For Zork I's nine test moves: 109 s of computing, plus typing. A quarter of it is drum
transfers, mostly page misses; the rest is 1301 instructions, about 380 for each
Z-instruction.
`profile.js` shows where the time goes; `cachesim.js` replays Zork's memory accesses
against other cache designs.

```
node asm/profile.js --sim /path/to/simulator [--game zork2] ["keys"]
node asm/cachesim.js [--game zork2] ["keys"]
```

Both were updated for five bytes a word in January 2027. `profile.js` builds the
interpreter itself, counts overlay code under its overlay, and measures drum time with
the simulator's own drum model. `cachesim.js` gives each design's IAS cost and an
estimated drum time; for Zork I, seven frames need 24% fewer transfers than five, and five
26% fewer than four.

Later (December 2026) Roger Holmes suggested shorter code for the busiest routines,
using the Mill Switch's binary versions of functions 76 (add one to a store word) and
78 (compare without changing B): FETCHB adds one to the PC in the store, MEMADDR adds
straight from its tables, and the frame search counts down with 78. With the same
trick in RWSPLIT and WWSPLIT, the code shrank by ten words (19 now spare) and the
nine-move test runs 3.6% faster for Zork I, 4.5% for Zork II and 4.3% for Zork III,
with every Z-instruction and all the output unchanged.

A second round, also from Roger (January 2027): FBGET takes the next byte with one
function 58 (double-length shift of B into C) and an AND, as 58 fills B with 9s when
the byte is 50-9F; the start of FBSLOW drops two instructions; and each resident
routine's link word now sits where its last RET was, so the routine falls into it,
saving a word and a 12 us jump whenever its last instruction is in a right half
(other exits still jump to it; overlay routines keep theirs outside the overlay).
The code shrank by 17 more words (36 spare) and the test runs 2.7% faster for Zork I,
2.6% for Zork II and 2.9% for Zork III.

A third change, again Roger's idea (January 2027), packs five bytes into each drum word
instead of four. Digits 1-2 of a word hold its number of bytes and digits 3-12 the
bytes, so a page is 52 words and the pages sit 60 words (6 decades) apart. MEMADDR
finds the word and the byte in it from two tables (32 times the high hex digit, 2 times
the low one) and a single function 59 shift that divides by ten, so no division is
needed. The shorter frames let the IAS hold five instead of four: the memory tables
were interleaved and MEMFLUSH moved into overlay 5 to make room, leaving 8 words spare.
With a fifth frame the nine-move test needs about a quarter fewer drum transfers, and
runs 10.5% faster for Zork I, 10.2% for Zork II and 5.6% for Zork III, with every
Z-instruction and all the output unchanged. The drum images shrink by 2,700 to 2,900
words, and the installation tapes by 15 to 17 blocks. That left room on the drum for
RESTART's copy of dynamic memory again (see Stage 5); restart's constants moved into
overlay 5 with it, leaving 9 words spare.

A fourth round from Roger (January 2027) made the nine-move test 17% faster for Zork I
and 18% for Zork II and III, again with every Z-instruction and all the output
unchanged. Measured one on top of the other for Zork I (132.1 s before):

| Change | Time | IAS words spare |
|---|---|---|
| Many small savings (below) | 125.5 s | 89 |
| First order of each case moved into its dispatch table word | 125.4 s | 136 |
| Dispatch on the opcode's top digit | 115.5 s | 139 |
| Seven page frames instead of five | 109.2 s | 9 |

* Routines hand values over in B: FETCHB, RDB, RDW and DRUMWORD leave their result there,
  and READVAR, WRITEVAR, WRB, STORERES and DRUMWORD take their argument there, so the
  loads and stores around the calls have gone.
* FETCHB counts down the bytes left before it takes one, and jumps when the count goes
  negative. Digits 1-2 of each memory word therefore hold its number of bytes less one.
* BRTEST adds the condition (0 for true, 80 for false) to the branch byte and tests one
  bit, instead of four jumps.
* Comparisons in `print.asm` use 78, which keeps the code in B, and NEXTC and PRINTS
  split words with 59. LOADDEC and OVLOAD run into the drum order they have just built.
* Duplicate constants share a word, and 1-8, 10, 20, 40 and 80 (hex) are labels on the
  PLENT and BITMASK tables, which hold those values anyway.
* A dispatch table word holds the instruction's first order and then a jump to the rest,
  so the overlay stubs and the shortest instructions fit in the table entirely.
* TTOP switches on the opcode's top digit, which gives the form and the operand types, so
  the common two-operand instructions fetch their operands without testing any types.

The same round fixed a bug in RESTORE: see Stage 5.

## Stage 5: save, restore, restart

All three are in overlay 5.

**SAVE** writes the game to the magnetic tape on **deck 2**, which needs a writing
ring. It writes changed pages back to the drum, rewinds the tape and writes 46
blocks: a header (`ZRK2` and the release, the PC at the save instruction's branch,
the frame and stack pointers, the random seed, then the Z-machine stack), then the
45 pages of dynamic memory, 52 words each, passed from the drum through frame 0.
About 5 seconds. With no tape on deck 2, or one without a writing ring, it fails and
Zork says "Failed.".

**RESTORE** rewinds deck 2, reads the header, checks it starts with `ZRK2` and the
release, reads each page into frame 0 and writes it to the drum, then restores the
stack and pointers and carries on from the save ("Ok.").

The header is read into a page frame, so RESTORE writes changed pages back first, and
empties the page cache if the header is wrong. Until January 2027 it did neither: after
"Failed." the game went on with a page overwritten by the header, and soon went wrong.
Save tapes from before the seven-frame version began with `ZORK`; they are refused,
because their pages and stack are laid out differently.

**RESTART** copies dynamic memory back from a spare copy on the drum, 20 decades at a
time through the page frames, then empties the page cache and starts again: about
2 seconds. The installation tape's loader makes the copy, after the overlays, with
pairs of one-word blocks whose `81` and `80` orders it obeys (see INSTALL-TAPE.md).
The first version also restarted from a drum copy. At four bytes a word Zork II and III
had no room for one, so from then until January 2027 restart rewound the installation
tape on deck 1 and read those blocks again (about 10 seconds, and the tape had to stay
on deck 1). Five bytes a word made room for the copy again.

Each save or restore block's drum transfer waits until the tape has finished with the block (Read
or Write Unit Ready, then Deck Address Ready), as the manual requires.


### Tests

```
node test-play.js --sim ... --keys "open mailbox\ntake leaflet\nsave\nnorth\ndrop leaflet\nrestore\nlook\ninventory\n"
```

The harness loads a blank tape on deck 2 (`--mag 2:blank`). It matches the reference
(which saves and restores in the same way): 11,050 instructions. The copy that
restart uses is made by the tape's loader, so restart is tested by `test-tape.js`, which
loads from the tape, then saves, restores and restarts: 13,582 instructions.

## Stage 6: the installation tape

`mktape.js` makes `zork-tape.MTF`: the loader (`loader.asm`), the drums and the
interpreter, 190 blocks. `INSTALL-TAPE.md` tells the operator how to load it: Zork's
tape on deck 1, a blank tape on deck 2, three bootstrap words at IAS 0000-0002, CR1 =
004000, Start. About 25 seconds later Zork types its opening.

Three boot cards (`mkcards.js`, `zork-boot-cards.json`) do the same without the
console: Initial Orders reads them in its IAS-only mode (Manual Indicator 29), checks
the card count and sum, and jumps straight to the bootstrap. `test-cards.js` boots
from them headless.

`test-tape.js` does the console version headless, then plays, saves and restores, and
compares every Z-instruction and all the output with the reference.

The interpreter now clears the first word of its stack at the start: it is saved with
the stack, and an IAS word that has never been written holds the number 0 in the
simulator rather than a string, which upset the simulator's parity check on
Register B. (The simulator's `oddparity()` now copes with that too.)
