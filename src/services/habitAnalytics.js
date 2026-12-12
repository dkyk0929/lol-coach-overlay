// Cross-game habit analytics, session/tilt guardrails, and personalized AI profile builder.
// Works 100% from local battle-log.json + session-history.json — no external API key required.

const DEATH_TAGS = ['Gank', 'Greedy', 'Bad Fight', 'Caught', 'Outplayed']

function isGhostMatch(e) {
  return !e || (!e.champion && !(e.gameTime > 60))
}

function mergeMatchLogs(battleLog = [], history = []) {
  const safeBL = (Array.isArray(battleLog) ? battleLog : []).filter(e => !isGhostMatch(e))
  const safeHist = (Array.isArray(history) ? history : []).filter(e => !isGhostMatch(e))

  const usedBL = new Set()
  const matchedIdx = new Array(safeHist.length).fill(-1)

  // Pass 1: exact matchId pairing first so a fuzzy timestamp match can never steal another match's battle-log record.
  for (let hi = 0; hi < safeHist.length; hi++) {
    const h = safeHist[hi]
    if (!h.matchId) continue
    const idx = safeBL.findIndex((b, bi) => !usedBL.has(bi) && b.matchId && b.matchId === h.matchId)
    if (idx !== -1) {
      usedBL.add(idx)
      matchedIdx[hi] = idx
    }
  }

  // Pass 2: timestamp fallback only for legacy entries without conflicting matchIds and with matching champion.
  for (let hi = 0; hi < safeHist.length; hi++) {
    if (matchedIdx[hi] !== -1) continue
    const h = safeHist[hi]
    const hDate = new Date(h.date).getTime()
    if (isNaN(hDate)) continue
    const idx = safeBL.findIndex((b, bi) => {
      if (usedBL.has(bi)) return false
      if (h.matchId && b.matchId && h.matchId !== b.matchId) return false
      if (h.champion && b.champion && h.champion !== b.champion) return false
      return Math.abs(new Date(b.date).getTime() - hDate) < 180000
    })
    if (idx !== -1) {
      usedBL.add(idx)
      matchedIdx[hi] = idx
    }
  }

  const merged = safeHist.map((h, hi) => {
    const idx = matchedIdx[hi]
    if (idx !== -1) {
      const b = safeBL[idx]
      return {
        ...h,
        ...b,
        // Prefer whichever has deathLog / analysis / known result
        result: b.result || h.result || null,
        analysis: b.analysis || h.analysis || null,
        deathLog: (Array.isArray(b.deathLog) && b.deathLog.length ? b.deathLog : h.deathLog) || [],
        matchId: b.matchId || h.matchId || null,
      }
    }
    return { ...h, deathLog: Array.isArray(h.deathLog) ? h.deathLog : [] }
  })

  for (let i = 0; i < safeBL.length; i++) {
    if (!usedBL.has(i)) {
      const b = safeBL[i]
      merged.push({ ...b, deathLog: Array.isArray(b.deathLog) ? b.deathLog : [] })
    }
  }

  merged.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
  return merged
}

