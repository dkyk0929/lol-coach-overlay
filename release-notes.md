## Rift SensAI v3.5 - Box Score Redesign, Champion Playbooks & AI Pool Coach

A major overhaul of every window, a redesigned Trends board with AI-recommended champion picks, and patch-aware champion playbooks that teach you the champion you're playing.

- **Box Score restyle across every window**: Shared `theme.css` brings one consistent look to the top bar, Battle Log, Post-Game, Dashboard, Champ Select, Recent Games, AI Coaching, Control Panel, and Settings — flat warm graphite, Archivo typography, and a strict color code (**amber** = happened again / missed, **teal** = done right / clean).
- **Redesigned Trends board (fit-to-page)**:
  - Top 5 recurring leaks shown as at-a-glance status cards with a `20 / 50 / 100 / All` match range switcher.
  - Numbers strip for metrics not already shown as a card, plus a `When` death-timing split (`0–10m`, `10–20m`, `20m+`) inside **How you die**.
  - **Tough matchups (ban radar)** directly under **How you die** showing the top 3 enemies you lose and die to most, balanced side-by-side with **Champion pool**.
  - Window automatically sizes its height to fit the rendered Trends board without scrolling on 1080p+ displays (still scrolls cleanly on smaller screens).
- **AI Recommended picks on Trends**:
  - Studies your roles, champion pool win rates, K/D/A, CS/min split, death causes, and recurring leaks to produce a **Good at** / **Watch out** read and 3 fresh champion picks outside your main rotation.
  - Cached on disk per match range so reopening Trends doesn't spend extra API calls; **Refresh** highlights in amber once new games arrive.
  - Click any recommended champion card to skip it for the current session and swap in another pick in place (resets automatically next session, or anytime via **Reset skipped**).
- **Champion Playbooks & Scouting Cards**:
  - The first time Rift SensAI sees a champion on the current patch, it learns a playbook for your champion/role (identity, power spikes, combo, laning, roaming, teamfights, common mistakes, and one measurable game goal) and scouting cards for the other 9 champions, saved locally until the next patch.
  - **Learning mode** (`Auto` / `On` / `Off`) in Settings adjusts in-game coaching to explain *why* a tip matters while you're still learning a champion (under 3 games in `Auto`), and Post-Game grades whether you hit your playbook goal.
- **Find Your Main**: Added a link card in Info & Settings to the 24-question champion fit quiz.
- **Match merge fix**: Fixed a bug where merging `session-history.json` and `battle-log.json` could match a nearby timestamp to a different `matchId` or champion; merging now pairs exact `matchId`s first before falling back to timestamps.

## Rift SensAI v3.3.1 - Mute Fix, Code Review Fixes & Gemini by Default

Started from a YouTube comment saying the app couldn't be muted, then a full code review.

- **Mute silences everything**: Mute (button, `Ctrl+M`, control panel or tray) now silences the voice, alert beeps and minimap chime, and is remembered after a restart. The Settings chime preview still plays while muted.
- **Wave and support hints every game**: They used to show only in the first game after opening the app.
- **Mid ganks detected**: The "JG ganked mid" alert and the jungler's last-seen side now work for mid lane.
- **Swiftplay roles**: Role guesses use only the current champ select, and only for your own team.
- **Crash fix**: Fixed a JavaScript error when a game ended while the previous post-game window was still open.
- **Death tags kept**: Tag changes made while the AI analysis was loading are no longer undone.
- **F12 removed**: A leftover developer shortcut no longer takes over F12 in other apps.
- **Tray mute fixed**: Muting from the tray no longer errors with the control panel open, and every window stays in sync. Labels now say Sound instead of Voice.
- **Gemini by default**: New users start on Gemini. Existing Claude users are not switched.
- **Claude Haiku 5.5**: Claude coaching moves to the current Haiku model, which costs less per game.
- **Smaller fixes**: The dashboard saves its size once per resize, and the Riot key check no longer reports success when Riot couldn't be reached.

## Rift SensAI v3.3 - New Menu, Swiftplay Timers & Security Hardening

