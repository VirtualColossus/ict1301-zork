# Z-machine coverage

The interpreter implements **Z-machine version 3**, the version Infocom used for Zork I,
II and III and most of its early games. It implements every version 3 instruction. The
ones that control the screen layout are accepted and do nothing, since the Flexowriter is
a typewriter with no screen to lay out. It has been tested with **Zork I release 119**,
**Zork II release 63** and **Zork III release 25**.

The reference used is *The Z-Machine Standards Document* (version 1.1).

## Instructions

The dispatch tables are in [`asm/ztables.asm`](../asm/ztables.asm). Instructions marked
*overlay* are kept on the drum and read into the IAS when first needed.

### Two operands (2OP)

| Number | Instruction | | Number | Instruction | |
|---|---|---|---|---|---|
| 1 | `je` | yes | 13 | `store` | yes |
| 2 | `jl` | yes | 14 | `insert_obj` | yes (overlay) |
| 3 | `jg` | yes | 15 | `loadw` | yes |
| 4 | `dec_chk` | yes | 16 | `loadb` | yes |
| 5 | `inc_chk` | yes | 17 | `get_prop` | yes |
| 6 | `jin` | yes | 18 | `get_prop_addr` | yes |
| 7 | `test` | yes | 19 | `get_next_prop` | yes (overlay) |
| 8 | `or` | yes | 20 | `add` | yes |
| 9 | `and` | yes | 21 | `sub` | yes |
| 10 | `test_attr` | yes | 22 | `mul` | yes |
| 11 | `set_attr` | yes | 23 | `div` | yes (overlay) |
| 12 | `clear_attr` | yes | 24 | `mod` | yes (overlay) |

### One operand (1OP)

| Number | Instruction | | Number | Instruction | |
|---|---|---|---|---|---|
| 0 | `jz` | yes | 9 | `remove_obj` | yes (overlay) |
| 1 | `get_sibling` | yes | 10 | `print_obj` | yes |
| 2 | `get_child` | yes | 11 | `ret` | yes |
| 3 | `get_parent` | yes | 12 | `jump` | yes |
| 4 | `get_prop_len` | yes | 13 | `print_paddr` | yes |
| 5 | `inc` | yes | 14 | `load` | yes |
| 6 | `dec` | yes | 15 | `not` | yes |
| 7 | `print_addr` | yes | | | |

### No operands (0OP)

| Number | Instruction | |
|---|---|---|
| 0, 1 | `rtrue`, `rfalse` | yes |
| 2, 3 | `print`, `print_ret` | yes |
| 4 | `nop` | yes |
| 5, 6 | `save`, `restore` | yes (overlay): to and from magnetic tape on deck 2 |
| 7 | `restart` | yes (overlay) |
| 8, 9 | `ret_popped`, `pop` | yes |
| 10 | `quit` | yes: Flossie stops |
| 11 | `new_line` | yes |
| 12 | `show_status` | accepted, does nothing: there is no status line |
| 13 | `verify` | always succeeds (see below) |

### Variable operands (VAR)

| Number | Instruction | |
|---|---|---|
| 0 | `call` | yes: up to 3 arguments and 15 locals |
| 1, 2 | `storew`, `storeb` | yes |
| 3 | `put_prop` | yes (overlay) |
| 4 | `sread` | yes (overlay): reads a line from the Flexowriter and splits it into words |
| 5, 6 | `print_char`, `print_num` | yes (`print_num` is an overlay) |
| 7 | `random` | yes (overlay) |
| 8, 9 | `push`, `pull` | yes |
| 10, 11 | `split_window`, `set_window` | accepted, do nothing: there is no upper window |
| 19, 20 | `output_stream`, `input_stream` | accepted, do nothing |
| 21 | `sound_effect` | accepted, does nothing |

## How it differs from a standard interpreter

**No status line.** The header tells the game a status line isn't available (flags 1,
bit 4) and the screen can't be split (bit 5). Zork shows the score and moves with its
`score` command instead.