function computeHabitTrends(battleLog = [], history = [], limit = 20) {
  const all = mergeMatchLogs(battleLog, history)
  const games = all.slice(0, limit)

  let wins = 0, losses = 0
  let totalEarlyDeaths = 0, earlyDeathGames = 0
  let srGamesWithTelemetry = 0
  let preObjDeaths = 0
  let deathGoldSum = 0, deathGoldCount = 0, highGoldDeaths = 0
  let earlyCspmSum = 0, earlyCspmCount = 0
  let lateCspmSum = 0, lateCspmCount = 0
  const deathTagCounts = {}
  for (const t of DEATH_TAGS) deathTagCounts[t] = 0
  let taggedDeathsTotal = 0
  const deathPhases = { early: 0, mid: 0, late: 0, total: 0 }
  let srGames = 0, srDeaths = 0

  const champMap = {}

  for (const g of games) {
    if (g.result === 'Win') wins++
    else if (g.result === 'Lose') losses++

    const champ = g.champion || 'Unknown'
    if (!champMap[champ]) {
      champMap[champ] = { champion: champ, games: 0, wins: 0, losses: 0, kills: 0, deaths: 0, assists: 0 }
    }
    const c = champMap[champ]
    c.games++
    if (g.result === 'Win') c.wins++
    else if (g.result === 'Lose') c.losses++
    c.kills += g.kills ?? 0
    c.deaths += g.deaths ?? 0
    c.assists += g.assists ?? 0

    const dLog = Array.isArray(g.deathLog) ? g.deathLog : []
    const isSR = !g.isARAM
    const hasTelemetry = dLog.length > 0 || g.earlyDeaths != null || g.earlyCspm != null
    if (isSR && hasTelemetry) srGamesWithTelemetry++

    if (isSR) {
      srGames++
      srDeaths += g.deaths ?? 0
      const ed = g.earlyDeaths != null ? g.earlyDeaths : dLog.filter(d => (d.time ?? 999) < 240).length
      if (ed > 0) {
        totalEarlyDeaths += ed
        earlyDeathGames++
      }
      const pod = g.preObjDeaths != null ? g.preObjDeaths : dLog.filter(d => !!d.nearObj).length
      preObjDeaths += pod
    }

    for (const d of dLog) {
      if (typeof d.pocketGold === 'number') {
        deathGoldSum += d.pocketGold
        deathGoldCount++
        if (d.pocketGold >= 1200) highGoldDeaths++
      }
      if (d.tag && deathTagCounts[d.tag] !== undefined) {
        deathTagCounts[d.tag]++
        taggedDeathsTotal++
      }
      if (typeof d.time === 'number' && !isNaN(d.time)) {
        if (d.time < 600) deathPhases.early++
        else if (d.time < 1200) deathPhases.mid++
        else deathPhases.late++
        deathPhases.total++
      }
    }

    // CS/min split (laners on SR only)
    const isLaner = isSR && g.position && g.position !== 'UTILITY' && g.position !== 'JUNGLE'
    if (isLaner) {
      const eCs = parseFloat(g.earlyCspm)
      const lCs = parseFloat(g.lateCspm)
      if (!isNaN(eCs) && eCs > 0) { earlyCspmSum += eCs; earlyCspmCount++ }
      if (!isNaN(lCs) && lCs >= 0) { lateCspmSum += lCs; lateCspmCount++ }
    }
  }

  const decided = wins + losses
  const winRate = decided > 0 ? Math.round((wins / decided) * 100) : null
  const avgGoldOnDeath = deathGoldCount > 0 ? Math.round(deathGoldSum / deathGoldCount) : null
  const avgEarlyCspm = earlyCspmCount > 0 ? +(earlyCspmSum / earlyCspmCount).toFixed(1) : null
  const avgLateCspm = lateCspmCount > 0 ? +(lateCspmSum / lateCspmCount).toFixed(1) : null

  const champStats = Object.values(champMap)
    .map(c => {
      const dec = c.wins + c.losses
      return {
        champion: c.champion,
        games: c.games,
        wins: c.wins,
        losses: c.losses,
        undecided: c.games - c.wins - c.losses,
        wr: dec > 0 ? Math.round((c.wins / dec) * 100) : null,
        avgK: +(c.kills / c.games).toFixed(1),
        avgD: +(c.deaths / c.games).toFixed(1),
        avgA: +(c.assists / c.games).toFixed(1),
      }
    })
    .sort((a, b) => b.games - a.games || (b.wr ?? 0) - (a.wr ?? 0))

  const sortedTags = Object.entries(deathTagCounts)
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count)

  // Recurring leaks, worst first. Each one is a card on the Trends tab (label, stat, sub, tip)
  // and a full sentence (text) for the AI's personal habit profile.
  const leaks = []
  // check(g): did this leak happen in game g? true / false, or null when g can't show it (e.g. ARAM for lane stats).
  // The newest game it applies to decides the card colour: repeated = yellow, clean = teal.
  const lastVerdict = (check) => {
    for (const g of games) { const v = check(g); if (v !== null && v !== undefined) return { v, g } }
    return null
  }
  const add = (severity, score, label, stat, sub, tip, text, check) => {
    const last = check ? lastVerdict(check) : null
    leaks.push({
      severity, score, label, stat, sub, tip, text,
      repeated: last ? last.v : null,
      lastGame: last ? { champion: last.g.champion || null, date: last.g.date || null } : null,
    })
  }
  const deathsOf = (g) => (Array.isArray(g.deathLog) ? g.deathLog : [])
  const srOnly = (fn) => (g) => (g.isARAM ? null : fn(g))
  const lost = (g) => (g.result === 'Lose' ? true : g.result === 'Win' ? false : null)
  // Position of each game in its play session (3h gaps split sessions), for the LONG SESSIONS check
  const sessionIdx = new Map()
  {
    const chrono = [...games].reverse()
    let prev = null, idx = 0
    for (const g of chrono) {
      const ms = new Date(g.date || 0).getTime()
      if (isNaN(ms)) continue
      idx = prev !== null && ms - prev <= 3 * 60 * 60 * 1000 ? idx + 1 : 1
      prev = ms
      sessionIdx.set(g, idx)
    }
  }

  if (srGamesWithTelemetry >= 2 && earlyDeathGames > 0) {
    const pct = Math.round((earlyDeathGames / srGamesWithTelemetry) * 100)
    if (pct >= 35 || totalEarlyDeaths >= 3) {
      add(pct >= 50 ? 'high' : 'med', pct, 'EARLY DEATHS (<4:00)', `${earlyDeathGames}/${srGamesWithTelemetry}`,
        `${totalEarlyDeaths} deaths in ${earlyDeathGames} of ${srGamesWithTelemetry} games`, 'Respect level-3 jungle ganks.',
        `Early deaths (<4:00) in ${earlyDeathGames}/${srGamesWithTelemetry} SR games (${totalEarlyDeaths} total) — respect level-3 jungle ganks.`,
      srOnly(g => (g.earlyDeaths != null ? g.earlyDeaths > 0 : deathsOf(g).length ? deathsOf(g).some(d => (d.time ?? 999) < 240) : ((g.deaths ?? 1) === 0 ? false : null))))
    }
  }
  if (avgGoldOnDeath !== null && avgGoldOnDeath >= 1050 && deathGoldCount >= 3) {
    add(avgGoldOnDeath >= 1350 ? 'high' : 'med', Math.round(avgGoldOnDeath / 20), 'GOLD ON DEATH', `${avgGoldOnDeath.toLocaleString('en-US')}g`,
      `${highGoldDeaths} deaths holding 1,200g+`, 'Base earlier and spend it.',
      `Averaging ${avgGoldOnDeath}g unspent on death (${highGoldDeaths} deaths holding 1,200g+) — look for earlier base resets.`,
      g => { const d = deathsOf(g).filter(x => typeof x.pocketGold === 'number'); return d.length ? d.some(x => x.pocketGold >= 1200) : ((g.deaths ?? 0) === 0 ? false : null) })
  }
  if (avgEarlyCspm !== null && avgLateCspm !== null && earlyCspmCount >= 2 && lateCspmCount >= 2) {
    const drop = +(avgEarlyCspm - avgLateCspm).toFixed(1)
    if (drop >= 1.2) {
      add(drop >= 2.0 ? 'high' : 'med', Math.round(drop * 25), 'CS DROP-OFF', `${avgEarlyCspm} → ${avgLateCspm}`,
        'CS/min, 0–15m vs 15m+', 'Catch side waves between fights.',
        `CS/min drops from ${avgEarlyCspm} (0–15m) to ${avgLateCspm} (15m+) — catch side waves between fights.`,
      srOnly(g => { const e = parseFloat(g.earlyCspm), l = parseFloat(g.lateCspm); return isNaN(e) || isNaN(l) || !g.position || g.position === 'UTILITY' || g.position === 'JUNGLE' ? null : e - l >= 1.2 }))
    }
  }
  if (preObjDeaths >= 3 && srGamesWithTelemetry >= 2) {
    const perGame = preObjDeaths / srGamesWithTelemetry
    add(perGame >= 1.5 ? 'high' : 'med', Math.round(perGame * 30), 'PRE-OBJECTIVE DEATHS', String(preObjDeaths),
      'in the 60s before a spawn', 'No face-checks before Dragon/Baron.',
      `${preObjDeaths} deaths in the 60s before an objective spawn — avoid face-checking or overextending right before Dragon/Baron.`,
      srOnly(g => (g.preObjDeaths != null ? g.preObjDeaths > 0 : deathsOf(g).length ? deathsOf(g).some(x => !!x.nearObj) : ((g.deaths ?? 1) === 0 ? false : null))))
  }
  const avgDeaths = srGames >= 3 ? +(srDeaths / srGames).toFixed(1) : null
  if (avgDeaths !== null && avgDeaths >= 6) {
    add(avgDeaths >= 8 ? 'high' : 'med', Math.round(avgDeaths * 8), 'DEATHS PER GAME', String(avgDeaths),
      `across ${srGames} SR games`, 'Aim for 5 or fewer: pick fights.',
      `Averaging ${avgDeaths} deaths per SR game over ${srGames} games — aim for 5 or fewer by picking fights more carefully.`,
      srOnly(g => (g.deaths == null ? null : g.deaths >= 6)))
  }
  const TAG_TIPS = {
    'Gank': 'Ward and track the enemy jungler.',
    'Greedy': 'Back off once the play is done.',
    'Bad Fight': 'Count numbers and cooldowns first.',
    'Caught': "Don't walk into fog alone.",
    'Outplayed': 'Respect their power spikes.',
  }
  if (taggedDeathsTotal >= 3 && sortedTags[0].count >= 2) {
    const top = sortedTags[0]
    const pct = Math.round((top.count / taggedDeathsTotal) * 100)
    add(pct >= 50 ? 'med' : 'info', pct, 'TOP DEATH CAUSE', `${pct}%`, `${top.count} of ${taggedDeathsTotal} deaths`,
      TAG_TIPS[top.tag] || 'Review these deaths in Post-Game.',
      `Top death cause: "${top.tag}" (${top.count}/${taggedDeathsTotal} deaths, ${pct}%).`,
      g => (deathsOf(g).some(d => d.tag) ? deathsOf(g).some(d => d.tag === top.tag) : null))
  }

  // Same window as every other Trends stat, so the "LAST N MATCHES" header is true here too.
  const sessionBreakdown = computeSessionBreakdown(games)
  const { block1to3: fresh, block4Plus: long, daytime: day, lateNight: night } = sessionBreakdown
  if (long.wr !== null && fresh.wr !== null && long.wins + long.losses >= 3 && fresh.wr - long.wr >= 10) {
    const gap = fresh.wr - long.wr
    add(gap >= 20 ? 'high' : 'med', gap * 2, 'LONG SESSIONS', `${long.wr}% WR`,
      `game 4+ vs ${fresh.wr}% in games 1–3`, 'Stop after 3 games or 2 losses.',
      `Win rate falls from ${fresh.wr}% in games 1–3 to ${long.wr}% from game 4 on — end sessions earlier.`,
      g => ((sessionIdx.get(g) ?? 0) >= 4 ? lost(g) : null))
  }
  if (night.wr !== null && day.wr !== null && night.wins + night.losses >= 3 && day.wr - night.wr >= 10) {
    const gap = day.wr - night.wr
    add(gap >= 20 ? 'high' : 'med', gap * 2, 'LATE NIGHT', `${night.wr}% WR`,
      `11PM–6AM vs ${day.wr}% daytime`, 'Play ranked earlier in the day.',
      `Win rate is ${night.wr}% late at night (11PM–6AM) vs ${day.wr}% in the daytime — queue ranked earlier.`,
      g => { const h = new Date(g.date || 0).getHours(); return (h >= 23 || h < 6) ? lost(g) : null })
  }
  const worstChamp = champStats
    .filter(c => c.games >= 3 && c.wr !== null && c.wr <= 35)
    .sort((a, b) => a.wr - b.wr || b.games - a.games)[0]
  if (worstChamp) {
    add(worstChamp.wr <= 20 ? 'high' : 'med', 100 - worstChamp.wr, 'STRUGGLING ON', `${worstChamp.wr}%`,
      `${worstChamp.wins}W–${worstChamp.losses}L on ${worstChamp.champion}`, 'Practice in normals or swap picks.',
      `${worstChamp.wins}W–${worstChamp.losses}L (${worstChamp.wr}%) on ${worstChamp.champion} recently — practice it in normals or pick something else in ranked.`,
      g => (g.champion === worstChamp.champion ? lost(g) : null))
  }

  // Words for the Trends tab: a row title, a one-sentence headline for when the leak is #1,
  // and (for win-rate splits) the two numbers and game-by-game results that prove it.
  const squares = (b) => [...Array(b.wins).fill('W'), ...Array(b.losses).fill('L')]
  const TAG_WORDS = {
    'Bad Fight': ['Taking bad fights', "fights you shouldn't have taken"],
    'Gank':      ['Getting ganked', 'ganks'],
    'Greedy':    ['Staying too long', 'staying in too long'],
    'Caught':    ['Getting caught out', 'getting caught out alone'],
    'Outplayed': ['Losing duels', 'losing straight duels'],
  }
  const topTag = sortedTags[0]
  const topPct = taggedDeathsTotal ? Math.round((topTag.count / taggedDeathsTotal) * 100) : 0
  const DESCRIBE = {
    'EARLY DEATHS (<4:00)': () => ({ key: 'early_deaths', title: 'Dying before 4:00',
      headline: `You die before 4:00 in ${earlyDeathGames} of ${srGamesWithTelemetry} games.` }),
    'GOLD ON DEATH': () => ({ key: 'pocket_gold', title: 'Dying with gold in your pocket',
      headline: `You die holding ${avgGoldOnDeath?.toLocaleString('en-US')} gold on average.` }),
    'CS DROP-OFF': () => ({ key: 'cs_dropoff', title: 'Farming drops after 15 minutes',
      headline: 'Your farming falls off once the laning phase ends.' }),
    'PRE-OBJECTIVE DEATHS': () => ({ key: 'pre_obj_deaths', title: 'Dying before objectives',
      headline: 'You keep dying right before Dragon and Baron spawn.' }),
    'DEATHS PER GAME': () => ({ key: 'deaths_per_game', title: 'Too many deaths',
      headline: `You're dying ${avgDeaths} times a game.` }),
    'TOP DEATH CAUSE': () => ({ key: 'death_cause', title: (TAG_WORDS[topTag.tag] || [`Dying to ${topTag.tag}`])[0],
      headline: `${topPct >= 50 ? 'More than half' : `${topPct}%`} of your deaths come from ${(TAG_WORDS[topTag.tag] || [, topTag.tag.toLowerCase()])[1]}.` }),
    'LONG SESSIONS': () => ({ key: 'long_sessions', title: 'Long sessions', scope: 'session',
      headline: `You win ${fresh.wr}% of your first three games. After that, ${long.wr < 40 ? 'you mostly lose' : `it drops to ${long.wr}%`}.`,
      compare: { a: fresh.wr, b: long.wr, aLabel: 'Games 1–3', bLabel: 'Game 4+', aGames: squares(fresh), bGames: squares(long) } }),
    'LATE NIGHT': () => ({ key: 'late_night', title: 'Late-night games',
      headline: `You win ${day.wr}% in the daytime and ${night.wr}% after 11 PM.`,
      compare: { a: day.wr, b: night.wr, aLabel: 'Daytime', bLabel: 'Late night', aGames: squares(day), bGames: squares(night) } }),
    'STRUGGLING ON': () => ({ key: 'struggling_champ', title: `Struggling on ${worstChamp.champion}`, champion: worstChamp.champion,
      headline: `${worstChamp.champion} isn't working right now: ${worstChamp.wins}W–${worstChamp.losses}L.` }),
  }
  for (const l of leaks) Object.assign(l, DESCRIBE[l.label]?.() || { key: l.label, title: l.label, headline: l.text })

  const SEV_RANK = { high: 0, med: 1, info: 2 }
  const topLeaks = leaks
    .sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || b.score - a.score)
    .slice(0, 5)
    .map(({ score, ...l }) => l)

  const result = {
    sampleSize: games.length,
    srGamesWithTelemetry,
    wins,
    losses,
    undecided: games.length - wins - losses,   // remakes or games with no saved result
    winRate,
    earlyDeathGames,
    totalEarlyDeaths,
    preObjDeaths,
    avgGoldOnDeath,
    highGoldDeaths,
    deathGoldCount,
    avgEarlyCspm,
    avgLateCspm,
    deathTags: sortedTags,
    taggedDeathsTotal,
    deathPhases,
    hardMatchups: computePersonalBans(battleLog, history, limit).slice(0, 3),
    champStats,
    topLeaks,
    sessionBreakdown,
  }
  result.activeDrill = selectActiveHabitDrillFromTrends(result)
  return result
}

