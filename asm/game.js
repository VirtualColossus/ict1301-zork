/**
 * game - which Infocom game is being built: set ZGAME (zork1, zork2, zork3)
 * in the environment or pass --game to the scripts. Defaults to zork1.
 * The story file is <game>.z3 at the top of the repository; the preprocessor
 * writes out/<game>-flossie-*; dist/ files start with the prefix below.
 */
'use strict';
const path = require('path');
const GAMES = {
  zork1: { title: 'Zork I', prefix: 'zork', card: 'ZORK1BOOT', keys: {
    play: 'open mailbox\ntake leaflet\nread leaflet\nnorth\neast\nopen window\nenter house\nwest\ntake lamp\n',
    tape: 'open mailbox\ntake leaflet\nsave\nnorth\ndrop leaflet\nrestore\nlook\ninventory\nrestart\ny\ninventory\n',
    cards: 'open mailbox\ntake leaflet\nsave\nnorth\nrestore\ninventory\n' } },
  zork2: { title: 'Zork II', prefix: 'zork2', card: 'ZORK2BOOT', keys: {
    play: 'take sword\ntake lamp\ninventory\nsouth\nsouth\nsouth\nsouthwest\nlook\n',
    tape: 'take sword\nsave\nsouth\ndrop sword\nrestore\ninventory\nrestart\ny\ninventory\n',
    cards: 'take sword\nsave\nsouth\nrestore\nrestart\ny\ninventory\n' } },
  zork3: { title: 'Zork III', prefix: 'zork3', card: 'ZORK3BOOT', keys: {
    play: 'take lamp\nturn on lamp\nsouth\nexamine sword\ntake sword\nsouth\neast\nwest\nsouthwest\nlook\ninventory\nscore\n',
    tape: 'take lamp\nturn on lamp\nsouth\nsave\nsouth\ndrop lamp\nrestore\nlook\ninventory\nrestart\ny\ninventory\n',
    cards: 'take lamp\nsave\nsouth\nrestore\nrestart\ny\ninventory\n' } },
};
const i = process.argv.indexOf('--game');
if (i > 0) { process.env.ZGAME = process.argv[i + 1]; process.argv.splice(i, 2); }
const name = process.env.ZGAME || 'zork1';
if (!GAMES[name]) throw new Error(`unknown game ${name}: one of ${Object.keys(GAMES).join(', ')}`);
const g = GAMES[name];
module.exports = {
  name, ...g,
  story: zf => path.join(zf, `${name}.z3`),
  layout: zf => path.join(zf, 'out', `${name}-flossie-layout.json`),
  store: zf => path.join(zf, 'out', `${name}-flossie-store.csv`),
  file: suffix => `${g.prefix}${suffix}`,       // e.g. file('-tape.MTF')
};
