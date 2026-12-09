# Pitch Black Run

Pitch Black Run is a daily horror maze for Reddit (plus a standalone offline Chinese demo in `pitch-black-run.html`). Every UTC day, everyone gets the same layout, entrance route signs, and four safe moves before the hunt begins. Choose between **Knight** (Shield Bash / 盾击) and **Delver** (Drill Wall / 钻墙). A wolf, lion, or tiger searches by sight and sound, telegraphs attacks with diagonal-hatched danger zones, and can take a shortcut to a junction ahead.

## How to play

1. Open the interactive post and select **Enter the Dark**, pick **Knight** or **Delver** (both move at `135ms` base step cooldown), and move using WASD or the arrow keys on desktop (or the `44x44` direction pad, neighboring tile taps, and swipes on touch screens).
2. Read the entrance lantern and mud signs (`signs`) and start with 4 safe moves before the hunter spawns. Collect **2 chests** to unlock the green Exit gate, or grab more chests plus skillful plays for higher scores and fewer steps.
3. Press **Space** for your hero skill (**1 charge per run**, no auto-recharge — charges are preserved if prerequisites aren't met): **Knight** executes **Shield Bash** against any hunter within 3 walk steps (knocks back 2 tiles, stuns for `1200ms`, and raises a `1200ms` guard); **Delver** executes **Drill Wall** straight through an adjacent cracked wall (`crackedWalls`) onto a monster-free landing tile.
4. Press **Q** for a **Flare** (`4.5s`, radius 6 + burns the first visible mud tile within 2 steps ahead) and **E** for a **Flash / Shock Bomb** (`1s` stun on a visible hunter within 4 walk steps; never refunds skill charges). Floor pickups remain unconsumed if their slot is full so you can return for them later. Mud slows players (`450ms`) or stuns hunters for `1200ms` if they step into it. The first hunter attack covering your tile holds an `800ms` reaction window.
5. Press **P** or **Esc** at any time to pause and view the **Field Guide** (plus toggle **Motion: Low Flash**). On the results screen, inspect same-relic personal best steps (`bestByRelics`) and event debriefing, select **Play Again** or press **R** to retry, and use **Copy Result** to share an emoji score card.

## First runs and replays

Your first finished run each day counts toward the community escape rate. Escaping on consecutive first runs builds a streak. Every escape can improve your position on the daily leaderboard. Replays use the same maze, you can swap between Knight and Delver between attempts, and the day's hunter stays fixed.

Use the sound button to mute the score and effects. The red edge flashes when the hunt begins and pulses when the hunter gets close, even with sound muted.

## Playtest & links

The game server is open to signed-in Reddit players (official runs, leaderboards, and streaks) as well as guests (local Practice mode) in any subreddit where the app is installed.

- [Devvit app listing](https://developers.reddit.com/apps/pitch-black-run)
- [Test community](https://www.reddit.com/r/pitch_black_run_dev/)
- [Interactive test post](https://www.reddit.com/r/pitch_black_run_dev/comments/1y6hvyw/pitchblackrun/)
- [Developer playtest](https://www.reddit.com/r/pitch_black_run_dev/?playtest=pitch-black-run)

The game uses Devvit Web and stores community data per subreddit installation.

## Development

Use Node.js 24.18.0, as pinned in `.nvmrc`.

```sh
npm ci
npm run test:types
npm test
npm run lint
npm run build
npm run build:standalone
```

Use `npm run login` to authenticate the Devvit CLI and `npm run deploy` to upload a private build. Install it in `r/pitch_black_run_dev`. The install trigger creates an interactive post. Moderators can also use **Create a new post** from the subreddit menu.

The [gameplay manual](./docs/gameplay-manual.md), [developer manual](./docs/developer-manual.md), [tactical redesign docs](./docs/redesign/README.md), [game specification](./SPEC.md), and [third-party credits](./docs/credits.md) are included in the repository.

## Third-party credits

- **DawnLike v1.81** ([OpenGameArt](https://opengameart.org/content/dawnlike-16x16-universal-rogue-like-tileset-v181)) by **DragonDePlatino**, using the **DawnBringer** 16-color palette — Licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (see [DawnLike-CC-BY-4.0.txt](./docs/licenses/DawnLike-CC-BY-4.0.txt)). Modified and adapted for the wolf, lion, and tiger sprites in `src/client/assets/actors.png` (rows 4–6) and props/Platino in `src/client/assets/gatehouse.png`. Provided as-is without warranty.
- **Gatehouse Pixel / Press Start 2P** — Modified printable-ASCII subset in `src/client/assets/gatehouse-pixel.woff2`, renamed `Gatehouse Pixel` (excluding Reserved Font Name `"Press Start 2P"`), by the Press Start 2P Project Authors under [SIL OFL 1.1](./docs/licenses/Press-Start-2P-OFL.txt).
- **MIT-licensed excerpts** — [NES.css v2.3.0](./docs/licenses/NES.css.txt) (B.C.Rikko), [Animate.css 3.7.2](./docs/licenses/Animate.css.txt) (Daniel Eden), and [Pixelarticons v1.8.1](./docs/licenses/Pixelarticons.txt) (Gerrit Halfmann).
- **BSD-3-Clause excerpt** — [Jfxr Blip/select](./docs/licenses/Jfxr.txt) (Thomas ten Cate).
- **CC0 / Public Domain assets** — [DungeonTileset II v1.7](https://0x72.itch.io/dungeontileset-ii) by 0x72 (GrafxKid palette), [RPG Audio](https://kenney.nl/assets/rpg-audio) by Kenney, [Creepy Ambient Loop](https://opengameart.org/content/creepy-ambient-loop) by epb9000, and [Growing Tree in csMazes](https://github.com/jamis/csmazes/blob/master/src/algorithms/growing_tree.coffee) by Jamis Buck.

See [docs/credits.md](./docs/credits.md) and [docs/licenses/](./docs/licenses/) for complete file mappings, algorithm inspirations, and license texts.