function selectActiveHabitDrillFromTrends(t) {
  if (!t || t.srGamesWithTelemetry < 2) {
    return {
      id: 'clean_deaths',
      title: 'Keep deaths ≤ 4',
      detail: 'Focus on clean resets and high-percentage fights',
    }
  }
  if (t.earlyDeathGames >= 2 || t.totalEarlyDeaths >= 3) {
    return {
      id: 'early_deaths',
      title: '0 deaths before 4:00',
      detail: `Died pre-4:00 in ${t.earlyDeathGames}/${t.srGamesWithTelemetry} SR games — respect level-3 ganks`,
    }
  }
  if (t.avgGoldOnDeath !== null && t.avgGoldOnDeath >= 1050 && t.deathGoldCount >= 3) {
    return {
      id: 'pocket_gold',
      title: 'Avg gold on death < 1,000g',
      detail: `Currently averaging ${t.avgGoldOnDeath}g unspent on death — reset on clean waves`,
    }
  }
  if (t.avgEarlyCspm !== null && t.avgLateCspm !== null && (t.avgEarlyCspm - t.avgLateCspm) >= 1.2) {
    return {
      id: 'cs_dropoff',
      title: 'Keep 15m+ CS drop < 1.2/min',
      detail: `Recent drop: ${t.avgEarlyCspm} → ${t.avgLateCspm} CS/min — catch side waves mid-game`,
    }
  }
  if (t.preObjDeaths >= 3) {
    return {
      id: 'pre_obj_deaths',
      title: '0 deaths near objectives',
      detail: `${t.preObjDeaths} deaths in the 60s before spawns — avoid face-checking before Dragon/Baron`,
    }
  }
  return {
    id: 'clean_deaths',
    title: 'Keep deaths ≤ 4',
    detail: 'No glaring leak right now — stay disciplined and protect bounties',
  }
}

