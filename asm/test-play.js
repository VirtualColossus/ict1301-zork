#!/usr/bin/env node
/**
 * test-play - build the interpreter and play Zork on it, headless.
 *
 *   node test-play.js --sim /path/to/simulator [--zf ..] [--keys "open mailbox\n..."]
 *
 * Writes zork.txt (the program), zork-overlays.txt, zork-store.csv
 * (import and Start), then types the moves on the simulated Flexowriter and
 * compares every Z-instruction and all the output with the reference
 * Z-machine (zref.js) given the same moves.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { build } = require('./build');
const { ZRef } = require('./zref');
const G = require('./game');

const args = process.argv.slice(2);
const opt = { zf: path.join(__dirname, '..'), sim: process.env.FLOSSIE_SIM || null, nfr: undefined, maxSeconds: 3000, fast: true,
  keys: G.keys.play };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--zf') opt.zf = args[++i];
  else if (args[i] === '--sim') opt.sim = args[++i];
  else if (args[i] === '--nfr') opt.nfr = parseInt(args[++i], 10);
  else if (args[i] === '--keys') opt.keys = args[++i].replace(/\\n/g, '\n');
  else if (args[i] === '--max-seconds') opt.maxSeconds = parseFloat(args[++i]);
  else if (args[i] === '--real-speed') opt.fast = false;
  else if (args[i] === '--no-loopback') opt.noLoop = true;
}
const hex = (n, d) => n.toString(16).toUpperCase().padStart(d, '0');

const b = build({ zf: opt.zf, nfr: opt.nfr });
console.log(b.summary);
fs.writeFileSync(path.join(__dirname, G.file('.txt')), b.prog.text);
fs.writeFileSync(path.join(__dirname, G.file('-overlays.txt')), Object.entries(b.prog.segText).map(([k, t]) => `# ${k}: drum decade ${b.ovlDrum[k].decade}\n${t}`).join('\n'));
fs.writeFileSync(path.join(__dirname, G.file('-symbols.json')), JSON.stringify(b.prog.symbols));
fs.writeFileSync(path.join(__dirname, G.file('-store.csv')), b.csv);

const ref = new ZRef(opt.zf, { keys: opt.keys });
let r = true;
while (r === true && ref.count < 2e6) r = ref.step();
ref.flush();
const refTrace = ref.trace.map(p => hex(p, 5));
console.log(`reference: ${refTrace.length} instructions, stopped at ${r}`);

if (opt.sim) {
  const traceFile = path.join(__dirname, G.file('-trace.txt'));
  const t0 = Date.now();
  const out = execFileSync('node', [path.join(opt.zf, 'headless/flossie-headless.js'), '--sim', opt.sim, '--store', path.join(__dirname, G.file('-store.csv')),
    '--max-seconds', String(opt.maxSeconds), '--watch', `${b.prog.symbols.IPC}:${traceFile}`, '--keys', opt.keys.replace(/\n/g, '\\n'), '--mag', '2:blank', ...(opt.fast ? ['--fast-flexo'] : [])],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 26 });
  fs.writeFileSync(path.join(__dirname, G.file('-output.txt')), out);
  const trace = fs.readFileSync(traceFile, 'utf8').trim().split('\n').map(v => v.slice(-5));
  console.log(`1301: ${trace.length} Z-instructions, ${((Date.now() - t0) / 1000).toFixed(1)} s real`);
  let k = 0; while (k < trace.length && k < refTrace.length && trace[k] === refTrace[k]) k++;
  if (k < refTrace.length) {
    console.log(`FAIL: instruction ${k} differs: 1301 at ${trace[k]}, reference at ${refTrace[k]} (previous ${refTrace[k - 1]})`);
    process.exit(1);
  }
  if (out !== ref.output) {
    let j = 0; while (j < out.length && out[j] === ref.output[j]) j++;
    console.log(`FAIL: output differs at ${j}:\n  1301      ${JSON.stringify(out.slice(Math.max(0, j - 40), j + 30))}\n  reference ${JSON.stringify(ref.output.slice(Math.max(0, j - 40), j + 30))}`);
    process.exit(1);
  }
  console.log(`PASS: same ${trace.length} instructions as the reference, same output (${out.length} characters)`);
}
