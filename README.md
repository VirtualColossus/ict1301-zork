# ICT 1301 Zork

Infocom's **Zork I, II and III** running on the **ICT 1301**, a British computer announced in 1960
and first delivered in 1962. It runs on [Virtual Flossie](https://ict1301.virtualcolossus.co.uk/),
the simulation of the first 1301 delivered to a customer, through a Z-machine
interpreter written in 1301 machine code. You play on Flossie's Flexowriter typewriter,
the game loads from magnetic tape, and saved games go to magnetic tape. The instructions
below are for Zork I; [Zork II and Zork III](#zork-ii-and-zork-iii) are played the same way.

As far as we can find, the 1301 is the earliest computer design known to run any
version of Zork. More about the project: <https://ict1301.virtualcolossus.co.uk/zork>

```
West of House
You are standing in an open field west of a white house, with a boarded
front door.
There is a small mailbox here.

*open mailbox
Opening the small mailbox reveals a leaflet.
```

## Playing it

The ready-made files are in [`dist/`](dist). In Virtual Flossie:

1. Set the **Mill Switch** to **Hex**.
2. Load `zork-tape.MTF` on **tape drive 1**, without a writing ring, and a **blank tape**
   on drive 2 for saved games.
3. Open the **Flexowriter** window.
4. Put the **ZORK1BOOT** cards (`zork-boot-cards.json`, in the **Zork** card drawer) in the card reader, set
   **Manual Indicator 29** only, press **Initial Orders**, then **Start**.

About 25 seconds later Zork types its opening. Type commands at the `*` prompt
(Zork's `>`). Full operator instructions, including starting from the console
without cards: [docs/INSTALL-TAPE.md](docs/INSTALL-TAPE.md).

### Zork II and Zork III

Zork II and III run on the same interpreter. Use `zork2-tape.MTF` and the **ZORK2BOOT**
cards (`zork2-boot-cards.json`), or `zork3-tape.MTF` and **ZORK3BOOT**, in the same way.

## What's here

| Path | What it is |
|---|---|
| [`zork1.z3`](zork1.z3) | Zork I release 119, serial 880429, from Microsoft's [historicalsource/zork1](https://github.com/historicalsource/zork1) |
| [`zork2.z3`](zork2.z3) | Zork II release 63, serial 860811, from Microsoft's [historicalsource/zork2](https://github.com/historicalsource/zork2) |
| [`zork3.z3`](zork3.z3) | Zork III release 25, serial 860811, from Microsoft's [historicalsource/zork3](https://github.com/historicalsource/zork3) |
| [`zork2flossie.js`](zork2flossie.js) | The preprocessor: turns the story file into the contents of Flossie's drums |
| [`zmachine.js`](zmachine.js), [`flexo.js`](flexo.js) | Its story-file reader, and the Flexowriter character set, punctuation rules and text compression |
| [`verify.js`](verify.js) | Checks the drum image against the story file, doing every lookup the interpreter will do |
| [`asm/`](asm) | The interpreter in 1301 assembly (`*.asm`), the assembler (`asm1301.js`), the build (`build.js`, `mktape.js`, `mkcards.js`, `dist.js`) and the tests |
| [`asm/generated/`](asm/generated) | Copies of the two files the build writes for each game, `memtables.asm` (lookup tables such as `HEX32`, `T0X`, `FRADR`) and `zconst.asm` (the IAS map and game constants), so they can be read without building |
| [`asm/zref.js`](asm/zref.js) | A reference Z-machine in JavaScript, running on the same drum image, that the 1301 is checked against |
| [`headless/`](headless) | Runs Virtual Flossie's own code in Node, without a browser, for the tests |
| [`dist/`](dist) | The installation tape, boot cards, store files and assembled listings |
| [`docs/`](docs) | How it works (see below) |

## Documentation

- [Z-machine coverage](docs/Z-MACHINE.md): which parts of the Z-machine the interpreter
  implements, what it leaves out, and its limits.
- [The preprocessor](docs/PREPROCESSOR.md): the drum layout, how text is converted and
  compressed, and the punctuation the Flexowriter can't type.
- [Building the interpreter](docs/INTERPRETER-STAGES.md): the interpreter stage by stage,
  from printing to saving games, with the IAS map and the tricks that make it fit in
  2,000 words.
- [Installing from tape](docs/INSTALL-TAPE.md): the tape, the loader, the boot cards and
  the save tape.

## Building

Needs Node.js 18 or later; there are no other dependencies.

```
npm run build
```

This converts `zork1.z3`, `zork2.z3` and `zork3.z3` into drum images (`out/`), verifies
them, assembles the interpreter for each and writes everything in `dist/`
(`npm run build:zork1`, `build:zork2` or `build:zork3` for one game). The scripts in
`asm/` build and test Zork I unless `ZGAME=zork2` or `zork3` is set in the environment
(or `--game zork2` given).
The build is repeatable: the same story
file gives byte-for-byte the same tape.

The build writes two of the assembly files itself, from the game's drum layout:
`asm/memtables.asm` (made by `gen-memtables.js`) and `asm/zconst.asm` (made by
`build.js`). They are rewritten on every build, so they aren't committed; copies for
each game are kept in [`asm/generated/`](asm/generated) for reading, and
`npm run build` refreshes them (`node asm/save-generated.js --game zork2` for one game).
Editing the copies changes nothing.

## Testing

The tests run Virtual Flossie's own JavaScript headless, so they need a copy of the
simulator's files (`computer.js`, `magtape.js`, `ias.js` and the rest) with magnetic
tape writing:

```
FLOSSIE_SIM=/path/to/simulator npm test
FLOSSIE_SIM=/path/to/simulator npm run test:zork2
FLOSSIE_SIM=/path/to/simulator npm run test:zork3
```

In Windows PowerShell, set the variable first:

```
$env:FLOSSIE_SIM = 'C:\path\to\simulator'
npm test
```

Each test also takes `--sim /path/to/simulator` instead of the variable.

| Test | Checks |
|---|---|
| `asm/test-play.js` | Plays moves on the simulated Flexowriter, and compares every Z-instruction the 1301 obeys, and every character it types, with the reference Z-machine |
| `asm/test-tape.js` | Loads the game from the tape with the console bootstrap, then plays, saves, restores and restarts on tape |
| `asm/test-cards.js` | Boots from the game's boot cards, as an operator would, then plays, saves and restores |
| `asm/test-stage1.js`, `asm/test-stage2.js` | The print routine and the memory routines on their own |

`asm/test-play.js --keys "open mailbox\ntake leaflet\n"` plays any moves you like.

## Licence

The interpreter, preprocessor, tools and documentation are released under the
[MIT licence](LICENSE), copyright VirtualColossus.

Zork I, II and III (`zork1.z3`, `zork2.z3`, `zork3.z3`, and the game text and data built from them
in `dist/` and `out/`) are copyright Microsoft, released under the MIT licence: see
[LICENSE-ZORK](LICENSE-ZORK).
Zork is a registered trademark of Infocom, Inc.

## Thanks

Infocom, for Zork and the Z-machine; Microsoft, for releasing Zork I, II and III under
the MIT licence. Roger Holmes, for checking the 1301 hardware behaviour. Galdor Computing, for the
Flexowriter interface and its tapes. The National Museum of Computing and the
[ICT 1301 Resurrection Project](http://www.ict1301.co.uk/). The interpreter, preprocessor
and tests were written with Claude (Anthropic).