function selectActiveHabitDrill(battleLog = [], history = []) {
  return computeHabitTrends(battleLog, history, 15).activeDrill
}

function evaluateHabitDrill(drill, matchData) {
  if (!drill || !matchData) return null
  if (matchData.isARAM && drill.id !== 'clean_deaths') {
    return { id: drill.id, title: drill.title, status: 'na', actualText: 'ARAM match (SR drill paused)' }
  }
  if (drill.id === 'early_deaths') {
    const ed = matchData.earlyDeaths ?? 0
    return {
      id: drill.id,
      title: drill.title,
      status: ed === 0 ? 'pass' : 'fail',
      actualText: ed === 0 ? '0 deaths before 4:00' : `${ed} death${ed > 1 ? 's' : ''} before 4:00`,
    }
  }
  if (drill.id === 'pocket_gold') {
    const avg = matchData.avgGoldOnDeath
    const passed = avg == null || avg < 1000
    return {
      id: drill.id,
      title: drill.title,
      status: passed ? 'pass' : 'fail',
      actualText: avg == null ? '0 deaths (clean!)' : `Avg ${avg.toLocaleString()}g unspent on death`,
    }
  }
  if (drill.id === 'cs_dropoff') {
    const e = parseFloat(matchData.earlyCspm)
    const l = parseFloat(matchData.lateCspm)
    if (isNaN(e) || isNaN(l)) {
      return { id: drill.id, title: drill.title, status: 'na', actualText: 'Game ended before 18m CS split' }
    }
    const drop = +(e - l).toFixed(1)
    return {
      id: drill.id,
      title: drill.title,
      status: drop < 1.2 ? 'pass' : 'fail',
      actualText: `${e} → ${l} CS/min (${drop >= 0 ? '-' : '+'}${Math.abs(drop)})`,
    }
  }
  if (drill.id === 'pre_obj_deaths') {
    const pod = matchData.preObjDeaths ?? 0
    return {
      id: drill.id,
      title: drill.title,
      status: pod === 0 ? 'pass' : 'fail',
      actualText: pod === 0 ? '0 pre-objective deaths' : `${pod} death${pod > 1 ? 's' : ''} in the 60s before an objective`,
    }
  }
  const deaths = matchData.deaths ?? 0
  return {
    id: 'clean_deaths',
    title: drill.title,
    status: deaths <= 4 ? 'pass' : 'fail',
    actualText: `${deaths} total death${deaths === 1 ? '' : 's'}`,
  }
}

