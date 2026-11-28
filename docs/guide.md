# Guide

Everything the short README leaves out. Every config key: [config.md](config.md). Using it from code: [library.md](library.md).

## Setting up the account in the game (once)

The bot needs two places:

1. **Far base** (outside the server's no-`/home` radius, 5,000 blocks on 6b6t): a **bed** the bot has slept in, so it is
   the respawn point, and an **ender chest** within a few blocks.
2. Fill the ender chest with **elytras**, ideally shulker boxes full of them. The bot opens one when it needs an elytra.
   Ender chest contents are shared, so any ender chest works.
3. **Launch platform** near the area you want to map: a small platform with a clear edge and a home on it
   (`/sethome spawn`). Put that name in `mapping.homeName` (`elytra-mapper init` asks for it).
   The edge needs **at least 30 blocks of open air below it** (over flat ground or water, no trees or roofs), and nothing
   in the way on the side facing the area you map: the bot walks off toward it and can only open the elytra once it is
   falling. A shorter drop means it lands before it glides and takes fall damage; since 2.1.1 the bot checks this first
   and logs `launch drop too short` / `launch heading blocked` instead.

No fireworks are needed: the flight uses mineflayer's firework-boost physics without using up rockets. The bed and the
launch platform can be the same place.

The loop: respawn at the bed, take an elytra from the ender chest, `/home` to the launch platform, glide off the edge,
map in long back-and-forth sweeps, and when the elytra breaks, die, respawn and repeat. With infinite elytra on, one
elytra lasts hours instead of minutes.

## Infinite elytra

`flight.infiniteElytra: true` (or "y" in `elytra-mapper init`).

A vanilla server takes one elytra durability per 20 ticks of unbroken gliding (an elytra lasts about 7 minutes) and
restarts that count whenever a tick passes with the player not gliding. The "start gliding" action is a toggle on the
server. So every 8 gliding ticks the bot sends the toggle (the glide stops on the server), holds its movement packets
until the server confirms, sends the toggle again (the glide restarts) and then sends the held moves. No move is ever
judged as a non-gliding one, and the wear count never reaches 20. In testing on 6b6t an elytra lost about 1 durability
an hour instead of about 300.

- It is the technique of the MH370 Meteor module, rewritten for mineflayer. It works on its own for any mineflayer bot:
  `attachInfiniteElytra(bot)`, see [library.md](library.md#attachinfiniteelytrabot-options).
- Servers can patch it, and 6b6t appeared to in late October 2026 (bots were sent to the backup server while it was
  on). If the server stops answering the toggles, the bot counts it (`failed` in `elytra-mapper status`) and goes back
  to normal gliding by itself. The normal elytra restock still runs either way.
- Every 5 minutes the log has a line like `infinite elytra: 412 resets, 0 failed; elytra durability 431 (+0 since the
  last report)`. If the durability keeps dropping, turn it off.

## Modes

Set `mapping.mode` in the config, or override it with `--mode`.

| Mode | What it maps |
|---|---|
| `box` | A rectangle (`mapping.box`), filled from the centre outward. |
| `boxes` | A list of rectangles (`mapping.boxes`). |
| `ring`, `ring-nw/ne/se/sw` | The +-10,000 box around spawn without the middle circle; the quadrants map one corner. |
| `spawn` | The +-5,000 box around spawn. |
| `north` ... `nw` | One compass highway out toward the world border. |
| `rotate` | All eight highways in turn. |
| `needed` | Optional, off by default: plan flights from the public list of areas an ARGUS community map still lacks. Read-only (one GET of `mapping.neededUrl` + `/api/needed-regions`), no account, nothing is sent. `elytra-mapper needed` prints the list. |

Every mode skips the lobby area (`mapping.skipSpawnRegions`) and anything beyond `limits.maxAbsBlock` (150,000 by default).

## Output

```
output/
  regions/<dimension>/<rx>_<rz>.zip   Xaero World Map region files (512 x 512 blocks each)
  tiles/tile_<cellX>_<cellZ>.png      only with output.tiles = true
  manifest.json                       index of the PNG tiles
  coverage.json                       where the bot already flew (a restart skips it)
  mapper-state.json                   on/off and mode, so a restart resumes
  status.json                         live snapshot for `elytra-mapper status`
```

- **Region zips** are the main output: one `region.xaero` entry per zip, Xaero World Map format 7.8. `rx = floor(blockX / 512)`.
  Format notes: [xaero-format.md](xaero-format.md).
- **PNG tiles** are optional (`output.tiles`, off by default): top-down block-texture renders, about 1.5 s of CPU each.

What you can do with the region files:

- **Open them in Xaero's World Map.** Copy the zips into the map folder of the world and dimension in your Xaero World
  Map data (back that folder up first) and the explored area shows up in the game.
- **Convert them.** The format is documented and the bundled codec (`decodeRegion`) reads it: turn them into images,
  heightmaps or anything else.
- **Build your own map site.** Render the regions to tiles and serve them with any web map library.
- **Merge runs.** Running again into the same folder merges new chunks into the existing files; the newest data wins.

## Running it for days

- Keep it alive with a process manager (pm2, systemd). Ctrl+C or SIGTERM writes every region still in memory first.
- `elytra-mapper status` (from another terminal) shows the connection, mapping progress, region files and memory.
- It reconnects with backoff, walks through the 6b6t proxy lobby and restarts the elytra cycle after every death.
- Memory stays flat: far chunks are dropped (`memory.pruneChunks`), regions are written when they go quiet.
- Optional Discord control: `discord.enabled` with a bot token and channel gives `!map on [mode]`, `!map off`, `!map status`.

## Rules of the road

- 6b6t allows **3 accounts per IPv4 address**. Do not go past what your server allows.
- **Follow the server's rules.** The mapper only reads the chunks the server sends; it does not grief, raid or attack,
  but the account is your responsibility.
- **Use an account you can afford to lose.** Flying bots get kicked, and without infinite elytra every run ends in a death.
- **Do not map places you must not.** The lobby area is skipped by default.
- Anti-bot / captcha kicks are never solved by the mapper. It stops and tells you ([6b6t-notes.md](6b6t-notes.md)).

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `Invalid config:` and a list | Fix each line; `elytra-mapper --dry-run` re-checks without connecting. |
| Stuck in the lobby | The proxy lobby differs from 6b6t's: set `server.lobbyBox`, or `server.directConnect: true` for a server without one. |
| Kicked with an anti-bot message | Log in to the account with a normal client and complete it. The mapper waits `connection.captchaCooldownMin` minutes. |
| "Out of elytras" | Restock the ender chest, then restart. |
| Auto-stopped after recovery `/kill`s | The bed was lost. Sleep in the far-base bed again. |
| Infinite elytra shows `failed` going up, or kicks while it is on | The server has patched it. Set `flight.infiniteElytra` to `false`. |
| "skipped an unparseable packet" | A corrupt chunk; harmless, the bot stays connected. |
| No region files appear | Regions are written about a minute after the last chunk in them (`output.flushIdleSec`) and on shutdown. Chunks in the lobby area or beyond `limits.maxAbsBlock` are skipped on purpose. |
| High memory | Lower `server.viewDistance`, keep `memory.pruneChunks` on, keep `output.tiles` off. |

## FAQ

**Does it upload anything?** No. It saves files to your disk and, only in the optional `needed` mode, reads one public list.

**Does it work on other servers?** The flight and proxy-lobby logic is tuned for 6b6t. A server with an elytra-friendly
spawn and `server.directConnect: true` can work (`elytra-mapper init` asks); expect to adjust `mapping.*`.

**Nether or End?** The writer can tag them, but the flight loop is built for the overworld; nether/end output is untested.

**Why "argus-mapper"?** It is the old name of the command. It still works.
