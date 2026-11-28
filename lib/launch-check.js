'use strict';
// Looks along the launch heading before the bot walks off its platform (2.1.1).
// The mapper can only open the elytra once it is really falling, so the walk-off needs a clear path and a long enough drop.
// A short drop (onto trees, a roof, the ground) means the bot lands before the glide starts, takes fall damage and fails
// the run three times; a wall in the way means it never falls at all. Both are reported up front instead.
//
// checkLaunchPath(blockAt, pos, dirX, dirZ, opts) -> one of
//   { ok: true, drop, landing }            edge found, drop is long enough
//   { ok: false, reason: 'blocked', block, at }   something solid at feet or head height on the way to the edge
//   { ok: false, reason: 'short', drop, landing } edge found, but only `drop` blocks of air below it
//   { ok: true, unknown: true }            no edge within reach, or the area is not loaded: carry on as before
// blockAt(vec) is bot.blockAt; pos is the bot's position (a Vec3); dirX/dirZ is the heading (any length).
const AIRY = new Set(['air', 'cave_air', 'void_air']);
const isAir = (b) => !!b && AIRY.has(b.name);
const isSolid = (b) => !!b && b.boundingBox === 'block';

function checkLaunchPath(blockAt, pos, dirX, dirZ, opts = {}) {
    const reach = opts.reach || 6, minDrop = opts.minDrop || 30, maxDepth = opts.maxDepth || 64;
    const l = Math.hypot(dirX, dirZ); if (!l || !pos) return { ok: true, unknown: true };
    const ux = dirX / l, uz = dirZ / l;
    let lastKey = Math.floor(pos.x) + ',' + Math.floor(pos.z);
    for (let d = 0.6; d <= reach; d += 0.5) {
        const x = Math.floor(pos.x + ux * d), z = Math.floor(pos.z + uz * d), key = x + ',' + z;
        if (key === lastKey) continue; lastKey = key;
        const at = (dy) => blockAt(pos.offset(x - pos.x, dy, z - pos.z));
        const feet = at(0), head = at(1), floor = at(-1);
        if (feet === null || head === null || floor === null) return { ok: true, unknown: true };   // not loaded
        if (isSolid(feet) || isSolid(head)) return { ok: false, reason: 'blocked', block: (isSolid(feet) ? feet : head).name, at: Math.round(d) };
        if (!isAir(floor)) continue;   // still on the platform
        // the edge: count the air below
        let drop = 1;
        for (; drop < maxDepth; drop++) {
            const b = at(-1 - drop);
            if (b === null) return { ok: true, unknown: true };
            if (!isAir(b)) return drop >= minDrop ? { ok: true, drop, landing: b.name } : { ok: false, reason: 'short', drop, landing: b.name };
        }
        return { ok: true, drop, landing: 'nothing within ' + maxDepth };
    }
    return { ok: true, unknown: true };
}

module.exports = { checkLaunchPath };