function computeSessionBreakdown(gamesNewestFirst = []) {
  const mkBucket = () => ({ games: 0, wins: 0, losses: 0, wr: null })
  const block1to3 = mkBucket()
  const block4Plus = mkBucket()
  const daytime = mkBucket()
  const lateNight = mkBucket()

  if (!gamesNewestFirst.length) return { block1to3, block4Plus, daytime, lateNight }

  const SESSION_GAP_MS = 3 * 60 * 60 * 1000
  const chrono = [...gamesNewestFirst].reverse()
  let prevMs = null
  let idxInSession = 0

  const add = (bucket, res) => {
    bucket.games++
    if (res === 'Win') bucket.wins++
    else if (res === 'Lose') bucket.losses++
  }

  for (const g of chrono) {
    const ms = new Date(g.date || 0).getTime()
    if (isNaN(ms)) continue
    if (prevMs !== null && ms - prevMs <= SESSION_GAP_MS) {
      idxInSession++
    } else {
      idxInSession = 1
    }
    prevMs = ms

    add(idxInSession <= 3 ? block1to3 : block4Plus, g.result)
    const hr = new Date(ms).getHours()
    add((hr >= 23 || hr < 6) ? lateNight : daytime, g.result)
  }

  for (const b of [block1to3, block4Plus, daytime, lateNight]) {
    const dec = b.wins + b.losses
    b.wr = dec > 0 ? Math.round((b.wins / dec) * 100) : null
  }
  return { block1to3, block4Plus, daytime, lateNight }
}

// Identify top enemy champions the player struggles against most (losses + deaths)
function computePersonalBans(battleLog = [], history = [], limit = 30) {
  const games = mergeMatchLogs(battleLog, history).slice(0, limit)
  const map = {}

  const ensure = (champ) => {
    if (!champ || champ === '?' || champ === 'Unknown') return null
    if (!map[champ]) map[champ] = { champion: champ, games: 0, wins: 0, losses: 0, deathsTo: 0 }
    return map[champ]
  }

  for (const g of games) {
    if (g.isARAM) continue
    const seenInGame = new Set()
    if (Array.isArray(g.enemyTeam)) {
      for (const raw of g.enemyTeam) {
        const name = String(raw || '').split('(')[0].trim()
        if (!name || seenInGame.has(name.toLowerCase())) continue
        seenInGame.add(name.toLowerCase())
        const entry = ensure(name)
        if (!entry) continue
        entry.games++
        if (g.result === 'Win') entry.wins++
        else if (g.result === 'Lose') entry.losses++
      }
    }
    if (Array.isArray(g.deathLog)) {
      for (const d of g.deathLog) {
        const killer = String(d?.killer || '').trim()
        const entry = ensure(killer)
        if (entry) entry.deathsTo++
      }
    }
  }

  return Object.values(map)
    .filter(e => e.losses >= 2 || (e.games >= 2 && e.deathsTo >= 5))
    .filter(e => e.losses > e.wins || e.deathsTo >= 5)
    .map(e => ({
      ...e,
      painScore: e.losses * 3 - e.wins * 1.5 + e.deathsTo * 0.6,
    }))
    .sort((a, b) => b.painScore - a.painScore || b.losses - a.losses)
    .slice(0, 4)
}

function buildPersonalHabitPrompt(battleLog = [], history = [], currentChampion = null) {
  const trends = computeHabitTrends(battleLog, history, 15)
  if (trends.sampleSize < 2) return ''

  const parts = []
  if (trends.topLeaks.length) {
    parts.push(...trends.topLeaks.slice(0, 2).map(l => l.text))
  }
  if (currentChampion) {
    const cs = trends.champStats.find(c => c.champion.toLowerCase() === currentChampion.toLowerCase())
    if (cs && cs.games >= 2) {
      parts.push(`Recent record on ${cs.champion}: ${cs.wins}W-${cs.losses}L (${cs.avgK}/${cs.avgD}/${cs.avgA} avg KDA).`)
    }
  }
  if (!parts.length) return ''
  return `Player Habit Profile (last ${trends.sampleSize} games): ${parts.join(' ')}`
}

