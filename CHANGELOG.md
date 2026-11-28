# Changelog

## 2.1.1

Clearer launch failures.

### Fixed
- **"never left the platform edge" when sneak was still held** (e.g. after placing the elytra shulker): sneaking stops
  you walking off an edge, so the bot stood on the rim until the launch timed out. Sneak is now released before the walk-off.

### Added
- **Launch check**: before walking off, the bot looks along its launch heading. A wall in the way logs
  `launch heading blocked by <block>`; a drop of under 30 blocks (too short to open the elytra before landing - it fell
  into trees and took fall damage instead) logs `launch drop too short: N blocks of air down to <block>`. Both end the
  attempt at once instead of walking into the wall for 12 s or falling. An area that is not loaded is not judged.
- `docs/guide.md`: what the launch platform needs (30+ blocks of open air below the edge, clear on the mapping side).

## 2.1.0

Easier to use for your own mapping project, and infinite elytra.

### Added
- **Infinite elytra** (`flight.infiniteElytra`, off by default): every 8 gliding ticks the bot toggles the glide off and
  on with its moves held in between, so the server's elytra wear count never reaches 20. One elytra lasts hours instead
  of minutes. Falls back to normal gliding by itself if a server stops answering. Also usable on any mineflayer bot:
  `attachInfiniteElytra(bot)` (entry point `mineflayer-elytra-mapper/infinite-elytra`). Shown in `status` and `--dry-run`.
- **`elytra-mapper init`**: a few questions (account, server, launch home, what to map, infinite elytra) write a small,
  validated `config.json`. Works with piped answers too.
- `docs/guide.md`: game setup, modes, output, running for days, troubleshooting and FAQ in one place.

### Changed
- Package renamed `mineflayer-elytra-mapper`, command `elytra-mapper` (`argus-mapper` still works).
- README cut to the essentials; `config.example.json` lists only the keys most people change (the rest keep their defaults).

## 2.0.0

The mapper now saves **Xaero World Map compatible region files locally**. It does not upload anything.

### Added
- **Xaero World Map region output.** The mapper records the chunks it sees as `<rx>_<rz>.zip` region files
  (`output/regions/<dimension>/`), through a bundled writer (`lib/xaero-writer`) that merges with files already on disk,
  writes atomically and evicts idle regions to keep memory bounded.
- **`boxes` mode** (a list of rectangles) and an optional **`needed` mode**: plan flights from a public list of areas an
  ARGUS community map still lacks (one read-only GET of `<mapping.neededUrl>/api/needed-regions`; no account, nothing
  sent; off unless selected).
- **Guards**: `mapping.skipSpawnRegions` (default on) keeps the lobby area out of planning and recording;
  `limits.maxAbsBlock` (default 150000) bounds both.
- **Library API**: `createMapper(config)` (EventEmitter with `start`, `stop`, `status`, events `region`, `chunk`, `state`,
  `kicked`, `log`), `createRegionWriter`, `planBox`, `neededRegions` and more. Entry points `argus-elytra-mapper`,
  `/writer`, `/planner`.
- **CLI**: `argus-mapper` with `--dry-run`, `--config`, `--mode`, and `status` and `needed` commands.
- **Config validation** with one readable message per problem; `config.example.json` updated; `.env` support kept.
- **Memory**: configurable `server.viewDistance`, chunk pruning behind the bot, bounded region cache.
- **Connection**: anti-bot / captcha kick detection (the mapper stops, tells you, and waits `connection.captchaCooldownMin`;
  it never tries to solve it), readable kick reasons, configurable reconnect backoff with jitter.
- **Graceful shutdown** (SIGINT/SIGTERM and uncaught errors flush regions), `status.json` snapshot, structured JSON logs
  (`log.format`), `log.level`, secret scrubbing.
- Documentation in `docs/` and tests (`npm test`, Node's built-in test runner, no network or Minecraft needed).

### Changed
- PNG tiles are now optional and off by default (`output.tiles`); region zips are the main output.
- The server-specific numbers `mapping.noHomeRadius` and `mapping.homeCooldownSec` are configurable.
- Restart resume uses `coverage.json`, so ground flown without PNG tiles is skipped as well.
- Package renamed `argus-elytra-mapper`; the binary is `argus-mapper`.

### Removed / breaking
- **Uploading is gone.** v1's `upload.js` posted PNG tiles to `/api/mod/upload-tile`; that endpoint no longer exists, and
  this version has no upload code and no `upload` config section. The mapper only writes files to your disk.
- `node index.js` moved to `bin/argus-mapper.js` (`npm start` still works).

## 1.0.0

First public release: standalone elytra mapper writing PNG tiles, box mode, lawnmower planner.
