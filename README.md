# Elytra Mapper

A [mineflayer](https://github.com/PrismarineJS/mineflayer) bot that flies an elytra over a Minecraft server and saves
what it sees as **Xaero World Map region files** on your disk. Point it at an area, leave it running, and use the files
for your own map: open them in Xaero's World Map, render them to images, or build a map site. Tuned for 6b6t-style
anarchy servers. It uploads nothing.

- **Infinite elytra** (optional): one elytra lasts hours instead of minutes.
- Runs for days: reconnects by itself, gets through the 6b6t lobby, restarts after every death, keeps memory flat.
- Maps a rectangle, a list of rectangles, the area around spawn or a highway, and never maps the spawn lobby.
- Also a Node library: the mapper, the Xaero region writer and infinite elytra each work on their own.

## Quick start

You need Node.js 18+, a Minecraft account for the bot, and in the game a bed + an ender chest of elytras and a launch
platform with a `/home` ([what exactly](docs/guide.md#setting-up-the-account-in-the-game-once)).

```bash
git clone https://github.com/fpvwraith/Mineflayer-Elytra-Mapper.git
cd Mineflayer-Elytra-Mapper
npm install
npm link                  # adds the elytra-mapper command (or use: node bin/elytra-mapper.js)
elytra-mapper init        # a few questions -> config.json
elytra-mapper --dry-run   # checks the config and shows the plan, connects to nothing
elytra-mapper             # start mapping
```

Region files appear in `output/regions/overworld/`. Ctrl+C saves everything still in memory before it exits.
`elytra-mapper status` shows how it is doing from another terminal.

## Use it in your own project

```js
const { createMapper, attachInfiniteElytra } = require('mineflayer-elytra-mapper');

const mapper = createMapper({
  account: { username: 'MyBot' },
  mapping: { mode: 'box', box: { x1: 20000, z1: 20000, x2: 24000, z2: 24000 } },
  flight: { infiniteElytra: true },
});
mapper.on('region', (r) => console.log('wrote', r.file));
await mapper.start();

// or only infinite elytra, on a mineflayer bot of your own:
attachInfiniteElytra(bot);
```

## More

- [docs/guide.md](docs/guide.md): game setup, infinite elytra, modes, output, running for days, troubleshooting, FAQ
- [docs/config.md](docs/config.md): every config key
- [docs/library.md](docs/library.md): the Node API
- [docs/xaero-format.md](docs/xaero-format.md), [docs/6b6t-notes.md](docs/6b6t-notes.md)

Use an account you can afford to lose and follow your server's rules. `npm test` runs the tests (no server needed).
MIT licensed, see [LICENSE](LICENSE). Changes: [CHANGELOG.md](CHANGELOG.md).
