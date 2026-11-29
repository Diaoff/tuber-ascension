# Repository Guidelines

Guidelines for AI assistants working in `tuber-ascension` — a browser-based, Xianxia-themed (灵薯问道) roguelike wave-survival game, a Brotato-style hybrid. TypeScript + Vite, zero bitmap assets (all art is drawn from string-mask sprites), headless simulation and Playwright-driven regression tooling.

## Project Overview

- **Genre/loop**: Vampire-Survivors × Brotato hybrid. A run spans up to **20 劫 (waves)** (`LAST_WAVE = 20`, `src/game/world.ts`). Weapons auto-fire at nearest enemies during a wave; between waves the player picks one of four **悟道 (insight)** stat upgrades, then shops in **坊市** with 灵石 (material) — buy / 换货 (reroll) / 压货 (lock) / 炼化 (sell) / 合璧 (merge) / 灵纹 (reforge). Boss waves add **劫主** with telegraphed attack patterns.
- **Meta layer**: cross-run **道行 (daohen)** currency, 4 转世天赋 (talents), 图鉴 (codex) — persisted in `localStorage`.
- **Source of truth**: all balance/content numbers live in `src/data/*.json`; code reads them exclusively through `src/config.ts`. Do not hardcode game numbers in TS.

## Brotato-Aligned Mechanics

Three systems are aligned to the Brotato reference (`docs/brotato/`), implemented per the "该抄的三条" verdict in `docs/brotato/11-与本项目对照.md`:

- **Weapon tier-up (合璧, T1+T1→T2)**: two same-`baseId` + same-tier weapons merge into one of the next tier (`mergeTwo`/`mergeAt`/`mergeAll`/`canMergeAt` in `src/game/world.ts`). Chain merge, cap `MERGE_MAX_TIER = 5`, auto-merge on buy. Damage ×2.2, cooldown ×0.92, range ×1.08 per tier. Preserves the stronger affix. Covered by `tools/test-merge.mjs`, `test-shop.mjs`, `test-sets.mjs`, `test-reforge.mjs`.
- **Elite controllable node (精英)**: every `BALANCE.elite.everyNWaves` waves from `startWave`, one forced elite spawns (consuming one spawn budget) as a "controllable high-risk/high-reward node" — a scaled-up normal enemy with a golden crown marker (`elite: true` on `EnemyEntity`, rendered in `drawEnemy`). Elites born before `earlyWave` get `earlyHpMul` (75% HP) to prevent early-game walls. Elite death always drops a **crate** loot (`kind: "crate"`): picking it up heals `crateHeal` and grants a random item at tier ≥ `crateItemTier` (`grantCrateReward`). Config lives in `src/data/balance.json` under `"elite"`. Covered by `tools/test-elite.mjs`.
- **Integer reroll price curve**: shop reroll and insight reroll share one wave-scaled integer curve (`rerollFirstForWave`/`rerollStepForWave` in `src/config.ts`), reproducing Brotato's `1→23` base / `1→8` increment across waves 1–20. Shop reroll resets to `rerollFirstForWave(wave)` on `enterShop` and increments by `rerollStepForWave(wave)` per reroll; insight reroll uses the same helpers. Covered by `tools/test-shop.mjs`, `test-rarity.mjs`.

## Architecture & Data Flow

**Single mutable state object.** `World` (`src/game/world.ts`, ~4300 lines) is the one state container and simulation engine — a plain mutable class instance created once in `src/main.ts`. No immutable stores, no DI. Persistent meta lives separately as `MetaState` (`world.meta`) in `src/game/meta.ts`.

**Tick flow:**

1. `createLoop` (`src/core/loop.ts`) runs a fixed-timestep accumulator: `FIXED_DT = 1/60`, max 5 steps/frame, delta capped at 0.25s.
2. `main.ts` step: `world.update(dt, input.dir())` — `Input` (`src/core/input.ts`) combines keyboard + touch joystick into one normalized `{x,y}` vector.
3. `World.update` drives: wave timer/boss gate, weighted enemy spawning, weapon auto-fire (and their data-driven specials), enemy behavior dispatch by `def.behavior`, boss AI, projectiles/hazards/minions/loot, FX timers. Hit-stop (`world.hitStop`) short-circuits update.
4. Phase machine (`Phase = "title" | "wave" | "insight" | "shop" | "dead" | "win"`, `src/types.ts`): `endWave → openInsight → chooseInsight → enterShop → continueFromShop → startWave(n+1)`; death/final boss → `dead`/`win` → `settleRun`.
5. `main.ts` render routes on `world.phase` to `src/render/*`; pointer hits call `World` methods (`buy`, `mergeAt`, `reforgeWeapon`, `chooseInsight`, `startRun`, …).

