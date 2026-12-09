# Rift SensAI

**Real-time AI coaching overlay for League of Legends.**
Live objective timers, jungler tracking, CS and gold deltas, AI-generated coaching, in a lightweight overlay that sits on top of your game.

**[Visit the site](https://dkhobby.com/lol-coach/)** · **[Download the latest release](https://github.com/dkyk0929/lol-coach-overlay/releases/latest)** · **[Release notes](release-notes.md)**

> Not affiliated with or endorsed by Riot Games. Rift SensAI reads data from Riot's official Live Client Data API and the League Client API. It does not modify game files, inject code into the game process, or automate any gameplay.

---

## See it in action

The screenshots below are the app's real windows, rendered with sample match data.

### New in v3.2: a click-through bar you can shape

The in-game bar no longer blocks your mouse: clicks pass through to the game, and only its buttons and the gold grip on the left are clickable. Drag the grip to move the bar, or click it to collapse the bar to a small tab.

![The in-game bar: jungler, CS and gold, dragon count, coaching text, and the gold grip on the left](docs/screenshots/bar-full.png)

Choose how much the bar shows with the **Minimal** and **Voice-only** presets (or toggle each part yourself) from the SETTINGS button. The voice, speed and volume are adjustable there too.

![Minimal bar preset: jungler and CS only](docs/screenshots/bar-minimal.png)
![Voice-only preset: just the buttons, the voice does the talking](docs/screenshots/bar-voice-only.png)
![Collapsed bar: a small gold tab, click to expand](docs/screenshots/bar-collapsed.png)

![Settings window with bar presets, bar part toggles, click-through toggle, voice picker and hotkeys](docs/screenshots/settings-window.png)

**Also in v3.2:** Swiftplay is supported (roles are filled in when the game does not report them), live text states facts instead of giving orders, and the bar is solid and readable at 100% opacity. Match Scout (F10) is paused until a Riot Production key is approved.

### Dashboard: everything in one resizable window
Jungler status with time since last seen, CS and gold deltas, objective countdowns, drake count, enemy AD/AP damage split, enemy Teleport count, and a scrolling alert feed that doesn't vanish like quick toasts do. Drag it anywhere, including a second monitor.

![Dashboard window showing jungler status, CS and gold, an objective countdown and the alert feed](docs/screenshots/dashboard.png)

### Champ Select: AI pick suggestions
Three AI champion recommendations based on your role, the enemy picks, your allies and the bans. Click a card to swap it for a different pick, and your rejected picks stay out for the rest of champ select.

![Champ Select window with bans, both teams and three AI pick recommendations](docs/screenshots/champ-select.png)

### Battle Log Trends: cross-game habit memory
Tracks your active 1-habit drill, top recurring leaks, early deaths, unspent gold on death, CS/min drop-off, session fatigue & time-of-day win rates, color-coded death causes, and champion pool performance across your last 20 matches.

![Battle Log Trends dashboard showing active drill, top recurring leaks, session fatigue, color-coded death causes, and champion pool stats](docs/screenshots/battle-log-trends.jpg)

### Habit-Aware Post-Game Analysis & Auto-Tagged Deaths
Every match saves an expanded breakdown with habit-aware AI coaching, early-to-late CS split, average unspent gold on death, and auto-tagged death chips (`Gank`, `Greedy`, `Bad Fight`, `Caught`, `Outplayed`).

![Expanded Battle Log match row showing habit-aware AI analysis, CS split, average gold on death, and auto-tagged death chips](docs/screenshots/battle-log-match.png)

---

## Features

**Live in-game**
- **Objective timers**: Dragon, Baron, Void Grubs, Rift Herald and Scuttle Crab, plus the remaining time on Baron and Elder buffs.
- **Jungler tracking**: where the enemy jungler was last seen, how long ago, and their KDA.
- **CS, gold and wave trend**: lead or deficit against your lane opponent, with unspent-gold reminders before objectives.
- **Enemy item and power-spike alerts**: Zhonya's, Guardian Angel, QSS and other key purchases, plus any completed major item.
- **Fed-threat and shutdown tracking**: flags fed enemy carries and your own bounty streak.
- **Enemy damage split and Teleport count**: AD versus AP, and how many Teleports the enemy team has.
- **Click-through bar with presets (v3.2)**: clicks pass through the bar to the game; drag or click the gold grip to move or collapse it. Pick Full, Minimal or Voice-only, choose what the bar shows, and set your voice, speed and volume from the SETTINGS button. Swiftplay is supported.
- **Fast updates**: the game is polled every 500 ms, and alerts and voice callouts appear straight away.

**Before and after the game**
- **Champ select picks, auto comfort pool & personal bans**: AI recommendations account for bans, allies, enemies, and your auto-detected comfort pool (learned from role history and League Client mastery), plus a personal **Ban Idea** pill based on your worst enemy matchups.
- **Matchup brief**: once per game, the AI researches your matchup and itemization with live web search, then uses that research in its in-game tips.
- **Auto-graded Habit Drill & Post-game death recap**: automatically picks your #1 recurring leak as your match drill, grades it **PASS / FAIL** post-game, and lists every death (timestamp, killer, unspent gold, objective proximity) with 1-click self-tags.
- **Battle Log & cross-game Trends**: tracks recurring leaks across your last 20 matches (early `<4:00` deaths, unspent gold on death, `0–15m` vs. `15m+` CS/min drop-off, session fatigue `Games 1–3 vs 4+`, daytime vs. late-night WR, death cause bars, and champion pool WR) and feeds your habit profile back into AI coaching.
- **Session & stat-based tilt guardrail**: tracks your active session and 3-game block between matches, warning on loss streaks or when your deaths/min spike or CS/min drops sharply vs. your personal baseline.
- **Opt-in Control Panel modes (`Ctrl+Shift+C`)**: toggle a subtle **Minimap-Glance Chime** (every 14s during laning) or **Quiet Climb Mode** (deterministic timers + habit drill only, silencing live AI chatter & blind missing guesses).

**Accurate by design**
- **Item recipes** come from Riot's official Data Dragon feed, so the AI isn't guessing builds.
- **Champion kits** come from Data Dragon, with the in-app patch notes taking priority when they disagree.
- **Patch aware**: the game rules (objective timers, removed items, champion reworks) are kept in sync with the current patch, currently **26.23**.
- **ARAM and League Classic**: ARAM gets its own coaching, and tracking pauses on League Classic, where the rules differ.

**Your AI, your choice**
- Works with **Claude** or **Gemini** using your own API key. Coaching text is informational, so it describes the situation and leaves the decision to you, in line with Riot's developer policy.

---

## Getting started

1. Download `Rift.SensAI.<version>.exe` from the [latest release](https://github.com/dkyk0929/lol-coach-overlay/releases/latest). It's a single portable file, so there's nothing to install.
2. Run it and open the **AI Coaching** panel (✦ button) to add your Claude or Gemini API key.
3. Start League of Legends. The overlay picks up your match automatically.

> League's anti-cheat blocks hotkeys while the game has focus, so alt-tab to the app window before pressing **Ctrl+Shift+C**.

---

## Run from source

```bash
npm install
npm start
```

Build the Windows executable with:

```bash
npm run dist
```

---

## Notes

Rift SensAI isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing League of Legends. League of Legends and Riot Games are trademarks or registered trademarks of Riot Games, Inc.
