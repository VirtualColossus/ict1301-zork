#!/usr/bin/env node
/**
 * test-tape - make the Zork installation tape and load it the way an operator
 * would: Zork's tape on deck 1, a blank tape on deck 2, the three bootstrap
 * words at IAS 0000-0002, CR1 = 004000, Start. Then play, save and restore on
 * the simulated machine, and compare every Z-instruction and all the output
 * with the reference Z-machine.
 *
 *   node test-tape.js --sim /path/to/simulator [--zf ..] [--keys "..."]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { makeTape } = require('./mktape');
const { ZRef } = require('./zref');

const args = process.argv.slice(2);
const opt = { zf: path.join(__dirname, '..'), sim: null,
  keys: 'open mailbox\ntake leaflet\nsave\nnorth\ndrop leaflet\nrestore\nlook\ninventory\n' };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--zf') opt.zf = args[++i];
  else if (args[i] === '--sim') opt.sim = args[++i];
  else if (args[i] === '--keys') opt.keys = args[++i].replace(/\\n/g, '\n');
}
const t = makeTape({ zf: opt.zf });
const tapeFile = path.join(__dirname, 'zork-tape.MTF');
fs.writeFileSync(tapeFile, t.text);
console.log(t.summary);

const ref = new ZRef(opt.zf, { keys: opt.keys });
let r = true;
while (r === true && ref.count < 2e6) r = ref.step();
ref.flush();
const hex = (n, d) => n.toString(16).toUpperCase().padStart(d, '0');
const refTrace = ref.trace.map(p => hex(p, 5));

if (opt.sim) {
  const traceFile = path.join(__dirname, 'zork-trace.txt');
  const out = execFileSync('node', [path.join(opt.zf, 'headless/flossie-headless.js'), '--sim', opt.sim,
    '--mag', `1:${tapeFile}`, '--mag', '2:blank', '--ias', '0=390021001820,1=724002004001,2=005820000000', '--start', '0',
    '--keys', opt.keys.replace(/\n/g, '\\n'), '--watch', `${t.build.prog.symbols.IPC}:${traceFile}`, '--fast-flexo', '--max-seconds', '3000'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 26 });
  fs.writeFileSync(path.join(__dirname, 'zork-tape-output.txt'), out);
  let trace = fs.readFileSync(traceFile, 'utf8').trim().split('\n').map(v => v.slice(-5));
  trace = trace.slice(trace.indexOf(refTrace[0]));   // (the loader's copy of IPC's first value comes first)
  fs.unlinkSync(traceFile);
  let k = 0; while (k < trace.length && k < refTrace.length && trace[k] === refTrace[k]) k++;
  if (k < refTrace.length) { console.log(`FAIL: instruction ${k} differs: 1301 ${trace[k]}, reference ${refTrace[k]}`); process.exit(1); }
  if (out !== ref.output) {
    let j = 0; while (j < out.length && out[j] === ref.output[j]) j++;
    console.log(`FAIL: output differs at ${j}:\n  1301      ${JSON.stringify(out.slice(Math.max(0, j - 40), j + 30))}\n  reference ${JSON.stringify(ref.output.slice(Math.max(0, j - 40), j + 30))}`);
    process.exit(1);
  }
  console.log(`PASS: loaded from tape, then the same ${trace.length} instructions as the reference, same output (${out.length} characters)`);
}
