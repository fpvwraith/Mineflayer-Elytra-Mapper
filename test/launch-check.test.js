'use strict';
// checkLaunchPath: the look along the launch heading before the walk-off (2.1.1).
const test = require('node:test');
const assert = require('node:assert/strict');
const Vec3 = require('vec3');
const { checkLaunchPath } = require('../lib/launch-check');

// a tiny world: a map of "x,y,z" -> block name; anything not listed is air; listed 'null' = not loaded
function world(blocks, { unloadedBelow = -Infinity } = {}) {
  const solid = new Set(['obsidian', 'stone', 'jungle_leaves', 'grass_block', 'oak_planks']);
  return (p) => {
    const x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z);
    if (y < unloadedBelow) return null;
    const name = blocks[x + ',' + y + ',' + z] || 'air';
    return { name, boundingBox: solid.has(name) ? 'block' : name === 'water' ? 'empty' : 'empty' };
  };
}
// a 5-wide obsidian platform at y=107 from x=0..4 (bot stands on it at y=108), with something below at `groundY`
function platform(groundY, groundName, extra = {}) {
  const b = {};
  for (let x = 0; x <= 4; x++) for (let z = -2; z <= 2; z++) b[x + ',107,' + z] = 'obsidian';
  if (groundY !== null) for (let x = -10; x <= 20; x++) for (let z = -3; z <= 3; z++) b[x + ',' + groundY + ',' + z] = groundName;
  return Object.assign(b, extra);
}

test('Kenzie\'s base: about 20 blocks of air down to jungle leaves is too short', () => {
  const r = checkLaunchPath(world(platform(87, 'jungle_leaves')), new Vec3(3.5, 108, 0.5), 1, 0, { minDrop: 30 });
  assert.equal(r.ok, false); assert.equal(r.reason, 'short'); assert.equal(r.landing, 'jungle_leaves');
  assert.equal(r.drop, 107 - 87 - 1 + 1);   // air from y=106 down to y=88 counted from the floor level
});

test('a high platform over open ground passes', () => {
  const r = checkLaunchPath(world(platform(60, 'grass_block')), new Vec3(3.5, 108, 0.5), 1, 0, { minDrop: 30 });
  assert.equal(r.ok, true); assert.ok(r.drop >= 30); assert.equal(r.landing, 'grass_block');
});

test('a wall on the launch side is reported, not walked into for 12 s', () => {
  const r = checkLaunchPath(world(platform(60, 'grass_block', { '5,108,0': 'stone' })), new Vec3(3.5, 108, 0.5), 1, 0);
  assert.equal(r.ok, false); assert.equal(r.reason, 'blocked'); assert.equal(r.block, 'stone');
});

test('a block at head height also counts as a wall', () => {
  const r = checkLaunchPath(world(platform(60, 'grass_block', { '5,109,0': 'oak_planks' })), new Vec3(3.5, 108, 0.5), 1, 0);
  assert.equal(r.reason, 'blocked'); assert.equal(r.block, 'oak_planks');
});

test('heading the other way across the platform finds the far edge', () => {
  const r = checkLaunchPath(world(platform(60, 'grass_block')), new Vec3(3.5, 108, 0.5), -1, 0, { minDrop: 30 });
  assert.equal(r.ok, true); assert.ok(r.drop >= 30);
});

test('standing on the rim with air underfoot (overhang) still measures the drop ahead', () => {
  const r = checkLaunchPath(world(platform(87, 'jungle_leaves')), new Vec3(4.95, 108, 0.5), 1, 0, { minDrop: 30 });
  assert.equal(r.reason, 'short');
});

test('no edge within reach, or the area below not loaded: carry on as before (unknown)', () => {
  const wide = {}; for (let x = -20; x <= 20; x++) for (let z = -2; z <= 2; z++) wide[x + ',107,' + z] = 'obsidian';
  assert.equal(checkLaunchPath(world(wide), new Vec3(0.5, 108, 0.5), 1, 0).unknown, true);
  assert.equal(checkLaunchPath(world(platform(null), { unloadedBelow: 90 }), new Vec3(3.5, 108, 0.5), 1, 0).unknown, true);
});

test('a drop into the void / nothing within 64 blocks is fine', () => {
  const r = checkLaunchPath(world(platform(null)), new Vec3(3.5, 108, 0.5), 1, 0, { minDrop: 30 });
  assert.equal(r.ok, true);
});

test('diagonal headings and no heading', () => {
  assert.equal(checkLaunchPath(world(platform(87, 'jungle_leaves')), new Vec3(3.5, 108, 0.5), 1, 1, { minDrop: 30 }).reason, 'short');
  assert.equal(checkLaunchPath(world(platform(87, 'jungle_leaves')), new Vec3(3.5, 108, 0.5), 0, 0).unknown, true);
});
