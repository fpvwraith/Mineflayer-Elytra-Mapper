'use strict';
// Infinite elytra for any mineflayer bot (a port of the MH370 technique).
//
// A vanilla server takes one elytra durability per 20 ticks of UNBROKEN gliding and restarts that count whenever a
// server tick passes with the player not gliding. The start-gliding action (entity_action start_elytra_flying) is a
// toggle on the server. So every `interval` gliding ticks this:
//   1. sends the toggle             -> the server stops the glide (and its durability count),
//   2. holds the bot's move packets until the server echoes the stop (at most `maxHold` ticks),
//   3. sends the toggle again       -> the glide restarts,
//   4. sends the held moves         -> no move is ever judged as a non-gliding one.
// The elytra then barely wears (about 1 durability an hour instead of ~300).
//
// It works with mineflayer's own elytra physics (bot.elytraFly() + bot.fireworkRocketDuration): it wraps
// bot._client.write and listens to physicsTick / entity_metadata, nothing else. Our own stop echo is hidden from
// mineflayer, so the bot keeps gliding and keeps its firework boost through a cycle.
//
// Servers can patch this. If the server stops answering the toggles it is counted ('collapsed' / 'failed') and the
// bot falls back to normal gliding by itself; nothing gets stuck.
//
//   const { attachInfiniteElytra } = require('mineflayer-elytra-mapper')
//   const ie = attachInfiniteElytra(bot, { log: console.log })
//   ie.stats()      // { resets, collapsed, recovered, failed, durability, ... }
//   ie.detach()     // back to plain mineflayer
const MOVES = new Set(['position', 'position_look', 'look', 'flying']);

const DEFAULTS = {
  interval: 8,            // gliding ticks between resets, counted from the restart we send; the server damages at 20
  maxHold: 6,             // longest wait for the stop echo before restarting anyway
  maxHeld: 8,             // held moves; at this many the restart goes out at once
  ackTimeout: 10,         // ticks to wait for the restart echo
  retryDelay: 8,          // ticks between restart attempts while recovering
  recoverWindow: 40,      // ticks of recovery before giving the glide back to normal handling
  reportEveryTicks: 6000, // a summary line every 5 minutes (0 = never)
};

// The start-gliding action as the negotiated protocol names it (the numeric id moved from 8 to 6 in 1.21.6).
function startGlideAction(bot) {
  try {
    const md = bot.registry && bot.registry.protocol ? bot.registry : require('minecraft-data')(bot.version);
    const t = md.protocol.play.toServer.types.packet_entity_action;
    const s = JSON.stringify(t);
    const m = /"(start_fall_flying|start_elytra_flying)"/.exec(s);
    if (m) return m[1];
    if (s && !s.includes('"mappings"')) return 8; // pre-mapper protocol data: the classic numeric id
  } catch (e) { /* fall through */ }
  return 'start_elytra_flying';
}

