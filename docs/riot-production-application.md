# Riot Production API key application: Rift SensAI

Submitted 2026-12-09 on developer.riotgames.com as App ID 920733. Status: pending review. The website URL was verified with a riot.txt file. Kept here so anyone can see exactly what we told Riot about how the app uses its API.

## Product name
Rift SensAI

## Product URL
https://dkhobby.com/lol-coach/

Source code: https://github.com/dkyk0929/lol-coach-overlay

## Product description

Rift SensAI is a free, open-source Windows desktop companion for League of Legends that helps players review and improve their own gameplay.

What it does today, with no Riot API key:
- **During a match:** a small overlay shows information every player can already see, read from the documented Live Client Data API (https://127.0.0.1:2999). That covers objective spawn timers, the player's own CS and gold pace, and events from the match event feed. Text describes the situation and never gives a "do this now" instruction.
- **After a match:** the "Battle Log" stores the player's own games locally. It tags their own deaths by cause, tracks their habits over time (Trends), and suggests practice drills for the next game.
- **Optional AI coaching:** this uses the player's own Claude or Gemini key, stored encrypted on their PC.

### What we need the Riot API for: Match Scout
At the start of a game, Match Scout shows each player in the lobby's recent champion experience, for example "Ahri: 5 games, 3W 2L in the last 8 matches". This is the same kind of information that public stat sites already show for live games. It is informational and neutral. It does not label, rate or shame anyone, and it does not compute an MMR, Elo or any alternative ranking.

### Endpoints and expected volume
- ACCOUNT-V1 `GET /riot/account/v1/accounts/by-riot-id/{gameName}/{tagLine}`: resolves each lobby player's PUUID, then caches it.
- MATCH-V5 `GET /lol/match/v5/matches/by-puuid/{puuid}/ids?count=8` and `GET /lol/match/v5/matches/{matchId}`: recent match summaries, with match details cached.
- About 10 account calls and at most 90 match calls per game started, once per game and not polled. Cached match details reduce this further.

### API key security
The key is never shipped inside the app and users never enter a Riot key. The production key will live only on a small server we operate. The desktop app sends that server a request for one lobby's players. The server calls Riot with the key, applies rate limiting and caching, and returns only the summarized fields above. Match Scout stays disabled in public builds until that server is running.

### Monetization
The app is free with no paid tiers or exclusive features. There is an optional, unlocked "Buy Me a Coffee" donation link. Players bring their own AI provider key, and we do not resell AI access.

### Riot branding
The app does not use Riot or League logos and does not claim any partnership with or endorsement by Riot Games. The project README includes the standard Riot "not endorsed" legal notice.

## App Note (gray-area questions for Riot)
1. **League Client (LCU) local API.** The app reads the local League Client for champ select (which champion the player and their team picked) and to learn the current queue, so game-mode rules such as Swiftplay timers are correct. It only reads, never writes or automates. Is that acceptable, or should we limit or remove it?
2. **In-game overlay.** The overlay only re-displays data from the documented Live Client Data API, plus timers derived from it. If any element of it is outside policy, please tell us and we'll adjust it.
3. **Previous dev-key period.** An earlier build asked users to paste their own development key for Match Scout. We have since removed and disabled that, and it will stay off until a production key and our server are in place.

## Submitted 2026-12-09: App ID 920733, Pending Review
Riot limits the description to 1,500 characters, so the full text above was cut. Use the shortened description below, and send the gray-area questions as a product message.

### Short description (1,385 chars)
```
Rift SensAI: free, open-source Windows companion for League of Legends that helps players improve their own gameplay. Source: https://github.com/dkyk0929/lol-coach-overlay

WITHOUT A RIOT KEY
- In game: overlay of info every player can see, from the documented Live Client Data API (objective timers, own CS/gold pace, event feed). Text states facts, never "do this now".
- After game: Battle Log stores the player's own games locally, tags their deaths by cause, tracks habits over time and suggests drills.
- Optional AI coaching with the player's own Claude/Gemini key.

RIOT API USE: MATCH SCOUT
At game start, shows each lobby player's recent champion experience (e.g. "Ahri: 3W 2L in last 8 games"), like public live-game stat sites. Neutral: no labels, shaming, MMR or Elo.
- ACCOUNT-V1 by-riot-id (PUUID, cached)
- MATCH-V5 ids by-puuid (count=8) + match by id (cached)
- ~10 account + max 90 match calls per game, once per game, not polled.

KEY SECURITY
The key never ships in the app and users never enter one. It lives only on a small server we run, which calls Riot, rate-limits, caches and returns only the summary above. Match Scout stays off in public builds until that server is live.

FREE
No paid tiers or exclusive features; optional donation link only. No Riot logos or claims of endorsement; README has the Riot legal notice.

Gray-area questions are in Messages.
```
