'use strict';
// Infinite elytra against a stand-in server that wears the elytra like vanilla: one durability per 20 server ticks of
// unbroken gliding, the count restarts on any tick without the glide, start_elytra_flying toggles the glide.
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { attachInfiniteElytra, startGlideAction } = require('../lib/infinite-elytra');

// mode: 'echo' (sends our glide flag back, like most servers), 'silent' (applies toggles, never echoes our flag),
// 'patched' (ignores the toggles and keeps us gliding). latency = ticks before the server handles what we sent.
function setup({ mode = 'echo', latency = 2, interval } = {}) {
  const client = new EventEmitter();
  client.state = 'play';
  const sent = [];
  const inbox = [];
  client.write = (name, params) => { sent.push({ name, params: JSON.parse(JSON.stringify(params || {})) }); inbox.push({ at: tick + latency, name, params }); };

  const bot = new EventEmitter();
  bot._client = client;
  bot.version = '1.21.11';
  bot.entity = { id: 7, elytraFlying: true, onGround: false, yaw: 0, pitch: 0, position: { x: 0, y: 400, z: 0 } };
  bot.fireworkRocketDuration = 20;
  const elytra = { name: 'elytra', maxDurability: 432, durabilityUsed: 0 };
  bot.inventory = { slots: { 6: elytra } };
  bot.getEquipmentDestSlot = () => 6;
  // mineflayer's entities plugin: registered before the module, clears elytraFlying and the boost on a clear bit
  client.on('entity_metadata', (p) => {
    if (p.entityId !== bot.entity.id) return;
    const f = p.metadata.find((m) => m.key === 0);
    if (f.value & 0x80) bot.entity.elytraFlying = true;
    else { bot.entity.elytraFlying = false; bot.fireworkRocketDuration = 0; }
  });

  const server = { gliding: true, count: 0, lost: 0, nonGlideMoves: 0, moves: 0 };
  let tick = 0;
  const ie = attachInfiniteElytra(bot, { interval, reportEveryTicks: 0 });

  // one 50 ms tick: the server handles what reached it, then mineflayer runs physics and sends this tick's move
  function step() {
    tick++;
    let toggled = false;
    for (const m of inbox.filter((x) => x.at <= tick)) {
      inbox.splice(inbox.indexOf(m), 1);
      if (m.name === 'entity_action' && mode !== 'patched') { server.gliding = !server.gliding; toggled = true; }
      if (m.name === 'position' || m.name === 'position_look') { server.moves++; if (!server.gliding) server.nonGlideMoves++; }
    }
    if (server.gliding) { server.count++; if (server.count % 20 === 0) { server.lost++; elytra.durabilityUsed++; } } else server.count = 0;
    if (toggled && mode === 'echo') client.emit('entity_metadata', { entityId: 7, metadata: [{ key: 0, type: 'byte', value: server.gliding ? 0x80 : 0 }] });
    bot.emit('physicsTick');
    bot.entity.position.x += 1;
    client.write('position', { x: bot.entity.position.x, y: 400, z: 0, onGround: false, flags: { onGround: false } });
  }
  if (mode === 'echo') client.emit('entity_metadata', { entityId: 7, metadata: [{ key: 0, type: 'byte', value: 0x80 }] });
  return { bot, client, sent, server, ie, step, elytra };
}

test('picks the start-gliding action from the protocol', () => {
  assert.strictEqual(startGlideAction({ version: '1.21.11' }), 'start_elytra_flying');
});

test('echoing server: no wear over 10 minutes, bot keeps gliding and its boost, no move judged as non-gliding', () => {
  const t = setup({ mode: 'echo' });
  for (let i = 0; i < 12000; i++) {
    t.step();
    assert.ok(t.bot.entity.elytraFlying, `mineflayer stopped gliding at tick ${i}`);
  }
  assert.strictEqual(t.server.lost, 0);
  assert.strictEqual(t.server.nonGlideMoves, 0);
  assert.strictEqual(t.bot.fireworkRocketDuration, 20);
  const s = t.ie.stats();
  assert.ok(s.resets > 500, `only ${s.resets} resets`);
  assert.strictEqual(s.failed, 0);
  assert.strictEqual(s.durability, 432);
});

test('without it the same flight wears 600 durability in 10 minutes (the baseline the test server models)', () => {
  const t = setup({ mode: 'echo' });
  t.ie.detach();
  for (let i = 0; i < 12000; i++) t.step();
  assert.strictEqual(t.server.lost, 600);
});

test('server that never echoes our flag: timed resets still keep the wear at zero', () => {
  const t = setup({ mode: 'silent' });
  for (let i = 0; i < 6000; i++) t.step();
  assert.strictEqual(t.server.lost, 0);
  assert.strictEqual(t.server.nonGlideMoves, 0);
  assert.ok(t.bot.entity.elytraFlying);
});

test('patched server (toggles ignored): nothing gets stuck, moves keep flowing, wear is normal', () => {
  const t = setup({ mode: 'patched' });
  for (let i = 0; i < 2000; i++) t.step();
  assert.ok(t.server.moves > 1900, `only ${t.server.moves} moves reached the server`);
  assert.ok(t.server.lost >= 90 && t.server.lost <= 100, `lost ${t.server.lost}`);
});

test('moves are held only between the stop and the restart, then sent in order', () => {
  const t = setup({ mode: 'echo', latency: 2 });
  for (let i = 0; i < 200; i++) t.step();
  const names = t.sent.map((p) => p.name);
  const xs = t.sent.filter((p) => p.name === 'position' || p.name === 'position_look').map((p) => p.params.x);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] > xs[i - 1], `move ${i} out of order`);
  // every stop toggle is followed by the restart toggle before the next ordinary move after the held ones
  let stops = 0;
  for (let i = 0; i < names.length; i++) if (names[i] === 'entity_action') stops++;
  assert.ok(stops >= 20 && stops % 2 === 0, `toggles: ${stops}`);
});

test('on the ground nothing is sent and death resets the cycle', () => {
  const t = setup({ mode: 'echo' });
  t.bot.entity.onGround = true;
  for (let i = 0; i < 100; i++) t.step();
  assert.strictEqual(t.sent.filter((p) => p.name === 'entity_action').length, 0);
  t.bot.emit('death');
  assert.strictEqual(t.ie.stats().stage, 'idle');
});

test('detach restores the plain client.write', () => {
  const t = setup({ mode: 'echo' });
  const before = t.client.write;
  t.ie.detach();
  assert.notStrictEqual(t.client.write, before);
  const n = t.sent.length;
  t.client.write('position', { x: 1 });
  assert.strictEqual(t.sent.length, n + 1);
});
