#!/usr/bin/env node
/**
 * mkcards - the Zork boot cards: a deck that Initial Orders reads in its
 * "input of programs to I.A.S. only" mode (Initial Orders Manual, section 12,
 * Manual Indicator 29). It puts the three tape bootstrap words in IAS 0000-0002
 * and enters at 0000, which reads the loader from the tape on deck 1.
 *
 *   node mkcards.js [--out zork-boot-cards.json]
 *
 * Three cards, each 80 columns:
 *   leader   cols 15-74: lowest address, entry order pair, decimal sum of the
 *            words, number of words, number of cards; cols 75-80: 420371
 *   program  cols 15-74: the five words for IAS 0000-0004; cols 75-80: 42 + 0004,
 *            the address of the fifth word
 *   trailer  cols 75-80: 004395, which makes Initial Orders check the count and
 *            the sum, then obey the entry order pair
 */
'use strict';
const G = require('./game');
const fs = require('fs');
const path = require('path');

function makeCards() {
  const words = ['390021001820',   // read the next block from deck 1 into IAS 1820
                 '724002004001',   // wait for Read Unit Ready, then on to 0002
                 '005820000000',   // jump to the loader at 1820
                 '000000000000', '000000000000'];
  const first = 0, entry = '004000000000';
  const sum = words.reduce((s, w) => (s + BigInt(w)) % 1000000000000n, 0n);
  const pad = (n, d) => String(n).padStart(d, '0');
  const leader = ' '.repeat(14) + pad(first, 12) + entry + pad(sum, 12) + pad(words.length, 12) + pad(3, 12) + '420371';
  const program = ' '.repeat(14) + words.join('') + '42' + pad(first + words.length - 1, 4);
  const trailer = ' '.repeat(74) + '004395';
  for (const c of [leader, program, trailer]) if (c.length !== 80) throw new Error('card is not 80 columns');
  return {
    progname: G.card,
    drawerid: 5,   // Virtual Flossie's Zork card drawer (the sixth in js/drawer.js, counting from 0)
    desc: `${G.title}: boot from magnetic tape (deck 1)`,
    instr: '<b>Before loading</b><br>Mill Switch to Hex.<br>Deck 1: ' + G.file('-tape.MTF') + ', no writing ring; leave it there while you play (RESTART reloads from it).<br>' +
      'Deck 2: a blank tape (for saved games).<br>Open the Flexowriter.<br><br>' +
      '<b>Loading</b><br>Set Manual Indicator 29 (only).<br>Press Initial Orders, then Start.<br>' +
      'The cards put the tape bootstrap in IAS 0000-0002 and start it; the tape runs for about 25 seconds, then ' + (G.name === 'zork1' ? 'Zork' : G.title) + ' types its opening.',
    cards: [leader, program, trailer],
  };
}

module.exports = { makeCards };

if (require.main === module) {
  const args = process.argv.slice(2);
  let out = path.join(__dirname, G.file('-boot-cards.json'));
  for (let i = 0; i < args.length; i++) if (args[i] === '--out') out = args[++i];
  const d = makeCards();
  fs.writeFileSync(out, JSON.stringify(d, null, '\t') + '\n');
  console.log(`${out}:\n` + d.cards.map(c => '  |' + c + '|').join('\n'));
}