**Two-tier rendering** (`src/main.ts:206-260`): the world renders into a low-res offscreen art canvas (`ART_PX = 2`, 640×360 art px) and is blitted with nearest-neighbor upscale; HUD/UI screens render at full canvas resolution (vector text stays crisp for CJK). Full redraw every frame — no dirty flags; performance is handled by bake caches and a runtime `setLowFx(true)` quality switch.

**Event bus** (`src/game/events.ts`): `EventBus` is a tagged synchronous pub/sub (`waveStart/waveEnd/levelUp/kill/hit/takeDamage/pickup/shopRefresh/buy`) that keeps item/character specials out of `World.update`'s if-chains. Subscriptions are tagged (e.g. `item:<id>`) and bulk-removed via `offTag`/`clear()` on run reset.

**Two-tier logic execution**: the same `World` class is bundled by esbuild (`.sim/world.mjs`) and driven headlessly in Node by `tools/sim.mjs` / `probe-*.mjs` — no browser needed for logic simulation.

## Key Directories

| Directory | Purpose |
|---|---|
| `src/main.ts` | Entry: canvas setup, resize/DPR, adaptive quality, loop wiring, phase-routed rendering, input dispatch, `window.__*` debug hooks |
| `src/core/` | `util.ts` (math, `setRng`, `pickWeighted`), `input.ts` (keyboard + joystick), `loop.ts` (fixed-step loop) |
| `src/game/` | `world.ts` (entire run simulation), `meta.ts` (daohen/talents/localStorage), `shop.ts` (shop generation + black market), `codex.ts` (codex data model), `labels.ts` (Chinese display tables), `events.ts` (EventBus) |
| `src/render/` | `pixels.ts` (pixel-art engine + all art data), `draw.ts` (world scene), `hud.ts`, `title-ui.ts`, `shop-ui.ts`, `insight-ui.ts`, `codex-ui.ts` |
| `src/data/` | JSON content tables: `balance.json` (source of truth, includes `elite` node config), `weapons.json`, `items.json`, `enemies.json`, `waves.json`, `characters.json`, `insights.json`, `realms.json` |
| `tools/` | 25 `test-*.mjs` browser regression suites, `validate_data.py`, `sim.mjs` / `probe-*.mjs` (headless logic), ~30 `shot-*.mjs` screenshot scripts, `soak-*.mjs`, `gen-insights.mjs` |
| `docs/` | Chinese design docs (`01-游戏企划案.md` terms + rationale, `02-数值配置表.md` numbers + data dictionary) and screenshot artifacts |

## Development Commands

```bash
npm install              # npm is the package manager (package-lock.json)
npm run dev              # Vite dev server (README: port 5173; tooling expects 5174 — run a second instance for shots/tests)
npm run build            # vite build
npm run preview          # vite preview
npm run validate         # python3 tools/validate_data.py || python tools/validate_data.py — data integrity gate
npm run sim              # esbuild-bundle src/game/world.ts → .sim/world.mjs, then run headless sim
npm run sim -- kite qingshuang   # strategy [kite|engage|mixed|stand] + characterId
SIM_SEED=42 npm run sim         # deterministic LCG seed for reproducible balance comparisons
npm run probe           # bundle + run tools/probe-stand.mjs (stationary-pressure probe)
npm run shot            # node tools/shot.mjs (Playwright screenshot; default URL http://localhost:5174/)
```

**Typecheck**: `tsc --noEmit` (tsconfig is strict; Vite/esbuild do the transpiling, `noEmit: true`). No lint or formatter is configured.

**Tests**: no npm script wraps them — run directly, with the dev server up:

