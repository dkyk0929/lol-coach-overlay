# Rift SensAI

**Real-time AI coaching overlay for League of Legends.**
Live objective timers, jungler tracking, CS and gold deltas, AI-generated coaching, in a lightweight overlay that sits on top of your game.

**[Visit the site](https://dkhobby.com/lol-coach/)** · **[Download the latest release](https://github.com/dkyk0929/lol-coach-overlay/releases/latest)** · **[Release notes](release-notes.md)**

> Not affiliated with or endorsed by Riot Games. Rift SensAI reads data from Riot's official Live Client Data API and the League Client API. It does not modify game files, inject code into the game process, or automate any gameplay.

---

## See it in action

The screenshots below are the app's real windows, rendered with sample match data.

### Dashboard: everything in one resizable window
Jungler status with time since last seen, CS and gold deltas, objective countdowns, drake count, enemy AD/AP damage split, enemy Teleport count, and a scrolling alert feed that doesn't vanish like quick toasts do. Drag it anywhere, including a second monitor.

![Dashboard window showing jungler status, CS and gold, an objective countdown and the alert feed](docs/screenshots/dashboard.png)

### Champ Select: AI pick suggestions
Three AI champion recommendations based on your role, the enemy picks, your allies and the bans. Click a card to swap it for a different pick, and your rejected picks stay out for the rest of champ select.

![Champ Select window with bans, both teams and three AI pick recommendations](docs/screenshots/champ-select.png)

---

## Features

**Live in-game**
- **Objective timers**: Dragon, Baron, Void Grubs, Rift Herald and Scuttle Crab, plus the remaining time on Baron and Elder buffs.
- **Jungler tracking**: where the enemy jungler was last seen, how long ago, and their KDA.
- **CS, gold and wave trend**: lead or deficit against your lane opponent, with unspent-gold reminders before objectives.
- **Enemy item and power-spike alerts**: Zhonya's, Guardian Angel, QSS and other key purchases, plus any completed major item.
- **Fed-threat and shutdown tracking**: flags fed enemy carries and your own bounty streak.
- **Enemy damage split and Teleport count**: AD versus AP, and how many Teleports the enemy team has.
- **Fast updates**: the game is polled every 500 ms, and alerts and voice callouts appear straight away.

**Before and after the game**
- **Champ select picks & auto comfort pool**: AI recommendations account for bans, allies, enemies, and your auto-detected comfort champion pool (learned from your role history and League Client mastery, with 1-click dismiss or optional pin).
- **Matchup brief**: once per game, the AI researches your matchup and itemization with live web search, then uses that research in its in-game tips.
- **Post-game death recap & self-tagging**: breaks down every death (timestamp, killer, unspent gold, objective proximity) with 1-click tags (`Gank`, `Greedy`, `Bad Fight`, `Caught`, `Outplayed`).
- **Battle Log & cross-game Trends**: tracks recurring leaks across your last 20 matches (early `<4:00` deaths, unspent gold on death, `0–15m` vs. `15m+` CS/min drop-off, death cause bars, and champion pool win rates) and feeds your habit profile back into AI coaching.
- **Session & tilt guardrail**: tracks your active session record and 3-game ranked block between matches, with reset reminders on 2+ loss streaks.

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