function attachInfiniteElytra(bot, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const log = typeof o.log === 'function' ? o.log : () => {};
  const client = bot._client;
  const rawWrite = client.write.bind(client);
  const action = startGlideAction(bot);

  const ie = {
    stage: 'idle', glideTicks: 0, needSync: true, sawStop: false, sawStart: false, holdTicks: 0, held: [], stageTicks: 0,
    sinceToggle: 999, resets: 0, collapsed: 0, recovered: 0, failed: 0, echoesDown: 0, echoesUp: 0, ticks: 0, reportAt: 0, durAt: null,
  };
  let serverGlideFlag = false;   // the gliding bit of the last metadata the server sent for us
  let serverEchoesGlide = false; // some servers never echo our own glide flag; only trust a clear bit once we saw it set
  let postDue = false;           // this tick's after-move step has not run yet
  let boostBefore = 0;
  let detached = false;
  // What we last told the server, in Minecraft degrees (held moves are replayed as full position_look packets).
  const last = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  if (bot.entity) {
    last.yaw = 180 - (bot.entity.yaw || 0) * 180 / Math.PI;
    last.pitch = -(bot.entity.pitch || 0) * 180 / Math.PI;
    if (bot.entity.position) { last.x = bot.entity.position.x; last.y = bot.entity.position.y; last.z = bot.entity.position.z; }
  }

  const gliding = () => !!(bot.entity && bot.entity.elytraFlying && !bot.entity.onGround);
  const onGroundIn = (p) => !!(p && (p.onGround || (p.flags && p.flags.onGround)));
  const moveParams = (m) => ({ x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: m.pitch, onGround: false, flags: { onGround: false, hasHorizontalCollision: undefined } });
  function remember(name, p) {
    if (!p) return;
    if (name === 'position' || name === 'position_look') { last.x = p.x; last.y = p.y; last.z = p.z; }
    if (name === 'look' || name === 'position_look') { last.yaw = p.yaw; last.pitch = p.pitch; }
  }

  // Every packet still goes out through here; only airborne moves during a hold are kept back.
  const ownWrite = function (name, params) {
    if (!detached && MOVES.has(name)) {
      remember(name, params);
      if (ie.stage === 'hold' && !onGroundIn(params)) {
        if (name !== 'flying') ie.held.push({ ...last });
        return;
      }
      rawWrite(name, params);
      if (postDue) { postDue = false; post(); }
      return;
    }
    return rawWrite(name, params);
  };
  client.write = ownWrite;

  // The toggle. The look packet carries onGround=false (servers running AnarchyExploitFixes read a bare status packet
  // as a move to 0,0,0; a look packet they ignore) and the server sees no movement from it.
  function toggle() {
    rawWrite('look', { yaw: last.yaw, pitch: last.pitch, onGround: false, flags: { onGround: false, hasHorizontalCollision: undefined } });
    rawWrite('entity_action', { entityId: bot.entity.id, actionId: action, jumpBoost: 0 });
    ie.sinceToggle = 0;
  }
  function idle(fresh) {
    ie.stage = 'idle'; ie.glideTicks = 0; ie.holdTicks = 0; ie.stageTicks = 0; ie.held = [];
    if (fresh) ie.needSync = true; // the server's count could be anywhere: reset on the first gliding tick
  }

  // Head of the tick, before this tick's move: restart once the stop is echoed (or the hold runs out), then the held moves.
  function pre() {
    ie.sinceToggle++;
    if (ie.stage !== 'hold') return;
    ie.holdTicks++;
    if (!ie.sawStop && ie.holdTicks < o.maxHold && ie.held.length < o.maxHeld) return;
    ie.sawStart = false;
    toggle();
    for (const m of ie.held) rawWrite('position_look', moveParams(m));
    ie.held = [];
    ie.stage = 'await'; ie.stageTicks = 0;
    // Count from the restart we SEND, not from its echo: the server's glide starts when it handles this packet, so the
    // round trip spent waiting for the echo is gliding too (counting from the echo lost ~1 durability a minute).
    ie.glideTicks = 0;
  }

  // After this tick's move: count gliding ticks, send the stop, follow the restart.
  function post() {
    if (ie.stage === 'idle') {
      if (!gliding()) { ie.glideTicks = 0; ie.needSync = true; return; }
      if (serverEchoesGlide && !serverGlideFlag) return; // the server is not gliding us; normal handling owns that
      ie.glideTicks = ie.needSync ? o.interval : ie.glideTicks + 1;
      ie.needSync = false;
      if (ie.glideTicks < o.interval) return;
      ie.sawStop = false; ie.holdTicks = 0; ie.held = [];
      toggle();
      ie.stage = 'hold';
    } else if (ie.stage === 'await') {
      ie.stageTicks++; ie.glideTicks++;
      if (ie.sawStart || (!serverEchoesGlide && ie.stageTicks >= 1)) {
        if (ie.sawStop || !serverEchoesGlide) ie.resets++;
        else { ie.collapsed++; ie.needSync = true; } // stop and restart landed in one server tick: nothing was reset, go again
        const g = ie.glideTicks; idle(false); ie.glideTicks = g;
        if (ie.glideTicks >= o.interval) ie.needSync = true; // a slow echo: stop again on the next tick
      } else if (ie.stageTicks >= o.ackTimeout) {
        if (!ie.sawStop && serverGlideFlag) { ie.collapsed++; idle(true); } // no echo either way: the server never left the glide
        else { ie.stage = 'recover'; ie.stageTicks = 0; }
      }
    } else if (ie.stage === 'recover') {
      ie.stageTicks++;
      if (serverGlideFlag) { ie.recovered++; log(`infinite elytra: glide back after ${ie.stageTicks} recovery ticks`); idle(false); return; }
      if (ie.stageTicks > o.recoverWindow) {
        ie.failed++;
        log(`infinite elytra: the server did not restart the glide in ${o.recoverWindow} ticks - back to normal gliding`);
        idle(true);
        if (bot.entity) bot.entity.elytraFlying = false; // let the host's normal glide-loss handling redeploy
        return;
      }
      if (ie.sinceToggle >= o.retryDelay) toggle();
    }
  }

  function onPhysicsTick() {
    if (detached) return;
    if (postDue) { postDue = false; post(); } // the last tick sent no move
    ie.ticks++;
    pre();
    postDue = gliding() || ie.stage !== 'idle';
    if (o.reportEveryTicks > 0 && ie.ticks - ie.reportAt >= o.reportEveryTicks) report();
  }

  // mineflayer's own metadata handler runs between these two: it drops elytraFlying and the firework boost when the
  // gliding bit clears. A clear we caused is not a glide loss, so both are put back.
  function onMetadataPre(packet) {
    if (bot.entity && packet.entityId === bot.entity.id) boostBefore = bot.fireworkRocketDuration || 0;
  }
  function onMetadata(packet) {
    if (detached || !bot.entity || packet.entityId !== bot.entity.id || !Array.isArray(packet.metadata)) return;
    const f = packet.metadata.find((m) => m.key === 0);
    if (!f || typeof f.value !== 'number') return;
    serverGlideFlag = !!(f.value & 0x80);
    if (serverGlideFlag) {
      serverEchoesGlide = true; ie.echoesUp++;
      if (ie.stage === 'await' || ie.stage === 'recover') ie.sawStart = true;
      return;
    }
    ie.echoesDown++;
    if (ie.stage !== 'idle') ie.sawStop = true;
    if (ie.stage !== 'idle' || ie.sinceToggle < 40) {
      if (ie.stage === 'idle') { ie.stage = 'recover'; ie.stageTicks = 0; } // a late echo of our own stop
      bot.entity.elytraFlying = true;
      if (boostBefore) bot.fireworkRocketDuration = boostBefore;
    }
  }
  const onSetback = () => { ie.held = []; }; // moves held from before a server teleport would replay from the wrong place
  const onReset = () => { idle(true); serverGlideFlag = false; };

  function durability() {
    try {
      const it = bot.inventory.slots[bot.getEquipmentDestSlot('torso')];
      return it && it.name === 'elytra' && it.maxDurability ? it.maxDurability - (it.durabilityUsed || 0) : null;
    } catch (e) { return null; }
  }
  function report() {
    const d = durability();
    const delta = ie.durAt != null && d != null ? ` (${d - ie.durAt >= 0 ? '+' : ''}${d - ie.durAt} since the last report)` : '';
    log(`infinite elytra: ${ie.resets} resets, ${ie.collapsed} collapsed, ${ie.recovered} recovered, ${ie.failed} failed; elytra durability ${d == null ? '?' : d}${delta}`);
    ie.reportAt = ie.ticks; ie.durAt = d;
  }

  // The metadata listener must run AFTER mineflayer's own, which its plugins register when they load. Attached to a bot
  // that has not logged in yet (plugins maybe not loaded), wait for 'login'.
  let listening = false;
  const listen = () => {
    if (listening || detached) return;
    listening = true;
    client.prependListener('entity_metadata', onMetadataPre);
    client.on('entity_metadata', onMetadata);
  };
  if (bot.entity) listen(); else bot.once('login', listen);
  client.on('position', onSetback);
  bot.on('physicsTick', onPhysicsTick);
  bot.on('death', onReset);
  bot.on('respawn', onReset);
  bot.on('end', onReset);

  return {
    stats: () => ({ stage: ie.stage, resets: ie.resets, collapsed: ie.collapsed, recovered: ie.recovered, failed: ie.failed,
      echoesDown: ie.echoesDown, echoesUp: ie.echoesUp, durability: durability() }),
    detach() {
      if (detached) return;
      detached = true;
      if (client.write === ownWrite) client.write = rawWrite;
      for (const m of ie.held) rawWrite('position_look', moveParams(m));
      ie.held = [];
      bot.removeListener('login', listen);
      client.removeListener('entity_metadata', onMetadataPre);
      client.removeListener('entity_metadata', onMetadata);
      client.removeListener('position', onSetback);
      bot.removeListener('physicsTick', onPhysicsTick);
      bot.removeListener('death', onReset);
      bot.removeListener('respawn', onReset);
      bot.removeListener('end', onReset);
    },
  };
}

module.exports = { attachInfiniteElytra, startGlideAction, DEFAULTS };