```bash
npm run dev &                              # on port 5174
node tools/test-balance.mjs                # any tools/test-*.mjs
node tools/test-shop.mjs http://localhost:5174/   # optional URL arg / process.env.URL
```

## Code Conventions & Common Patterns

- **Naming**: English identifiers with Chinese doc-comments; domain terms stay Chinese in strings/comments (劫, 悟道, 坊市, 灵纹, 业障, 道行). Types PascalCase, functions camelCase, module constants UPPER_SNAKE. Stat keys are English (`damagePct`, `maxHp`) mapped to Chinese labels via `src/game/labels.ts` (`STAT_NAME`, `fmtStat`).
- **Imports carry `.ts` extensions** (`import ... from "./types.ts"`) — required by `allowImportingTsExtensions: true`.
- **Data-driven gameplay**: weapon specials, enemy behaviors, boss moves, item effects are declared in JSON (`WeaponSpecial.type`, `def.behavior`, `BossMove.pattern`, `ItemSpecial`) and dispatched by `World` private methods. New content goes in `src/data/*.json`, not in code.
- **Error handling**: config lookups `weaponById`/`enemyById`/`waveByNum` **throw** `Error("未知法宝/敌人/波次: …")` on unknown ids. UI handlers are defensive — `hitTest` returns `null` → no-op. `localStorage` access and `setPointerCapture` are try/catch-wrapped; `meta.ts` falls back to in-memory state when storage is unavailable.
- **Determinism/seeding**: `util.ts` holds a module-level `RNG` swappable via **`setRng`** (re-exported by `world.ts`) — this is what makes `SIM_SEED` reproducible. Caveat: `pickWeighted` and shop `pickGood`/`pickAny` still call `Math.random()` directly, so seeding is not fully complete.
- **State management**: run state lives only in `World`; UI-local state lives in **module-level mutable variables** in render files (`title-ui.ts` `page`, `codex-ui.ts` `view: CodexView`, `hud.ts` `uiW/uiH`, `draw.ts` `lowFx` + caches). No stores/observers.
- **Hit-testing pattern**: each UI module owns **geometry rect functions + `hit*` predicates in the same file**, all in logical 1280×720 coordinates (`cardRect`/`sellRect`, `hitTest`, `hitInsight`, `hitCodex`, `hitTitle`, …). `main.ts` converts pointer events once (`toLogical(e)`) and dispatches per phase. Shop/codex hit results are discriminated unions (`ShopHit`, `CodexHit`).
- **Pixel-art convention**: sprites are string-row masks — `.` transparent, `o` outline, `b` main, `d` dark, `l` light, `e` eye, `a`/`c` accent. Outlines are auto-generated during `bakeArt()`. Baked canvases are cached in a `Map` keyed by `art.id|scale|outline|JSON(tint)`. Use `palOf(b,d,l)` for palettes, `drawArt()` for drawing.
- **Render layering**: draw order in the loop is fixed — world (art canvas) → pixel blit → `drawWorldText` (damage floaters at full res) → phase screen → HUD (own logical viewport via `setHudView`) → touch stick → codex modal (pauses world update while open).
- **Debug hooks**: `window.__world`, `__view`, `__input`, `__stick`, `__codex`, `__openCodex`, `__setQuality`, `__qualityState` are the test/tooling surface — keep them intact.

## Important Files

- `index.html` — Vite entry; `<canvas id="game">`, module script `/src/main.ts`, portrait rotate overlay
- `src/main.ts` — bootstrap, loop, resize/adaptive quality, phase-routed render, input dispatch
- `src/config.ts` — **sole bridge** from `src/data/*.json` to code; exports `BALANCE, WEAPONS, ENEMIES, WAVES, CHARACTERS, ITEMS, INSIGHTS, REALMS, DIFFICULTIES`, lookup functions, `realmIndexForWave`, and the shared reroll-curve helpers `rerollFirstForWave`/`rerollStepForWave`
- `src/types.ts` — `Phase`, `Player`, `EnemyEntity` (incl. `elite?: boolean`), `Loot` (incl. `kind: "crate"`), `BossCtrl`, `Projectile`, `WeaponInstance`, `ShopState`, `InsightDef`, …
- `src/game/world.ts` — the simulation; also exports `VIEW_W/H`, `WORLD_W/H = 2400×1350`, `LAST_WAVE`. Elite node logic: `eliteCfg()`, `isEliteWave()`, `spawnAt(..., elite)`, `killEnemy` crate drop, `grantCrateReward`
- `src/data/balance.json` — balance source of truth (base stats, formulas, caps, enemy growth, economy/shop tuning, `elite` node config)
- `tools/test-elite.mjs` — elite node regression (forced spawn, early-HP discount, guaranteed crate drop + reward)
- `tools/shot.mjs` — base Playwright screenshot driver (all `shot-*.mjs` build on it via env vars: `TITLE_CHAR`, `GIVE`, `WAVE`, `SHOP`, `BOSS`, `INSIGHT`, …)
- `tools/validate_data.py` — data integrity validator (exit 1 on errors)
- `README.md`, `docs/01-游戏企划案.md`, `docs/02-数值配置表.md` — canonical feature/milestone status, term glossary, numeric specs

