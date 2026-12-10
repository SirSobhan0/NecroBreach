# NECROBREACH

A dark-gothic, turn-based isometric tactical necromancy roguelike built with TypeScript, HTML5 2D Canvas, and procedural Web Audio.

Command a **Necromancer Aspect** and an evolving retinue of undead vessels across three crimson basilicas of the Dawn Crusade. Exploit **telegraphed enemy intents**, **multi-elevation 9×9 battlegrounds**, **Air vs. Ground combat**, and **persistent Corpse Nodes** to redirect crusade wrath into friendly fire, chain-detonate the fallen, and defend your **Soul Anchors**.

---

## Core Features

### Tactical Combat & Dual-Domain Warfare
- **9×9 Multi-Elevation Isometric Arena**: Fight across three height tiers (`0 / 1 / 2`) featuring sunken chasms, blighted mires, crumbling masonry, burning braziers, obsidian pillars, Ancient Graves, and Soul Anchors. High Ground grants **+1 damage**; collisions inflict **+1 Bump damage**; shoving non-flying units into chasms kills them instantly.
- **Telegraphed Intents & Exact Hover Previews**: Enemies telegraph their attacks with numbered execution order (`1 → N`) and target vectors. Shoving, pulling, swapping, or grounding foes redirects their live intents—turning enemy strikes onto other crusaders. Hovering any target renders exact `PreviewDiff` outcomes (`LETHAL`, `FLANK`, `HIGH GROUND`, `BUMP`, `GROUNDED`, `CHASM PLUMMET`, chain blasts).
- **AoW4 3-AP Minion & Movement System**:
  - Every allied unit starts each turn with **3 AP** (`● ● ●`). Moving burns `1 / 2 / 3 AP` by distance (color-coded Green / Amber / Rust with dashed step-path previews and exact AP refund on `Undo [Z]`).
  - Minion abilities cost `1 / 2 / 3 AP`, allowing multi-action turns, **Flanking** (`+1` / `+2` dmg), and **Defense Mode (`[D]`)** (`+2 Armor`, Push/Pull Immunity, Flank Immunity).
  - **0-AP Necromancer Grimoire Spells**: All **14 Grimoire Spells** cost **Souls** only (`0 AP`), leaving the Necromancer's `3 AP` purely for positioning and Defense Mode.
  - **Live Ability Range Preview**: Hovering any spell, minion ability, consumable, or Sovereign spell highlights its full reach envelope beneath valid target tiles.
- **Air vs. Ground Tactics**: Airborne units hover above tiles with ground shadows, ignore ground hazards (`chasm`, `blight`, `brazier`), and evade pure ground melee. **Ground-to-Air** abilities inflict `Grounded` (2 turns), slamming flyers down for **+1 Crash damage** (or an instant **Chasm Plummet** over pits).
- **Persistent Battlefield Gore**: Hits, kills, and Corpse Detonations permanently stain tiles with blood splatters, pools, bone splinters, and scorch craters during combat.

### Necromancy, Minions & Sovereign Casting
- **3 Playable Necromancer Aspects**:
  - **Bone Sovereign** (*Ossuary Bastion* — raised minions gain +1 Shield)
  - **Corpse Alchemist** (*Volatile Reagents* — +1 Detonation damage & diagonal corpse chains)
  - **Soul Weaver** (*Turned Blade* — enemy friendly fire grants +1 Soul)
- **7 Upgradeable Minion Blueprints (2 Abilities Each, Available Floor 1)**:
  - **Bone Vanguard** *(Ground)*: *Shield Bash*, *Phalanx Vault* (Leap + Shield)
  - **Ghoul Reaver** *(Ground)*: *Rending Leap*, *Sky-Snap* (Ground-to-Air Leap + Grounded)
  - **Plague Wraith** *(Air)*: *Soul Tether* (Swap), *Blight Dive* (Air-to-Ground Swoop)
  - **Ossuary Colossus** *(Ground)*: *Seismic Slam* (AoE Push), *Bone Hurl* (Ground-to-Air + Grounded)
  - **Bone Harpy** *(Air)*: *Talon Dive* (Air-to-Ground Swoop + Push), *Gale Screech* (AoE Push)
  - **Chain Revenant** *(Ground)*: *Grave Harpoon* (Ground-to-Air Pull 2 + Grounded), *Cursed Tether* (Root + Weaken)
  - **Shade Stalker** *(Ground)*: *Blink Strike* (Teleport Backstab), *Phase Step* (Teleport + Shield)
