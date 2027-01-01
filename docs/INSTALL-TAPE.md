# Zork on Flossie, from magnetic tape

`zork-tape.MTF` holds everything: a small loader, the drum contents (the game,
its text and the interpreter's overlays), and the interpreter itself. Three boot
cards start it, or three words entered on the console.

You need the simulator files from `flossie-magtape` (`magtape.js`, `computer.js`,
`index.htm`), which can write magnetic tape.

## Before you start

1. **Mill Switch: Hex.** The loader and the game both need it, and a program can't
   set it.
2. **Deck 1: Zork.** Click tape drive 1, choose `zork-tape.MTF`, leave **Fit a
   writing ring** unticked, and Load Tape.
3. **Deck 2: for saved games.** Click tape drive 2 and **Load Blank Tape**. A blank
   tape comes with a writing ring, so the game can save on it. (To restore a game,
   load its saved tape here instead; see below.)
4. Open the **Flexowriter** window.

## Booting: the ZORK1BOOT cards

1. In the **Zork** card drawer, choose **ZORK1BOOT** to put its three cards in the
   card reader.
2. Set **Manual Indicator 29** (and no others).
3. Press **Initial Orders**, then **Start**.

The tape runs for about **24 seconds**, then Zork types its opening on the
Flexowriter.

The cards use Initial Orders' "input of programs to I.A.S. only" mode (Initial
Orders Manual, section 12), selected by Manual Indicator 29:

| Card | Columns 15-74 | Columns 75-80 |
|---|---|---|
| Leader | first address `0000`, entry order pair `004000 000000`, decimal sum of the words `119843005821`, number of words `5`, number of cards `3` | `420371` |
| Program | the five words for IAS 0000-0004: `390021001820` `724002004001` `005820000000` `0` `0` | `420004` |
| Trailer | | `004395` |

The trailer makes Initial Orders check the number of cards and the sum (it stops
with 08 0001 or 09 0001 if either is wrong), then obey the entry order pair, a jump
to 0000. That is the same three-word bootstrap as below: read block 1 of the tape
(the loader) into IAS 1820, wait for it, jump to it.

To use the cards, add the ZORK1BOOT entry from `dist/zork-boot-cards.json` to the
simulator's `carddata.json`, where it appears in drawer 5, the Zork drawer (likewise
ZORK2BOOT and ZORK3BOOT from `zork2-boot-cards.json` and `zork3-boot-cards.json`; the
three decks hold the same bootstrap). The simulator's `js/drawer.js` lists the drawers,
so "Zork" must be the sixth (a drawer's id is its position, counting from 0). Raise
`DB_VERSION` there too whenever cards or drawers are added: browsers keep the cards in
IndexedDB, and only an upgrade adds new ones for someone who has used the simulator
before. `npm run build` makes the decks again.

Why not the fast-read cards of section 8? Fast read is part of Initial Orders'
normal mode, which stores everything on the drum and needs an entry word (E) to
bring the start of the program into the IAS, followed by a stop for the operator.
The IAS-only mode loads straight into the IAS and enters the program without
stopping, so three cards do it all. Putting the whole 24-word loader on cards
gains nothing either: it would need six cards instead of three, and the loader is
already the first block on the tape.

## The bootstrap by hand: three words at IAS 0000-0002

Without the card reader, the same three words can be entered on the console.

| IAS | Word | |
|---|---|---|
| 0000 | `390021 001820` | read the first block from deck 1 into IAS 1820 |
| 0001 | `724002 004001` | wait until it has been read (Read Unit Ready), then go on |
| 0002 | `005820 000000` | jump to the loader at 1820 |

Enter them the way Roger's tutorial stores a word, once for each:

1. **Auto Manual** to **Manual**, and the switch next to **Lamp Test** to
   **Hold CR**.
2. Set the twelve **Arithmetic Register** switches to the word (for example
   `390021001820`) and press its white **Set** button.
3. Set **Control Register 1** to `410000` for location 0000 (`410001` for 0001,
   `410002` for 0002) and press its white **Set** button.
4. Press **Start**: Register A is stored in that location.

Then start it:

5. Switch back to **Circ + 1** and **Auto**.
6. Set **Control Register 1** to `004000`, press **Set**, and press **Start**.

The loader writes the three main drums from decade 0 to 3569 (everything outside
the reserved bands, apart from the last 30 decades). The reserved band and Initial
Orders are not touched.

Shortcut: `dist/zork-boot.csv` holds just the bootstrap (and `004000` in CR1). Importing
it with the Store Viewer sets the IAS and CR1 in one go, then press Start, but note
that the import also clears the IAS and all three drums.

## Saving and restoring

* **save** rewinds the tape on deck 2 and writes the game to it in 46 blocks (about
  5 seconds). Zork says "Ok.". With no tape on deck 2, or one without a writing ring,
  it says "Failed.". Each save starts the tape again, so one tape holds one saved
  game.
* To keep it, click tape drive 2 and **Save Tape (MTF)**, which downloads `tape2.MTF`.
* **restore**: load the saved tape on deck 2 (no writing ring needed), then type
  `restore`. It checks the tape is a Zork save and puts the game back as it was.
  To save again on the same tape, load it with **Fit a writing ring** ticked.
* **restart** reloads the game from the installation tape on deck 1 (see below), so
  leave the tape there while you play: without it, restart waits for the tape.

### RESTART uses the tape

There is no spare copy of the game on the drums. When pages held four bytes a word,
Zork II's and III's drums had no room for one, and Zork I did the same, for
consistency; with five bytes a word a copy would now fit, but all three games still
reload from tape. So **restart** rewinds the
installation tape on deck 1, passes over the loader block, and reads the blocks that
hold dynamic memory (14 for Zork I and Zork II, 15 for Zork III), obeying each
block's drum order as the loader does. It takes about 10 to 11 seconds, most of it
rewinding.

Otherwise Zork II installs and plays exactly like Zork I: load `zork2-tape.MTF` on
deck 1 and boot with the **ZORK2BOOT** cards (or the same three console words). Its tape
has 174 blocks and loads in about 26 seconds. A Zork II save takes 47 blocks, and the
save header records the release, so a Zork I save tape won't restore into Zork II, or
the other way round (restore says "Failed.").

Zork III is the same again: `zork3-tape.MTF` and the **ZORK3BOOT** cards. Its tape has
167 blocks and loads in about 25 seconds; a save takes 51 blocks.

## What is on the tape

| Blocks | |
|---|---|
| 1 | The loader (24 words). It reads each further block into IAS 1600 and looks at its first word: `C00000 00aaaa` means copy the block into the IAS from `aaaa`; anything else is obeyed as it stands. |
| 2-151 | The drums: 150 blocks of 20 decades, each led by the `80 1601 20dddd` order that writes it to the drum. |
| 152-160 | The interpreter's IAS words (1,251 of them, 0010-1385), led by `C00000 00aaaa`. |
| 161 | `004010 000000`: a jump to 0010, which loads the abbreviations from the drum and starts Zork. |

The loader and its buffer sit in the IAS the game uses for page frames (1580-1879),
so nothing it loads lands on them. Between blocks it waits for both Read Unit Ready
and Deck Address Ready before it writes to the drum, since the manual says drum
transfers must not be obeyed while a tape is moving.

`npm run build` rebuilds the tape, the boot cards and the store files in `dist/`.
`node asm/test-cards.js --sim <simulator>` boots headless from the cards exactly as
above (Manual Indicator 29, Initial Orders, Start), and `node asm/test-tape.js` from the
console bootstrap; both play, save and restore on tape and check the output against
the reference Z-machine.