// Compute current play-session stats + stat-based tilt detection
function computeSessionGuard(history = [], nowMs = Date.now(), battleLog = []) {
  const safe = mergeMatchLogs(battleLog, history)
  if (!safe.length) {
    return { active: false, gamesPlayed: 0, wins: 0, losses: 0, lossStreak: 0, winStreak: 0, tiltLevel: 'none', label: '', tip: '', activeDrill: selectActiveHabitDrill(battleLog, history) }
  }

  const sorted = [...safe].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
  const SESSION_GAP_MS = 3 * 60 * 60 * 1000 // 3 hours

  const activeDrill = selectActiveHabitDrill(battleLog, history)
  const latestMs = new Date(sorted[0].date || 0).getTime()
  if (isNaN(latestMs) || nowMs - latestMs > SESSION_GAP_MS) {
    return { active: false, gamesPlayed: 0, wins: 0, losses: 0, lossStreak: 0, winStreak: 0, tiltLevel: 'none', label: '', tip: '', activeDrill }
  }

  const sessionGames = [sorted[0]]
  for (let i = 1; i < sorted.length; i++) {
    const prevMs = new Date(sorted[i - 1].date || 0).getTime()
    const curMs = new Date(sorted[i].date || 0).getTime()
    if (isNaN(curMs) || prevMs - curMs > SESSION_GAP_MS) break
    sessionGames.push(sorted[i])
  }

  let wins = 0, losses = 0
  for (const g of sessionGames) {
    if (g.result === 'Win') wins++
    else if (g.result === 'Lose') losses++
  }

  let lossStreak = 0
  for (const g of sessionGames) {
    if (g.result === 'Lose') lossStreak++
    else if (g.result === 'Win') break
  }

  let winStreak = 0
  for (const g of sessionGames) {
    if (g.result === 'Win') winStreak++
    else if (g.result === 'Lose') break
  }

  // Stat-based fatigue / tilt check: compare last 2 session games vs personal 15-game baseline
  let statTiltTip = ''
  const baselinePool = sorted.slice(0, 15)
  if (sessionGames.length >= 2 && baselinePool.length >= 4) {
    const dpmOf = g => (g.gameTime > 300 ? (g.deaths ?? 0) / (g.gameTime / 60) : null)
    const baseDpms = baselinePool.map(dpmOf).filter(v => v !== null)
    const sessDpms = sessionGames.slice(0, 2).map(dpmOf).filter(v => v !== null)
    if (baseDpms.length >= 4 && sessDpms.length === 2) {
      const baseAvg = baseDpms.reduce((a, b) => a + b, 0) / baseDpms.length
      const sessAvg = (sessDpms[0] + sessDpms[1]) / 2
      if (baseAvg > 0.05 && sessAvg >= baseAvg * 1.4 && sessAvg >= 0.22) {
        const pct = Math.round(((sessAvg / baseAvg) - 1) * 100)
        statTiltTip = `Deaths spiking (+${pct}% vs avg) — take a 5m reset`
      }
    }
    if (!statTiltTip) {
      const cspmOf = g => (!g.isARAM && g.position !== 'UTILITY' && g.position !== 'JUNGLE' && g.gameTime > 300)
        ? (g.cspm != null ? parseFloat(g.cspm) : (g.cs ?? 0) / (g.gameTime / 60))
        : null
      const baseCs = baselinePool.map(cspmOf).filter(v => v !== null && !isNaN(v))
      const sessCs = sessionGames.slice(0, 2).map(cspmOf).filter(v => v !== null && !isNaN(v))
      if (baseCs.length >= 4 && sessCs.length === 2) {
        const baseAvg = baseCs.reduce((a, b) => a + b, 0) / baseCs.length
        const sessAvg = (sessCs[0] + sessCs[1]) / 2
        const drop = +(baseAvg - sessAvg).toFixed(1)
        if (drop >= 1.5) {
          statTiltTip = `CS/min down ${drop} vs your avg — fatigue check`
        }
      }
    }
  }

  const gamesPlayed = sessionGames.length
  const minutesSinceLast = Math.max(0, Math.round((nowMs - latestMs) / 60000))
  const blockPos = ((gamesPlayed - 1) % 3) + 1

  let tiltLevel = 'none'
  let tip = ''

  if (lossStreak >= 3) {
    tiltLevel = 'warning'
    tip = `${lossStreak}L streak — stop ranked or take a 15m reset`
  } else if (lossStreak === 2) {
    tiltLevel = 'warning'
    tip = minutesSinceLast < 5
      ? '2L streak — take a 5m breather before re-queueing'
      : '2L streak — reset focus before next match'
  } else if (statTiltTip) {
    tiltLevel = 'warning'
    tip = statTiltTip
  } else if (gamesPlayed >= 3 && gamesPlayed % 3 === 0) {
    tiltLevel = 'caution'
    tip = `Block of 3 done (${wins}W-${losses}L) — short break recommended`
  } else if (winStreak >= 3) {
    tiltLevel = 'hot'
    tip = `${winStreak}W streak — stay disciplined, don't autopilot`
  }

  const label = `Session: ${wins}W-${losses}L · Block ${blockPos}/3`
  return {
    active: true,
    gamesPlayed,
    wins,
    losses,
    lossStreak,
    winStreak,
    minutesSinceLast,
    tiltLevel,
    label,
    tip,
    activeDrill,
  }
}

// Auto-detect up to 5 comfort champions per role from local match history,
// supplemented by LCU Champion Mastery for cold-start roles.
function computeAutoChampPools(battleLog = [], history = [], masteryChamps = [], excludedPools = {}) {
  const all = mergeMatchLogs(battleLog, history).slice(0, 40)
  const roles = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']
  const byRole = {}
  const overall = {}

  const addEntry = (map, champ, res) => {
    if (!champ || champ === '?' || champ === 'Unknown') return
    if (!map[champ]) map[champ] = { champion: champ, games: 0, wins: 0, losses: 0 }
    map[champ].games++
    if (res === 'Win') map[champ].wins++
    else if (res === 'Lose') map[champ].losses++
  }

  for (const g of all) {
    if (g.isARAM) continue
    addEntry(overall, g.champion, g.result)
    const pos = String(g.position || '').toUpperCase()
    if (roles.includes(pos)) {
      if (!byRole[pos]) byRole[pos] = {}
      addEntry(byRole[pos], g.champion, g.result)
    }
  }

  const rankEntries = (map, excludedSet) => {
    return Object.values(map)
      .filter(c => !excludedSet.has(c.champion.toLowerCase()))
      // Skip clear slump picks (0W-3L or worse)
      .filter(c => !(c.games >= 3 && c.wins === 0 && c.losses >= 3))
      .map(c => ({
        ...c,
        score: c.games * 2 + c.wins - c.losses * 0.75,
      }))
      .sort((a, b) => b.score - a.score || b.games - a.games)
      .map(c => c.champion)
  }

  const safeMastery = Array.isArray(masteryChamps) ? masteryChamps.filter(Boolean) : []
  const result = {}

  const fillPool = (key, roleMap) => {
    const excluded = new Set(
      (Array.isArray(excludedPools?.[key]) ? excludedPools[key] : []).map(s => String(s).toLowerCase())
    )
    const picked = []
    const seen = new Set()
    const pushIfValid = (name) => {
      if (!name) return
      const lo = name.toLowerCase()
      if (seen.has(lo) || excluded.has(lo) || picked.length >= 5) return
      seen.add(lo)
      picked.push(name)
    }

    // 1. Role-specific match history first
    for (const c of rankEntries(roleMap || {}, excluded)) pushIfValid(c)
    // 2. If fewer than 3 champions in this role, supplement from LCU Champion Mastery
    if (picked.length < 3) {
      for (const c of safeMastery) {
        pushIfValid(c)
        if (picked.length >= 4) break
      }
    }
    // 3. Final fallback: overall non-ARAM match history if mastery wasn't available
    if (picked.length < 3) {
      for (const c of rankEntries(overall, excluded)) {
        pushIfValid(c)
        if (picked.length >= 4) break
      }
    }
    result[key] = picked
  }

  for (const r of roles) fillPool(r, byRole[r])
  fillPool('ALL', overall)
  return result
}

