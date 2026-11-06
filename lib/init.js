'use strict';
// `elytra-mapper init`: a handful of questions -> a small, valid config.json. Everything not asked keeps its default
// (docs/config.md lists them all). Works with piped answers too, one per line, so it can be scripted.
const fs = require('fs');
const readline = require('readline');
const { resolveConfig, FIXED_MODES } = require('./config');

const MODES_HELP = 'box (a rectangle you choose), ring (+-10k around spawn without the centre), spawn (+-5k), ' +
  'north/south/east/west/ne/nw/se/sw (one highway), rotate (all eight highways)';
const ASKABLE_MODES = FIXED_MODES.filter((m) => m !== 'boxes' && m !== 'needed');

// One answer per line; lines that arrive before they are asked for (piped input) wait in a queue.
function lineReader(input) {
  const rl = readline.createInterface({ input, terminal: false });
  const queue = [], waiters = [];
  let closed = false;
  rl.on('line', (l) => { if (waiters.length) waiters.shift()(l); else queue.push(l); });
  rl.on('close', () => { closed = true; while (waiters.length) waiters.shift()(null); });
  const next = () => (queue.length ? Promise.resolve(queue.shift()) : closed ? Promise.resolve(null) : new Promise((r) => waiters.push(r)));
  return { next, close: () => rl.close() };
}

class InputEnded extends Error {}
const yes = (a) => /^y(es)?$/i.test(a);

async function runInit({ file, force = false, input = process.stdin, out = process.stdout } = {}) {
  if (fs.existsSync(file) && !force) {
    console.error(`${file} already exists. Edit it, or run "elytra-mapper init --force" to start over.`);
    return 2;
  }
  const lines = lineReader(input);
  const echo = !input.isTTY; // piped answers are not shown by a terminal, so print them
  const question = async (text, def) => {
    out.write(def !== undefined ? `${text} [${def}]: ` : `${text}: `);
    const line = await lines.next();
    if (line === null) throw new InputEnded();
    const a = line.trim();
    if (echo) out.write(a + '\n');
    return a === '' && def !== undefined ? String(def) : a;
  };

  let config;
  try {
    out.write('Elytra Mapper setup. Press Enter to keep the value in [brackets].\n\n');
    let username = '';
    while (!username) username = await question('Bot account name (the Minecraft name it logs in as)');
    const premium = yes(await question('Is it a premium (Microsoft) account? y/n', 'n'));
    const host = await question('Server address', 'mc.6b6t.org');
    const version = await question('Minecraft version', '1.21.11');
    const directConnect = /(^|\.)6b6t\.org$/i.test(host)
      ? false
      : !yes(await question('Does the server put you in a lobby first and then transfer you, like 6b6t? y/n', 'n'));
    const homeName = await question('Name of the /home on your launch platform', 'spawn');
    let mode = '';
    while (!ASKABLE_MODES.includes(mode)) {
      if (mode) out.write(`  "${mode}" is not one of those.\n`);
      mode = (await question(`What to map? ${MODES_HELP}`, 'box')).toLowerCase();
    }
    let box = null;
    while (mode === 'box' && !box) {
      const n = (await question('Corners as x1 z1 x2 z2 (blocks)', '20000 20000 24000 24000')).split(/[\s,]+/).map(Number);
      if (n.length === 4 && n.every(Number.isFinite)) box = { x1: n[0], z1: n[1], x2: n[2], z2: n[3] };
      else out.write('  Four numbers, for example: 20000 20000 24000 24000\n');
    }
    const infiniteElytra = yes(await question('Use infinite elytra (the elytra barely wears; a server may have patched it)? y/n', 'n'));
    config = {
      account: { username, auth: premium ? 'microsoft' : 'offline' },
      server: { host, version, directConnect },
      mapping: box ? { mode, box, homeName } : { mode, homeName },
      flight: { infiniteElytra },
      output: { dir: './output' },
    };
  } catch (e) {
    if (!(e instanceof InputEnded)) throw e;
    console.error('\nInput ended before every question was answered. Nothing was written.');
    return 2;
  } finally { lines.close(); }

  try { resolveConfig(config, { env: {} }); }
  catch (e) { console.error(`\n${e.message}\nNothing was written.`); return 2; }
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
  out.write(`\nWrote ${file}.\n`);
  if (config.account.auth === 'offline') out.write('If the server needs /login, put the password in a .env file next to it: MAPPER_LOGIN_PASSWORD=...\n');
  out.write('Next: "elytra-mapper --dry-run" to check it, then "elytra-mapper" to start.\n');
  return 0;
}

module.exports = { runInit };