This update came from three things: a security review from a developer who looked at the repo, playtesting feedback (Swiftplay timers, the menu not coming back after a game, buttons that didn't respond while League had focus), and Battle Log Trends becoming the most used part of the app. The README explains each change and the reason for it, with screenshots.

- **Swiftplay objective timers**: Swiftplay now uses its own rules: Baron at 12:00 instead of 20:00, no Void Grubs or Rift Herald, Dragon Soul after 2 drakes, and Elder Dragon at 15:00. Alerts, the bar countdown and the AI coach all follow them, so the coach no longer says Baron is coming when it is already up. Swiftplay is also recognized from the League client's queue.
- **Grip works while League has focus**: The grip and bar buttons are now clickable during a game without alt-tabbing to the app first.
- **Redesigned right-side menu**: A big gold TRENDS tile opens your habit trends directly. DASHBOARD and SETTINGS sit beside it, with AI and mute below. Coffee, minimize and quit are in a thin column on the edge.
- **Collapsible menu**: A new tab on the right edge, a mirror of the left grip, folds the whole menu away so the coaching text gets the full width. By default the menu folds away when a game starts and always comes back when the game ends (on the victory or defeat screen). You can open it mid-game with the tab, or turn auto-hide off in Settings → Bar options.
- **Opacity moved into Settings**: Bar opacity is now a slider in Settings → Bar options, with a live preview while you drag. The Settings window itself is now solid and easier to read.
- **AI Coaching window fits**: The AI Coaching window now sizes itself to fit for both Claude and Gemini, so there is no scrollbar, and it is solid instead of see-through. The feature list no longer mentions high-elo enemy warnings, which depended on the paused Match Scout.
- **Settings on one page**: The Settings window sizes itself to fit, so there is no scrollbar. The Ctrl+Shift+H hide hotkey was removed, since global hotkeys don't reach League while it has focus. Use the grip to collapse the bar instead.
- **Quieter top accent**: The gold line on top of the bar is dimmer and no longer glows.
- **API keys encrypted**: Your Claude, Gemini and Riot keys are now encrypted on your PC with Windows account protection. Existing keys are converted automatically the first time you open the app.
- **Gemini key sent in a header**: The Gemini key is no longer placed in the request URL.
- **Hardening**: Escaped more text shown in the app windows and blocked the app windows from opening or navigating to other pages.

## Rift SensAI v3.2 - Click-Through Bar, Bar Presets, Voice Picker & Swiftplay

Built from your YouTube comments. Thank you.

- **Click-through bar**: The bar no longer blocks mouse clicks, so clicks land on the game underneath. Only its buttons and a new gold grip on the left edge are clickable. Drag the grip to move the bar, click it to collapse the bar to a small tab and click again to expand. Turn click-through off in Settings if you prefer the old behavior.
- **Solid, readable bar**: The bar background is nearly opaque and no longer fades when your cursor leaves it. Opacity defaults to 100% and the slider is the only control.
- **Bar presets and toggles**: New SETTINGS button with Full, Minimal and Voice-only presets, plus on/off toggles for the jungler tracker, CS/gold diff, dragon count and coaching text.
- **Voice picker**: Choose any installed English voice, speed and volume, with a preview button.
- **Swiftplay support**: Swiftplay games are recognized as Summoner's Rift. When the game data leaves roles blank, roles are filled in from champ select, the Smite carrier and roster order, so jungler tracking works. Roster order is a best guess for the other lanes.
- **Facts, not orders**: Live text and voice lines were reworded to describe the situation instead of telling you what to do, for example "Enemy has Dragon Soul" instead of "Avoid extended teamfights".
- **Clearer jungler line**: The bar shows "JG" before the enemy jungler, and the text turns gold when they have been unseen for 45 seconds.
- **Hide hotkey**: Ctrl+Shift+H hides or shows the bar. League's anti-cheat can block global hotkeys while the game has focus, so use the gold grip as the reliable option.
- **Match Scout paused**: The opponent scan and the F10 scout window are hidden, along with the Riot API key setup, until a Riot Production key is approved. Claude and Gemini setup is now the only key field.

## Rift SensAI v3.1.5 - Accurate Battle Log Trends Stats

- **Session Fatigue now matches its header**: The "Games 1–3 / Game 4+" and "Daytime / Late Night" cards counted your last **40** games while the Trends header said "Last 20 matches", so the numbers didn't add up. They now use the same 20-game window as every other Trends stat.
- **Pre-objective deaths are counted correctly**: A death used to count if it happened within 60s **either side** of a Dragon or Baron spawn, plus extra time after Void Grubs and Rift Herald spawned. That also caught the minute after each spawn, which inflated the count by chance. Only deaths in the **60s before** a spawn count now, which matches what the stat says. Games recorded before this update keep their old counts until they age out of the 20-game window.

## Rift SensAI v3.1.4 - Audible Minimap-Glance Chime Fix & Preview Button

- **Fixed Silent Minimap Chime**: `playTone` now automatically resumes a suspended Web Audio `AudioContext` (previously tones stayed silent if you hadn't hovered over the overlay bar before entering League), and boosted the chime from a near-inaudible `55ms / 0.06` blip to a crisp, clearly audible `1046Hz` triangle ping (`140ms / 0.22`).
- **Preview Button (`▶`)**: Added a `▶` test button right next to the Minimap-Glance Chime toggle in `ℹ️` (and plays a preview ping when toggling ON) so you can verify the exact chime sound anytime.

## Rift SensAI v3.1.3 - Taller Single-Page Battle Log & Post-Game, Proportional Color-Coded Death Bars & Ghost Entry Fix

![Battle Log Trends dashboard](docs/screenshots/battle-log-trends.jpg)
![Expanded match breakdown with auto-tagged deaths](docs/screenshots/battle-log-match.png)

- **Taller No-Scroll Windows**:
  - **Battle Log** resized to `820×860` (resizable, auto-clamped to your screen height) so almost the entire Trends dashboard and ~18+ matches fit on a single page without scrolling.
  - **Post-Game Summary** (`880px` wide) now dynamically sizes its height to your death count (up to 12 deaths, clamped to screen height) so the full AI summary, Habit Drill badge, and every death row show on one page without scrolling.
- **Fixed Death Cause Bars**: Fixed a CSP rule in `battle-log.html` that forced all Death Cause bars to 100% width, and color-coded each cause distinctly (**Bad Fight** red, **Greedy** gold, **Caught** orange, **Gank** purple, **Outplayed** teal).
- **Fixed `Unknown 0/0/0` Ghost Entries**: Stopped unsupported modes (like League Classic) from writing empty `champion: null, 0/0/0` rows into `session-history.json` and filtered out existing ghost rows from Champion Pool and Trends.

## Rift SensAI v3.1.2 - Automatic Death-Cause Tagging

- **Auto-Tagged Death Recap**: Every death is now automatically classified at match end (`Gank`, `Greedy`, `Bad Fight`, `Caught`, or `Outplayed`) using killer/assister roles, unspent pocket gold, laning vs. mid-game timing, and nearby ally/enemy deaths — so Battle Log Trends fills out automatically with zero clicks.
- **1-Click Override Still Available**: Auto-detected tags highlight in gold in the Post-Game Death Recap; click any tag to override it manually (highlights in teal) and update Trends immediately.
- **Climb Mode Defaults**: **Minimap-Glance Chime** is now **ON by default** (toggleable in `ℹ️` / Control Panel), while **Quiet Climb Mode** stays **OFF by default** so live AI coaching & current stats stay active unless you want silence.

## Rift SensAI v3.1.1 - Climb Mode Toggles in Main Info Panel

- **1-Click Climb Toggles on Main Bar (`ℹ️`)**: Added the **Minimap-Glance Chime** and **Quiet Climb Mode** toggles directly inside the main bar's `ℹ️` (Info & Settings) window, synced live with the Control Panel (`Ctrl+Shift+C`).

## Rift SensAI v3.1 - Auto-Graded Habit Drills, Personal Bans, Stat Tilt & Opt-In Climb Toggles

### New Features (100% Local — Zero Riot API Key or OBS Required)
- **Auto-Graded 1-Habit Drill**: Automatically picks your #1 recurring leak from Battle Log Trends (e.g., `0 deaths before 4:00`, `Avg gold on death < 1,000g`, `Keep 15m+ CS drop < 1.2/min`, or `0 deaths near objectives`), displays it on the Waiting Screen, Dashboard, and Trends tab, and grades it **✓ PASS / ✕ FAIL** right at the top of your Post-Game summary.
- **Personalized Ban Idea in Champ Select**: Scans your recent losses and death log to highlight your toughest enemy matchup right in Champ Select (`🚫 BAN IDEA: Pantheon (1W–3L)`), automatically skipping champions already banned in the draft.
- **Stat-Based Tilt Detection & Session Fatigue Trends**:
  - Waiting Screen Session Guard now flags statistical fatigue even before a 3-loss streak when your deaths/min spike `40%+` above your 15-game baseline or your CS/min drops `1.5+` below baseline.
  - Battle Log → Trends now breaks down your win rate across **Games 1–3 (Fresh)** vs. **Game 4+ (Extended)** and **Daytime** vs. **Late Night (11 PM–6 AM)**.
- **Opt-In Control Panel Toggles (`Ctrl+Shift+C`, both off by default)**:
  - **🔔 Map Chime**: Plays a soft, subtle chime every 14 seconds during laning (`1:30–15:00`) to build consistent minimap-glance habits.
  - **🎯 Quiet Climb Mode**: Keeps all deterministic live trackers (buff/objective timers, pocket gold, enemy defensive/completed items, AD/AP split, TP count, active drill) and post-game analysis while silencing live periodic/death AI chatter and blind missing-laner timeout guesses.

## Rift SensAI v3.0.2 - More Readable Post-Game Summary & Layout Balance

- **Larger, Easier-to-Read Post-Game Window**: Increased the Post-Game summary window (`860×520`, now resizable) and bumped typography across the AI summary (`13.5px`), header (`15px`), death recap rows (`12px`), and tag buttons (`10px`).
- **Cleaner Layout Balance**: Removed the unused gap under the AI summary so the Death Recap list expands naturally and shows more deaths without clipping.

## Rift SensAI v3.0.1 - Auto-Detected Comfort Champion Pool

- **Auto-Detected Comfort Pool in Champ Select**: Your comfort pool per role now populates automatically with zero typing — combining your most-played, winning champions for that role from local match history with your top **League Client Champion Mastery** picks as an instant cold-start fallback.
- **Light Override & Autocomplete**: Dismiss any auto-detected pick with one click (`×`), or optionally pin a new pick you're learning using Data Dragon champion autocomplete.
- **Docs**: Updated `README.md` with the v3.0 cross-game climbing features.

## Rift SensAI v3.0 - Cross-Game Habit Memory, Death Tagging & Session Guardrail

Rift SensAI v3.0 keeps the real-time live co-pilot HUD intact and layers a cross-game climbing intelligence engine underneath — working 100% locally with no Riot API key required.

### New Features
- **Silent In-Game Habit Telemetry**: Automatically records per-game climbing metrics without adding HUD clutter: every death's timestamp, killer, unspent pocket gold at death, proximity to objective spawn windows, early deaths before `4:00`, and `0–15m` vs. `15m+` CS/min split.
- **Battle Log → New "Trends" View**: Added a **Matches | Trends** tab toggle to Battle Log aggregating your last 20 games:
  - Highlights your top 2–3 recurring leaks (early gank deaths, overstaying with `1,200g+` unspent, mid-game CS drop-off, pre-objective deaths).
  - Visualizes your self-tagged death causes and champion pool win rates / KDA.
- **Personalized Habit-Aware AI Coaching**: Feeds your multi-game habit profile into the Match-Start Game Plan and Post-Game Analysis prompts so the AI connects each game to your actual recurring patterns instead of giving generic advice.
- **Post-Game Death Recap & 1-Click Self-Tagging**: Lists each death (`timestamp vs killer · unspent gold`) right in the Post-Game popup with 1-click root-cause tags (`Gank`, `Greedy`, `Bad Fight`, `Caught`, `Outplayed`) that persist to Battle Log and update your Trends view.
- **Waiting Screen Session & Tilt Guardrail**: Displays your active session record and 3-game block progress (`Session: 2W-1L · Block 3/3`) between matches, with a subtle reset reminder on 2+ loss streaks or completed 3-game blocks.
- **Champ Select → Optional "My Comfort Pool"**: Pin up to 5 comfort champions per role in Champ Select with a `Prioritize` toggle so AI recommendations favor picks you actually play, plus a subtle off-pool warning if you hover a champion with a weak recent record.

## Rift SensAI v2.6 - Live Data Dragon Champion Kits & Natural Matchup Intro

- **Live Data Dragon Champion Kits**: Switched in-game champion kit fetching from the third-party Meraki feed (which lagged behind on older patches) to Riot's official Data Dragon CDN (`ddragon.leagueoflegends.com`) as the primary source, with Meraki kept as a fallback.
- **Natural Mel & Match-Start Coaching**: Removed awkward tooltip jargon (`"refraction nova"`, `"refund mechanics"`) from Mel's rules and match-start game plans. The match-start coach now uses natural ability terms (`Q`, `W shield`, `E root`) and only brings up W's projectile destruction against lane opponents who actually use projectiles (instead of melee duelists like Fiora).

## Rift SensAI v2.5 - Patch 26.23 Sync

- **Patch 26.23 Sync**: Updated in-app game rules context to **Patch 26.23 (November 17, 2026)** from Riot's official notes. Mel's numbers-only buff (Q damage, W shield and retaliation) is recorded, and her W still destroys projectiles (no reflect). Added a new recent-balance-changes list for the 26.23 Summoner's Rift buffs and nerfs (Annie, Azir, Bard, Ezreal, Galio, Gnar, K'Sante, Vi; LeBlanc, Master Yi, Syndra), the Voltaic Cyclosword nerf, and the new League Classic champion versions (Talon, Udyr, Urgot, Xerath).

## Rift SensAI v2.4 - Fix Outdated Mel Kit in Coaching

- **Stale kit feed no longer overrides patch rules**: The third-party Meraki kit feed still described Mel's pre-26.22 reflecting W (Rebuttal) and was labeled "live patch" in the AI prompt, so the coach kept quoting the old skill. It is now labeled as a possibly outdated feed, and the AI is told to trust the in-app Patch 26.22 champion rework notes when they conflict.

## Rift SensAI v2.3.0 - Real-Time Engine Upgrade & New Tactical Trackers

### Real-Time Responsiveness (Anti-Lag Overhaul)
- **4x Faster Live Polling (`500ms` In-Game)**: Switched from a fixed `2,000ms` timer to adaptive polling (`500ms` while a match is running, `1,500ms` while idle in lobby) with an in-flight guard. Kills, objective takes, recalls, item completions, and countdown timers now register within half a second.
- **Zero-Delay Live Alerts**: Live tactical alerts (`pushAlert`) now display immediately on the HUD bar instead of waiting behind the AI message lock, and the passive hint lock window was shortened from 15s to 8s.
- **Instant Voice (TTS) Queue**: Prioritizes zero-latency local system voices over cloud/online voices, bumped speaking rate to `1.06`, and prevents multi-alert speech backlog so callouts never play 10 seconds late.
- **Death Coaching Priority**: Urgent `death` coaching triggers bypass the 5-second periodic AI rate-limiter so a routine periodic check right before dying never swallows your death analysis.

### New Tactical Features
- **Enemy Key Item & Power Spike Alerts**: Automatically scans all 5 enemies' inventories and alerts when an enemy purchases a game-changing defensive/active item (*Zhonya's Hourglass*, *Stopwatch*, *Guardian Angel*, *QSS*, *Hexdrinker/Maw*, *Executioner's/Oblivion Orb/Bramble*, *Banshee's*, *Edge of Night*, *Mejai's*) or completes a major `2,600g+` item.
- **Active Baron & Elder Buff Duration Timers**: Tracks the exact remaining duration of Baron buff (`3:00`) and Elder Dragon buff (`2:30`) directly on the HUD countdown (`🟣BUFF 2:15` / `⚠BARON 2:15`) with a 30-second expiry heads-up.
- **Objective Recall Window & Overstay ("Pocket Gold") Calculator**: Alerts `42–55s` before Dragon, Baron, Void Grubs, or Rift Herald spawns if you are sitting on `1,100g+` unspent gold, and reminds you outside of objectives when sitting on `1,500g+` (`2,000g+` late) in pocket gold.
- **Fed Threat, Shutdown Streak & Enemy AD/AP Damage Split**: Flags fed enemy carries (`4+` kills with `>= 2.0` K/D), warns when you reach a `3-kill` streak to protect your shutdown bounty, and calculates the live **Enemy Team AD vs. AP Damage Split** (`🛡 65% AD / 35% AP`) in the Dashboard and AI coaching context.
- **Summoner Spell & Teleport Context**: Surfaces the enemy laner's combat summoner spell (*Ignite*, *Exhaust*, *Barrier*, *Cleanse*, *TP*) on the situational HUD badge, shows enemy Teleport count in the Dashboard, and feeds all 10 players' Summoner Spells + unspent gold + active buff durations into AI coaching prompts.

## Rift SensAI v2.2.2 - Fix Baron / Objective Team Attribution & Patch 26.22 Sync

### Bug Fixes
- **Baron, Dragon & Rift Herald Team Attribution**: Fixed an issue where allied Baron, Dragon, or Rift Herald kills were sometimes announced as taken by the enemy team. Player matching across Live Client Data events now checks all Riot ID and display fields (`summonerName`, `riotId`, `riotIdGameName`, `championName`, and `rawChampionName`), falls back to checking `Assisters` if `KillerName` does not directly resolve (e.g., pets/summons or Riot ID format differences), and guards against empty-string prefix matching in `findMe`.
- **Duplicate Baron Alert Cleanup**: Consolidated the Baron kill notification between `checkEvents` and `handleGameEvent` so taking Baron triggers one clean alert instead of two back-to-back alerts.

### Data
- **Patch 26.22 Sync**: Updated in-app game rules context to **Patch 26.22 (November 2026)**, including Mel's Patch 26.22 midscope rework (her W *Rebuttal* now destroys incoming projectiles, shields allies, and grants movement speed rather than reflecting projectiles back at enemies).

## Rift SensAI v2.2.1 - Fix Gemini "Request contains an invalid argument" Error

### Bug Fixes
- Fixed all Gemini AI features (champ select picks, live coaching, game plan, post-game analysis, matchup research) failing with "Request contains an invalid argument" in v2.2.0. The request still sent a Gemini 2.5-era `thinkingBudget: 0` setting, which `gemini-3.5-flash-lite` does not accept. The setting is removed, the response limit now has headroom for the model's built-in thinking tokens, and the reply reader ignores thinking text. Claude users were not affected.

## Rift SensAI v2.2.0 - Swap Champ Select Picks, Gemini 3.5 Flash-Lite

### New Feature: Swap Champ Select Picks
Don't like one of the 3 AI champion recommendations? **Click the card** and it's swapped for a fresh pick, with the other two staying put. The AI is told to avoid everything you've already dismissed and everything still on screen, and (new) to never suggest a banned or already-picked champion. Dismissals carry through the whole champ select, so if the draft changes and the AI re-recommends, your rejected picks don't come back. If there's no other suggestion, or the AI request fails, the card becomes a greyed note instead of breaking.

### AI Model Update
- Gemini coaching moved from `gemini-3.1-flash-lite` to **`gemini-3.5-flash-lite`**. Google lists 3.1-flash-lite for shutdown on May 7, 2027 and names 3.5-flash-lite as its replacement; 3.5-flash-lite has no announced shutdown. Pricing is $0.30 / $2.50 per 1M input / output tokens (was $0.25 / $1.50). Note: Google lists Search grounding (used by the pre-game matchup research) as unavailable on the free tier for this model. If your Gemini key is on the free tier, matchup research may show as unavailable and coaching continues from general knowledge.

### Data
- Updated the in-app game rules context to Patch 26.20. Checked patches 26.16 through 26.19: no changes to Dragon / Baron / Void Grubs / Rift Herald timers and no removed or renamed items.

## Rift SensAI v2.1.1 - Stability, Resiliency & Chaos Hardening

### Bug Fixes & Stability Hardening
- **Network Queue Resiliency**: Added socket timeouts and timeout handlers to Riot API and JSON fetches to prevent head-of-line deadlocks on stalled connections.
- **In-Game State Error Prevention**: Hardened `findMe` and `activePlayer` name extraction to guard against null/undefined values in spectator mode, bot games, or during loading transitions.
- **Coaching Relevance NLP Filter**: Refined death/alive status filter to accurately evaluate present-state conditions without discarding valid coaching notes that reference past events.
- **Battle Log Deletion**: Switched deletion logic to exact ISO timestamps to avoid collateral deletions of consecutive matches.
- **IPC Protocol Security**: Enforced protocol scheme whitelisting (`http:`/`https:`) before opening external URLs.
- **Atomic Config Persistence**: Config updates now use atomic file replacement and in-memory fallbacks to safeguard against data corruption on abrupt shutdowns.
- **Semantic Versioning Parser**: Fixed updater version comparison on pre-release tags with non-numeric suffixes.
- **Window Lifecycle Management**: Cleaned up window references on close across all overlay sub-windows.
- **TTS Sync & IPC Guards**: Synchronized voice mute states to the Control Panel and added type guards across all IPC key handlers.

## Rift SensAI v2.1.0 - Dashboard Mode, Jungler Gank Timer

![Dashboard mockup](.github/release-media/v2.1.0/dashboard-mockup.png)
*Illustrative mockup, not a live-match screenshot — top: the new bar layout, bottom: the Dashboard window.*

### New Feature: Dashboard
A new resizable, freely-movable window showing a bigger, easier-to-read view of live match data — jungler status, CS/gold, the current coaching tip, and a full scrolling alert feed that doesn't vanish like the bar's quick toasts do. Not tied to a second monitor — drag it anywhere, including a second display if you have one, or just resize it on your primary screen. Toggle it from the new **DASHBOARD** button under the bar's icon row.

Credit where it's due: this was inspired by a PR from **jstmrby** on GitHub proposing a second-monitor-gated "Dashboard Mode." We went with a different mechanism (a plain resizable window, always available, no display-detection gating) rather than merging that PR directly, but the core ideas — a persistent detail view, the scrolling alert feed, and the compact gank-status readout — came from that proposal. Thanks for the idea.

### New: Jungler Gank Timer
The jungler status readout in the bar (and now the dashboard) shows elapsed time since they were last seen ("top side 0:32 ago") plus their live KDA, instead of just a static "last seen" label.

### Layout
- Bar widened slightly and the left icon strip reorganized into two rows (icons on top, Dashboard button below) to fit the new button without cramping anything.
- Fixed the opacity panel and window centering, both of which had drifted out of sync with earlier layout changes.

## Rift SensAI v2.0.2 - Fix Gemini API Error for New Users

### Bug Fixes
- Fixed Gemini AI coaching returning "This model models/gemini-2.5-flash is no longer available to new users" for anyone setting up a Gemini API key for the first time. Google restricted `gemini-2.5-flash` to existing projects only (not a full deprecation, just closed off to new users/projects — that's why it worked for existing setups but broke for new ones). Switched to `gemini-3.1-flash-lite`, confirmed generally available, cheaper than the old model, and confirmed to support the web-search grounding used by the matchup-brief feature.
- Thanks to jstmrby on GitHub for the report and the live error screenshot that pinned down the actual cause.

## Rift SensAI v2.0.1 - Match Scout Rough-Edge Notice

> **Note (v3.2):** Match Scout / Opponent Scan is paused. It needs a Riot Production API key (dev keys expire daily), which isn't approved yet. It's hidden in the app until then.

### Notes
- Added a clear in-app notice to the Opponent Scan setup section: since we're still on a personal Riot Dev key (not yet approved for Production), the key expires every 24 hours and needs to be re-copied and re-saved roughly once a day for Match Scout to keep working. This will go away once Riot approves our Production key application.

## Rift SensAI v2.0.0 - Match Scout, Riot API Integration & Rebrand

> **Note (v3.2):** Match Scout (F10) and the Riot API key setup described below are paused and hidden in the app until a Riot Production key is approved.

This is a major update — the app is renamed from "LoL Coach Overlay" to **Rift SensAI**, and adds a full opponent/teammate scouting system alongside a pass on Riot API compliance.

### New Feature: Match Scout (F10)

A new always-on-demand panel shows scouting info for all 10 players in your match, sorted by lane (TOP/JG/MID/BOT/SUP) so matching lanes line up between your team and the enemy team.

**Setup**: open the AI Coaching panel (✦ button) → "Opponent Scan" section → paste a free Riot Developer API key (get one at [developer.riotgames.com](https://developer.riotgames.com)) → Save.

> ⚠ **Heads up — this is a rough edge for now.** Riot's personal Dev keys expire every 24 hours, so until we get approved for a Production key, you'll need to re-copy a fresh key from Riot's dashboard and re-save it in the app roughly once a day for Match Scout to keep working. We've applied for a Production key (no expiry, no daily hassle) and this section will be updated once it's approved. Consider Match Scout an early/rough feature until then.

**Using it**: press **F10** during a match (you'll need to alt-tab to the app window first — League's anti-cheat blocks background hotkeys, same limitation the existing Ctrl+Shift+C control panel has)*. Each player's card shows:
- **Rank** — tier, division, season win rate and total ranked games (from the League Client)
- **Recent form** — win/loss ring for their last 8 games, hover it for a per-game breakdown (champion, K/D/A, CS/min)
- **On this champion** — a second ring showing their win rate specifically on the champion they locked in this game
- **Threat / streak / weak labels** — flags when someone has a strong (or weak) recent record on their pick, so you know who to respect and who might be a stretch pick. These are explicitly small-sample heuristics (max 8 games), not a claim of rigorous statistics.
- **Account hidden** — shown at the same card size (not blank) when a player's data can't be resolved (bots, private profiles)

Drag any card to manually fix the lane order if the game's own position data is wrong for someone.

### Riot API Compliance Pass

Went through Riot's developer policy (which explicitly prohibits real-time overlays that tell players what to do right now, vs. informational/reflective coaching) and reworded every live alert and the in-game AI coaching prompt from command phrasing ("push now", "ward up", "crash wave and roam") to informational/analytical phrasing that states the situation and lets the player decide. Covers the timeline alert system, jungler/recall alerts, kill/objective event alerts, and the live AI coaching system prompt. Pre-game and post-game AI advice were already compliant (Riot's policy explicitly allows static, reflective coaching) and didn't need changes.

### Removed

- **F5–F9 manual pings** — removed entirely (hotkeys, IPC, UI). Unused in practice; the automatic jungler/missing-laner detection system remains.

### Rebrand

- App renamed to **Rift SensAI** throughout the UI, window titles, and tray menu.

---
\* We're in the process of getting Rift SensAI whitelisted with [Overwolf](https://www.overwolf.com/) — their overlay SDK is allowlisted by League's anti-cheat, which would let hotkeys and the overlay work while League has focus, no alt-tabbing required. This is a larger migration in progress, not yet shipped.

## LoL Coach Overlay v1.9.8 - Disable Tracking on Unsupported Game Modes (League Classic)

### New Features
- Patch 26.15 added League Classic, a permanent game mode using old-school objective/item/jungle rules completely different from modern Summoner's Rift (small early Dragon/Baron, Wraiths instead of Raptors, classic items, no Void Grubs). The app previously had no way to distinguish it from a normal SR game and would confidently give wrong advice using modern rules.
- The app now only actively tracks recognized modes (`ARAM` and modern SR's `CLASSIC`). Any other `gameMode` value — League Classic almost certainly reports its own distinct string — disables tracking entirely: the HUD stays hidden, the waiting screen shows "Unsupported mode (X) — coaching disabled", and no objective/item/jungler logic runs. Only acts on a positive, non-blank detection, so a real SR/ARAM game can never be falsely locked out by incomplete first-tick data.
- Verified via live web search that patch 26.15's changes to standard Summoner's Rift are otherwise limited to minor item number tweaks (already covered by the existing live Data Dragon recipe fetch) and Bel'Veth's full rework (already covered by the live champion-kit fetch) — no other data or logic needed updating.

## LoL Coach Overlay v1.9.7 - Complete ARAM In-Game AI Coaching & Multi-Signal Detection Fix

### Bug Fixes
- **In-Game Fast Coaching (`ai-coaching`) Prompt Fix**: Fixed in-game periodic AI coaching tips mentioning "Void Grubs up" at 8:00 during ARAM matches by using an ARAM-specific system prompt in `main.js` that omits `getGameRulesText()` and forbids mentioning Void Grubs, Scuttle Crab, Dragon, Baron, or junglers.
- **Relevance Filter Safeguard**: Added immediate rejection filter in `isCoachStatementRelevant()` for any advice containing SR objective/jungle keywords (`grub`, `dragon`, `baron`, `herald`, `scuttle`, `jungle`, `roam`) when in ARAM mode.
- **Multi-Signal ARAM Auto-Detection**: Expanded ARAM detection in `onGameData()` to check `gameMode`, `mapName` ("Howling Abyss" / "Map12"), `mapNumber === 12`, and player position arrays.

## LoL Coach Overlay v1.9.6 - Fix ARAM Match-Start AI Game Plan Context

### Bug Fixes
- Fixed the match-start AI game plan prompt (`ai-game-start`) recommending Scuttle Crab (2:55), Void Grubs (8:00), and roaming with junglers during ARAM games.
- Updated `main.js` system prompt for ARAM game plans to explicitly exclude Summoner's Rift objective rules (`getGameRulesText()`) and forbid mentioning junglers, Scuttle Crab, Void Grubs, Dragon, Baron, or roaming.
- Added client-side response sanitizer in `requestGamePlan()` to automatically strip any accidental objective/roam references from the initial AI match strategy.

## LoL Coach Overlay v1.9.5 - Fix ARAM Objective & Push Alert Misdetections

### Bug Fixes
- Fixed ARAM mode triggering Summoner's Rift objective advice ("take Dragon or Baron now!") when 3+ enemies died — replaced with ARAM-appropriate push callouts ("3 enemies down — push turrets and nexus now!").
- Added early-exit guard to `checkTimeline` to prevent hardcoded scheduled objective alerts from ever firing during ARAM matches.
- Disabled manual jungler ping (`F9`) in ARAM mode so pressing `F9` does not announce "Jungler spotted".
- Filtered out `DragonKill`, `BaronKill`, and `RiftHeraldKill` events in `checkEvents` when playing ARAM.

## LoL Coach Overlay v1.9.4 - Stricter Freshness Filter for Coaching Tips

### Bug Fixes
- Tightened the relevance filter that catches stale AI coaching tips (the delay between sending game state and getting a response could make a tip outdated by the time it's spoken):
  - Any "in Xs" claim of 5 seconds or less is now rejected outright — even a fast response plus render/TTS time makes that window meaningless by the time you hear it.
  - The "already happened" check now applies to any absolute-time mention, not just Dragon/Baron.
  - Void Grubs and Rift Herald mentions are now rejected once their one-time window has permanently closed.
  - New: any named champion's life/death status is cross-checked against live game data — if the AI says someone's dead/respawning but they're actually alive now (or vice versa), or quotes a respawn timer that doesn't match reality, the tip is dropped instead of spoken.

## LoL Coach Overlay v1.9.3 - Matchup Research Indicator in Battle Log

### New Features
- The battle log now shows a small teal ✦ next to the champion name on any game where the web-search-grounded matchup brief successfully loaded, so you can tell at a glance whether that game's coaching was grounded in live research or general knowledge. Hover it for details. Games recorded before this update won't show the icon since the data wasn't tracked yet.

## LoL Coach Overlay v1.9.2 - ARAM Detection Fix & Info Window Crop Fix

### Bug Fixes
- Fixed ARAM games sometimes being tracked as Summoner's Rift for the whole match. ARAM detection only ever checked `gameMode` once, on the very first data tick after connecting — if that first payload (most likely right when connecting mid-game, e.g. after an app restart) had `gameMode` not yet populated, the app permanently misdetected the game as SR with no retry. Now checks every tick and self-heals as soon as `gameMode` comes back as `ARAM`.
- Fixed the Info & Links window being cropped — its fixed height was never increased when the Hotkeys section was added, so content was hard-clipped at the window edge with no way to scroll. Window resized and a scroll fallback added so this can't silently clip again.

## LoL Coach Overlay v1.9.1 - Matchup Research Status Indicator

### Bug Fixes
- The web-search-grounded matchup brief (added in 1.9.0) gave no indication of whether it succeeded or failed — main.js swallowed every failure internally and returned null either way, so the player had no way to know if coaching was actually grounded in live search or fell back to general knowledge. Now shows a quiet status line ("Matchup research loaded" or "unavailable — using general knowledge") in the focus text and recent alerts log once it resolves.

## LoL Coach Overlay v1.9.0 - Web-Search-Grounded Matchup Brief & Verified Item Recipes

### Bug Fixes
- Fixed the AI recommending a nonexistent item build path ("Lost Chapter into Rod of Ages") by adding an explicit guardrail instruction telling the AI never to state a specific recipe unless certain.

### New Features
- **Automated, always-current item recipes**: the AI now pulls real build paths for 170+ items directly from Riot's official Data Dragon feed instead of guessing or relying on a hand-typed list. Cached locally, auto-refreshes whenever the patch changes — replaces the old manually-curated (and partly wrong) recipe list entirely.
- **Web-search-grounded matchup brief**: once per game, right after you lock in, the app now asks the AI to research your specific matchup (champion vs champion, role) and itemization using live web search, then caches that grounded answer and feeds it into every fast in-game coaching tip for the rest of the match. Works for both Anthropic and Gemini providers.

## LoL Coach Overlay v1.8.4 - Fixed Stale Objective Countdown Alerts

### Bug Fixes
- Fixed "spawns in 15s"-style warnings (Scuttler, Dragon, Void Grubs, Rift Herald, Baron) firing with a stale hardcoded countdown after the objective had already spawned — this happened when a poll tick landed late (game hiccup, background throttling, etc.) and jumped past the real spawn moment while still under the "too stale to show" cutoff. Each pre-spawn warning now checks the actual spawn time and skips itself if the objective is already up, letting the "UP" alert take over instead.

## LoL Coach Overlay v1.8.3 - Update Checker

### New Features
- **Update checker**: on launch, the app now checks GitHub for the latest release and shows a popup ("A new version is available: vX.X.X — you have vX.X.X") with "Download Update" / "Later" buttons if you're behind. Fails silently if offline so it never blocks startup.

## LoL Coach Overlay v1.8.2 - Timer Fixes & Smarter Jungler/Recall Tracking

### Bug Fixes
- Fixed duplicate Dragon/Baron "spawns in Xs" alerts firing twice for the first spawn of each (checkRespawnAlerts vs. TIMELINE_ALERTS overlap).
- Fixed missing-laner detection being silently disabled — the added enemy-visibility tracker relied on CS/level/HP/items, which the Live Client API reports regardless of true fog-of-war visibility, so it never actually detected "missing." Removed it and restored working timeout thresholds.
- Fixed Rift Herald despawn time listed as 19:30 in AI game-rules context; correct value is 19:45.
- Fixed Elder Dragon respawn timer running 60s fast — it now correctly adds 6 minutes (not 5) after Dragon Soul is claimed.
- Fixed the all-in situational badge for Jungle role — it was comparing the enemy jungler against themselves (since "my position" resolves to JUNGLE, matching the same player used for the jungler-safety check), making the badge meaningless. Now hidden for Jungle since there's no lane-opponent concept to base it on.

### New Features
- **Enemy recall detection**: a new item appearing on any enemy (only possible at base) now triggers an immediate alert — sharper jungler "recalled, ward before they return" warnings and proactive "recalled — push the wave" alerts for other lanes, instead of waiting on a blind timeout.
- **Objective-proximity jungler heads-up**: when the enemy jungler hasn't been confirmed in 25+ seconds and Dragon/Baron/Void Grubs/Rift Herald is about to spawn, the app now warns that they're likely heading there.
- **Manual lane pings (F5/F6/F7/F8)**: press to confirm you've personally spotted the enemy Top/Mid/Bot/Support on your own screen, resetting their missing-laner timer — same idea as the existing F9 jungler ping, since the API has no real vision data to draw from.
- AI coaching prompt now includes a "recently recalled" status line so the AI can factor tempo/recall windows into its advice.
- Added a Hotkeys reference section to the Info panel.

## LoL Coach Overlay v1.7.14 - Patch 26.13 Correction & Synchronization

Synchronized objective timers, champion data, and items with League of Legends **Patch 26.13 (released June 24, 2026)**.

### Core Changes

- **Objective System Update (Season 2026)**:
  - Removed Atakhan timer references and rules (the objective is removed in the 2026 season).
  - Synchronized Dragon timers (first spawn 5:00, respawn every 5:00) and Baron Nashor (spawns at 20:00, respawns 6 minutes after being killed).
  - Verified Void Grubs (spawn at 8:00) and Rift Herald (spawn at 15:00) rules remain active.
  - River Scuttle Crab spawn confirmed at 2:55.
- **Champion Synchronization**:
  - Added full support and ability timing details for the new champion **Locke, the Ashen Exorcist** (released June 24, 2026).
  - Updated recent champion releases: Mel, Yunara, Zaahen, and the Shyvana VGU.
- **Items & Balance**:
  - Documented Imperial Mandate's Patch 26.13 rework and Doran's Helm adjustments.
- **UI & Hygiene**:
  - Updated hardcoded version indicators in Info Overlay to `v1.7.13`.