**No transcript.** `output_stream` does nothing, so Zork's `script` command records
nothing.

**`verify` always succeeds.** The checksum can't be checked, because the preprocessor
changes the story file: it replaces the first word of each string kept in memory with
an index to its converted text.

**Text is converted in advance.** The 1301 never decodes Infocom's compressed text. The
preprocessor finds every string in the story file (the text after `print` and
`print_ret`, object names, dictionary words and the strings area at the end of the
file), converts it to Flexowriter codes and compresses it again with its own
abbreviations. `print_addr` and `print_paddr` then only work on strings the preprocessor
found. A game that prints text from somewhere else in memory, or that builds Z-encoded
text while it runs, would print the wrong thing.

**Flexowriter characters only.** Output is limited to letters, digits, space and
`. , - ( ) / $ % @ * &`. Other punctuation is rewritten as described in
[PREPROCESSOR.md](PREPROCESSOR.md): for example `can't` becomes `cannot`, and the `>`
prompt becomes `*`. Typed input is limited to the same keys, so a few dictionary words
can't be typed: six of Zork I's 684 (`"`, `fcd#` and four `#` debugging commands), and
five each of Zork II's 689 and Zork III's 600 (`"` and four `#` debugging commands).

**Up to three word separators.** The tokeniser handles a dictionary with up to three
separator characters. Zork I, II and III each have three: `.` `,` `"`.

**The same random numbers every game.** `random` uses the same generator as the
reference Z-machine and always starts from the same seed, so that every run can be
checked instruction by instruction.

**Saved games are Flossie's own.** `save` writes to the tape on deck 2: Zork's stack and
position, then the pages of dynamic memory (46 blocks for Zork I, 47 for Zork II, 51 for
Zork III). It is not a Quetzal file, and `restore` reads only tapes written this way by
the same game and release, since the save format changed in January 2027.

**RESTART copies from the drum.** The installation tape's loader keeps a copy of dynamic
memory on the drum, after the overlays, and `restart` copies it back (about 2 seconds).
Until January 2027 there was no room for the copy, and `restart` read dynamic memory back
from the installation tape on deck 1, which had to stay mounted.

## Limits

| Limit | Value |
|---|---|
| Story file version | 3 only |
| Z-machine stack | 110 words, for values and call frames together. The deepest seen in play is 90. |
| Pages of memory in the IAS at once | 7 of 256 bytes, the rest paged from the drum |
| Drum space | The game's memory, its converted text, the tables and the interpreter's overlays must fit in the 36,000 words of the three main drum bands. Zork I uses about 32,800, Zork II about 35,200 and Zork III about 34,200, including RESTART's copy of dynamic memory (2,800 to 3,000 words). |
| Line width | 72 characters |

## What hasn't been done

- **Other games.** Infocom's other version 3 games (Planetfall, Enchanter and so on)
  aren't open source yet. Planetfall, measured, would need about 45,700 drum words, so
  it would also need the preprocessor to pack the drums harder.
- **Errors in a game.** The interpreter assumes a correct story file. Division by zero,
  stack overflow and instructions from later versions of the Z-machine aren't trapped:
  depending on the error, Flossie stops, runs on wrongly, or keeps going round a loop
  until stopped from the console.
- **Interrupting a running game.** Once started, the only way to stop is the console's
  Stop button, or Zork's `quit`.

## How it was checked

A reference Z-machine in JavaScript ([`asm/zref.js`](../asm/zref.js)) runs on the same
drum image, with the same text tables, word wrap and random numbers. The tests run
Virtual Flossie's own code without a browser, type moves on the simulated Flexowriter,
record the program counter of every Z-instruction the 1301 obeys, and compare the run
with the reference. For a nine-move game they agree on all 14,135 instructions and every
character typed. Further tests cover saving and restoring on tape, restarting, and
loading the whole game from the tape and boot cards. Zork II and Zork III pass the
same tests, including 31-move sessions (40,130 and 38,894 instructions) and restarting; they are the first games to execute `pull`.