- **Persistent Run Mana & 6 Sovereign Spells (`[Q]`)**: Run-wide **Mana Pool** (`60 / 60`, regenerating across battles & shrines) fuels `0 AP`, once-per-turn mega-rituals: *Mass Resurrection*, *Eclipse of the Ossuary*, *Cataclysm of Marrow*, *Awaken Bone Behemoth*, *Soul Tempest*, and *Phylactery Aegis*.

### Roguelike Progression & Variety
- **3 Acts × 11 Floors (33 Floors)**: Branching 6-lane parchment maps across **The Ash Crypts**, **The Sunken Reliquary**, and **The Radiant Cathedral**, culminating in **Reliquary Warden**, **Abbot of the Censer**, and **Grand Inquisitor Aurelius**.
- **Encounter Nodes**: Skirmishes, Elite Bastions, **18 Random Events (`Curio & Omen`)**, **4 Shrine Types** (*Bleeding Shrine*, *Ossuary Forge*, *Arcane Font*, *Penitent Reliquary*), Bone Broker Shops, Reliquary Chests, Penitent Altars, and Sanctum Bosses.
- **Shared & Per-Class Skill Trees + Customizable Starting Retinue**: Spend Skill Points earned from battles, shrines, and Meta milestones across the 9-node **Shared Tree (*Path of the Ossuary*)** and 6-node **Aspect Class Trees** to unlock extra Starting Retinue Slots (`1 → 3`), Tier-2 starting deployments, +HP, +Max Mana/Souls, extra Sovereign Spells, and custom Turn-1 squads from any of the 7 Minion Blueprints.
- **14 Cursed Relics & 8 Temporary-Use Consumables**: Manage consumables via the **Action Bar Belt** as free tactical actions, restored cleanly by **Temporal Unbind (`[R]`)**.
- **Procedural Audio & Persistence**: Zero-asset Web Audio SFX + toggleable **D Phrygian / Harmonic Minor** background music (`ambient` and `battle` modes) and `localStorage` auto-save + Codex/Meta profile tracking.

---

## Controls & Hotkeys

| Input | Action |
|---|---|
| `Left-Click` | Select unit / Move / Confirm target |
| `Right-Click` | Cancel targeting or deselect unit |
| `1–9` | Select spell, minion ability, Vessel blueprint, or Sovereign spell |
| `Q` | Toggle **Sovereign Tome** (Mana mega-spells) |
| `D` | Enter **Defense Mode** (`+2 Armor`, Push/Flank Immune) |
| `Shift + D` | **Brace All & End Turn** (Defense Mode for all ready units) |
| `Tab` | Cycle through allied units with remaining AP |
| `Z` | **Undo Move** (refunds move AP before acting) |
| `R` | **Temporal Unbind** (reset current turn) |
| `E` / `Space` | **End Turn** (with Unspent-AP Guard prompt) |
| `Esc` | Cancel targeting / Close Tome / Deselect |
| `?` | Open **Grimoire Compendium (Codex)** |

---

## Getting Started

**Prerequisites:** Node.js 20+ and npm.

```bash
# Install dependencies
npm install

# Start development server (http://localhost:5173)
npm run dev

# Run TypeScript typecheck
npm run typecheck

# Run Vitest unit/simulation suite
npm test

# Build production bundle
npm run build
```

---

## Architecture

```text
necrobreach/
├── public/assets/
│   ├── portraits/        # Blasphemous-style Aspect portraits
│   └── scenes/           # Title, Map parchment, Shrine, Shop & Treasure scenes
├── src/
│   ├── audio/synth.ts    # Procedural Web Audio SFX + D Phrygian BGM sequencer
│   ├── data/             # Aspects, Biomes, Minions, Spells, Sovereign Spells,
│   │                     # Relics, Consumables, Enemies, Events, Shrines, Skill Trees
│   ├── engine/           # Pure deterministic simulation (types, rng, board, intent,
│   │                     # combat, preview, mapGen, run, storage)
│   ├── render/           # Isometric 2.5D projection, pixel-art baker, sprites, VFX
│   ├── styles/           # Grimdark theme, HUD, and Spire screen stylesheets
│   ├── ui/               # Title, Aspect Select, Top Bar, Map, Battle HUD, Modals
│   └── main.ts           # Application bootstrap & screen router
└── tests/
    ├── combat.test.ts    # 9x9 combat, Air/Ground, 3-AP, Sovereign & physics tests
    └── run.test.ts       # 11-floor DAG map, Skill Trees, Consumables & storage tests
```

---

## Contributors

- **Sobhan** — Game Design, Direction & Playtesting
- **Antigravity** (Google DeepMind) — AI Development Partner