## Runtime/Tooling Preferences

- **Node.js + npm** (ESM, `"type": "module"`; no `engines` field declared). No runtime dependencies; all four devDependencies are tooling: `vite`, `esbuild`, `typescript` (typecheck only), `playwright`.
- **Python 3** (zero third-party deps) for `tools/validate_data.py`.
- **esbuild-bundled Node sims**: `npm run sim`/`npm run probe` regenerate `.sim/world.mjs` (gitignored) before `sim.mjs`/`probe-*.mjs` run — the bundle must be rebuilt when `world.ts` changes.
- **Screenshot/soak tooling targets `http://localhost:5174/`** by default; run the Vite dev server there (or pass a URL arg / `URL` env).
- No lint, formatter, or coverage tooling is configured — verification is via the `tools/` scripts below.

## Testing & QA

**No test framework.** Tests are plain Node `.mjs` scripts driving the live game in headless Chromium via Playwright against a running Vite dev server. Assertions are hand-rolled; several styles coexist (collect-and-exit-code, throw-on-fail, results-array). Exit code 0 = pass.

**Browser-suite conventions** (follow them for new tests):

- `page.on("pageerror", …)` collected and printed as `PAGEERR …` or `NO_ERRORS` at the end.
- Gate on the game global: `await page.waitForFunction(() => !!window.__world, { timeout: 20000 })` (avoid `waitForTimeout` sleeps — Vite cold-compile flakiness).
- Freeze the loop for determinism: `w.update = () => {}` inside `page.evaluate`, then drive steps manually (`proto.update.call(w, 1/60, …)`, `w.updateCamera(10)`).
- Import game modules in-browser via Vite URLs: `await import("/src/game/world.ts")`, `/src/config.ts`, `/src/render/shop-ui.ts`; load data via `fetch(new URL("src/data/items.json", BASE))` or dynamic `import()`.
- Clicks need coordinate conversion: `toScreen = (x, y) => ({ x: x * view.scale + view.offX, y: y * view.scale + view.offY })` using `window.__view()`. Viewport fixed at 1440×900.

**Inventory** (25 suites in `tools/test-*.mjs`): balance regression, world/loot, items/event-bus, weapon merge, four bosses, shop interaction, character traits, codex, difficulty tiers, boss-gate, settlement records, viewport, touch joystick, melee weapons, enemy behaviors, artifact specials, sword mechanics, formation arrays, weapon-set bonuses, reforge, insight rarity, meta/rebirth, loot, realm stages, black market, elite nodes.

**Other QA gates**:

- `npm run validate` — `validate_data.py` checks JSON uniqueness, reference integrity (`startWeapon`, wave pools/bosses), boss-move whitelists/gates, and prints effective-DPS / per-wave pressure diagnostics; exits 1 on any error.
- `npm run sim` / `SIM_SEED` — balance simulation with strategy + character args; `sim-chart.mjs` plots HP%/DPS curves from two sim dumps.
- `npm run probe` — stationary-tank pressure probe (no free standing-invulnerability floor); `probe-insight.mjs` samples insight rolls.
- `soak-quality.mjs` / `soak-ground.mjs` — long-run soak checks (auto quality downgrade/recovery, "map turns black" detector).
- `shot-*.mjs` — ~30 targeted screenshots of game screens, saved to `docs/`.