const ROLE_LABELS = { TOP: 'Top', JUNGLE: 'JG', MIDDLE: 'Mid', BOTTOM: 'Bot', UTILITY: 'Sup' }
const normChamp = (name) => String(name || '').toLowerCase().replace(/[^a-z]/g, '')

function clipText(s, max = 140) {
  if (typeof s !== 'string') return ''
  const t = s.replace(/\*\*?|__|`|#+\s/g, '').replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t
}

// Deterministic fingerprint of the matches inside the Trends window so cached AI recommendations
// stay fresh without re-querying on every window open.
function trendsFingerprint(battleLog = [], history = [], limit = 20) {
  const games = mergeMatchLogs(battleLog, history).slice(0, limit)
  let wins = 0, losses = 0
  for (const g of games) {
    if (g.result === 'Win') wins++
    else if (g.result === 'Lose') losses++
  }
  const tag = limit === Infinity ? 'all' : String(limit)
  return `${tag}|${games.length}|${games[0]?.date || ''}|${games[games.length - 1]?.date || ''}|${wins}-${losses}`
}

// Build a focused AI prompt studying the player's habit trends, strengths, weaknesses, and champion pool
// to recommend fresh champions that fit their playstyle and cover recurring leaks.
// opts: { count = 3, extraExclude = [] } — use count=1 for single-card session swaps.
function buildChampionFitRequest(battleLog = [], history = [], limit = 20, masteryChamps = [], opts = {}) {
  const games = mergeMatchLogs(battleLog, history).slice(0, limit)
  if (games.length < 3) return null

  const count = opts.count === 1 ? 1 : 3
  const extraExclude = Array.isArray(opts.extraExclude) ? opts.extraExclude.filter(Boolean) : []
  const trends = computeHabitTrends(battleLog, history, limit)
  const roleCounts = {}
  const champDetail = {}

  for (const g of games) {
    const pos = String(g.position || '').toUpperCase()
    if (!g.isARAM && ROLE_LABELS[pos]) roleCounts[pos] = (roleCounts[pos] || 0) + 1

    const champ = g.champion || 'Unknown'
    if (!champDetail[champ]) {
      champDetail[champ] = { roles: {}, cspmSum: 0, cspmCount: 0 }
    }
    if (!g.isARAM && ROLE_LABELS[pos]) {
      champDetail[champ].roles[pos] = (champDetail[champ].roles[pos] || 0) + 1
    }
    const cspm = g.cspm != null ? parseFloat(g.cspm) : (g.cs != null && g.gameTime > 300 ? g.cs / (g.gameTime / 60) : NaN)
    if (!g.isARAM && !isNaN(cspm) && cspm > 0) {
      champDetail[champ].cspmSum += cspm
      champDetail[champ].cspmCount++
    }
  }

  const sortedRoles = Object.entries(roleCounts).sort((a, b) => b[1] - a[1])
  const primaryRole = sortedRoles[0] ? ROLE_LABELS[sortedRoles[0][0]] : 'Flex'
  const roleSummary = sortedRoles.length
    ? sortedRoles.map(([r, n]) => `${ROLE_LABELS[r]} ${n}`).join(', ')
    : 'Mostly ARAM / unrecorded positions'

  const poolLines = (trends.champStats || []).slice(0, 10).map(c => {
    const d = champDetail[c.champion] || { roles: {}, cspmSum: 0, cspmCount: 0 }
    const topPos = Object.entries(d.roles).sort((a, b) => b[1] - a[1])[0]?.[0]
    const posStr = topPos ? ` (${ROLE_LABELS[topPos]})` : ''
    const wrStr = c.wr != null ? `${c.wr}% WR` : 'no result'
    const csStr = d.cspmCount > 0 ? `, ${(d.cspmSum / d.cspmCount).toFixed(1)} cs/m` : ''
    return `- ${c.champion}${posStr}: ${c.games}g (${c.wins}W-${c.losses}L, ${wrStr}), ${c.avgK}/${c.avgD}/${c.avgA} KDA${csStr}`
  })

  // Exclude champions already heavily in the player's current rotation + any session-skipped / currently shown picks.
  const excludedChamps = []
  const seenExcl = new Set()
  const addExcl = (name) => {
    const k = normChamp(name)
    if (!k || seenExcl.has(k)) return
    seenExcl.add(k)
    excludedChamps.push(name)
  }
  const heavy = (trends.champStats || []).filter(c => c.games >= 3).map(c => c.champion)
  for (const c of (heavy.length ? heavy : (trends.champStats || []).slice(0, 2).map(c => c.champion))) addExcl(c)
  for (const c of extraExclude) addExcl(c)

  const leakLines = (trends.topLeaks || []).map(l => `- ${l.text}`)
  const tagLines = (trends.deathTags || [])
    .filter(x => x.count > 0)
    .map(x => `${x.tag} ${Math.round((x.count / Math.max(1, trends.taggedDeathsTotal)) * 100)}% (${x.count})`)
  const bans = computePersonalBans(battleLog, history, Math.max(20, limit === Infinity ? 100 : limit))

  const statsParts = []
  statsParts.push(`Record: ${trends.wins}W-${trends.losses}L${trends.winRate != null ? ` (${trends.winRate}% WR)` : ''} over ${trends.sampleSize} matches`)
  if (trends.avgEarlyCspm != null && trends.avgLateCspm != null) {
    statsParts.push(`CS/min: ${trends.avgEarlyCspm} (0-15m) -> ${trends.avgLateCspm} (15m+)`)
  }
  if (trends.avgGoldOnDeath != null) {
    statsParts.push(`Avg unspent gold on death: ${trends.avgGoldOnDeath}g`)
  }
  if (trends.srGamesWithTelemetry > 0) {
    statsParts.push(`Early deaths (<4m): ${trends.totalEarlyDeaths} in ${trends.earlyDeathGames}/${trends.srGamesWithTelemetry} SR games; pre-objective deaths: ${trends.preObjDeaths}`)
  }

  const userLines = [
    `PLAYER PROFILE (${limit === Infinity ? `all ${trends.sampleSize}` : `last ${trends.sampleSize}`} matches):`,
    statsParts.join(' | '),
    `Roles played: ${roleSummary}`,
    '',
    'CHAMPION POOL & PERFORMANCE:',
    ...poolLines,
    '',
    'RECURRING HABITS / LEAKS:',
    ...(leakLines.length ? leakLines : ['- No major recurring telemetry leaks flagged yet.']),
  ]
  if (tagLines.length) userLines.push(`Death causes (${trends.taggedDeathsTotal} tagged): ${tagLines.join(', ')}`)
  if (bans.length) userLines.push(`Struggles into enemies: ${bans.map(b => `${b.champion} (${b.wins}W-${b.losses}L)`).join(', ')}`)
  if (Array.isArray(masteryChamps) && masteryChamps.length) {
    userLines.push(`Historical mastery (for playstyle context): ${masteryChamps.slice(0, 6).join(', ')}`)
  }
  if (excludedChamps.length) {
    userLines.push(`Already in rotation or skipped (do NOT recommend these): ${excludedChamps.join(', ')}`)
  }
  userLines.push(
    '',
    count === 1
      ? 'Recommend 1 fresh League of Legends champion for their pool that is NOT in the excluded list above.'
      : 'Study what this player is good at, what habits hold them back, and recommend 3 League of Legends champions to add to their pool.'
  )

  const systemText = count === 1 ? [
    'You are a League of Legends coach recommending 1 replacement champion based on a player\'s match history, habits, and champion pool.',
    'Return ONLY a valid JSON object with this exact shape (no markdown, no code fences, no extra prose):',
    '{"picks":[{"champion":"...","role":"Top|JG|Mid|Bot|Sup","tag":"...","reason":"..."}]}',
    'Rules:',
    '- "picks": exactly 1 real League of Legends champion suited to their primary role(s).',
    '- NEVER recommend any champion listed under "Already in rotation or skipped".',
    '- "tag": 2-3 words (e.g. "Covers leak", "Safer range", "Fits style", "Easy side-farm").',
    '- "reason": 1 concise sentence (max 130 chars) connecting their existing champions AND a specific habit/leak to why this pick fits.',
    '- Plain text inside JSON strings: no asterisks, no markdown, no hype.',
  ].join('\n') : [
    'You are a League of Legends coach analyzing a player\'s match history, habits, and champion pool.',
    'Return ONLY a valid JSON object with this exact shape (no markdown, no code fences, no extra prose):',
    '{"strength":"...","weakness":"...","picks":[{"champion":"...","role":"Top|JG|Mid|Bot|Sup","tag":"...","reason":"..."}]}',
    'Rules:',
    '- "strength": 1 plain sentence (max 115 chars) naming what their champions and stats show they do well.',
    '- "weakness": 1 plain sentence (max 115 chars) naming the main habit or leak holding them back.',
    '- "picks": exactly 3 real League of Legends champions suited to their primary role(s).',
    '- NEVER recommend any champion listed under "Already in rotation or skipped".',
    '- Each pick "tag" is 2-3 words (e.g. "Covers leak", "Safer range", "Fits style", "Easy side-farm").',
    '- Each pick "reason" is 1 concise sentence (max 130 chars) connecting their existing champions AND a specific habit/leak to why this pick fits.',
    '- Plain text inside JSON strings: no asterisks, no markdown, no hype.',
  ].join('\n')

  return {
    systemText,
    userText: userLines.join('\n'),
    maxTokens: count === 1 ? 180 : 450,
    meta: {
      sampleSize: trends.sampleSize,
      primaryRole,
      excludedChamps,
      fingerprint: trendsFingerprint(battleLog, history, limit),
    },
  }
}

// Parse and sanitize the JSON returned by the AI champion-fit coach.
// Optional validByNorm: { [normName]: OfficialDisplayName } to normalize spellings and drop hallucinated names.
function parseChampionFitReply(raw, validByNorm = null, excludedChamps = [], maxPicks = 3) {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const stripped = raw.replace(/```json\s*|```/gi, '').trim()
  const start = stripped.indexOf('{')
  const end = stripped.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  let parsed
  try {
    parsed = JSON.parse(stripped.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1'))
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null

  const hasCatalog = !!(validByNorm && Object.keys(validByNorm).length > 0)
  const excludedSet = new Set((excludedChamps || []).map(normChamp).filter(Boolean))
  const seen = new Set()
  const picks = []

  for (const item of Array.isArray(parsed.picks) ? parsed.picks : []) {
    if (!item || typeof item !== 'object') continue
    const rawName = clipText(item.champion, 36)
    const key = normChamp(rawName)
    if (!key || seen.has(key) || excludedSet.has(key)) continue
    let champion = rawName
    if (hasCatalog) {
      if (!validByNorm[key]) continue
      champion = validByNorm[key]
    }
    const reason = clipText(item.reason, 150)
    if (!reason) continue
    const rawRole = clipText(item.role, 12)
    const role = ROLE_LABELS[rawRole.toUpperCase()] || rawRole || ''
    const tag = clipText(item.tag, 26)
    seen.add(key)
    picks.push({ champion, role, tag, reason })
    if (picks.length >= maxPicks) break
  }

  if (!picks.length) return null
  return {
    strength: clipText(parsed.strength, 140),
    weakness: clipText(parsed.weakness, 140),
    picks,
  }
}

module.exports = {
  DEATH_TAGS,
  mergeMatchLogs,
  computeHabitTrends,
  buildPersonalHabitPrompt,
  computeSessionGuard,
  computeAutoChampPools,
  selectActiveHabitDrill,
  evaluateHabitDrill,
  computePersonalBans,
  trendsFingerprint,
  buildChampionFitRequest,
  parseChampionFitReply,
}
