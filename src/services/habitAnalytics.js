// Cross-game habit analytics, session/tilt guardrails, and personalized AI profile builder.
// Works 100% from local battle-log.json + session-history.json — no external API key required.

const DEATH_TAGS = ['Gank', 'Greedy', 'Bad Fight', 'Caught', 'Outplayed']

function mergeMatchLogs(battleLog = [], history = []) {
  const safeBL = Array.isArray(battleLog) ? battleLog : []
  const safeHist = Array.isArray(history) ? history : []

  const usedBL = new Set()
  const merged = safeHist.map(h => {
    const hDate = new Date(h.date).getTime()
    let idx = -1
    if (h.matchId) {
      idx = safeBL.findIndex((b, i) => !usedBL.has(i) && b.matchId && b.matchId === h.matchId)
    }
    if (idx === -1 && !isNaN(hDate)) {
      idx = safeBL.findIndex((b, i) => !usedBL.has(i) && Math.abs(new Date(b.date).getTime() - hDate) < 180000)
    }
    if (idx !== -1) {
      usedBL.add(idx)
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

  // Generate up to 3 actionable recurring leak insights
  const topLeaks = []
  if (srGamesWithTelemetry >= 2 && earlyDeathGames > 0) {
    const pct = Math.round((earlyDeathGames / srGamesWithTelemetry) * 100)
    if (pct >= 35 || totalEarlyDeaths >= 3) {
      topLeaks.push({
        severity: pct >= 50 ? 'high' : 'med',
        text: `Early deaths (<4:00) in ${earlyDeathGames}/${srGamesWithTelemetry} SR games (${totalEarlyDeaths} total) — respect level-3 jungle ganks.`,
      })
    }
  }
  if (avgGoldOnDeath !== null && avgGoldOnDeath >= 1050 && deathGoldCount >= 3) {
    topLeaks.push({
      severity: avgGoldOnDeath >= 1350 ? 'high' : 'med',
      text: `Averaging ${avgGoldOnDeath}g unspent on death (${highGoldDeaths} deaths holding 1,200g+) — look for earlier base resets.`,
    })
  }
  if (avgEarlyCspm !== null && avgLateCspm !== null && earlyCspmCount >= 2 && lateCspmCount >= 2) {
    const drop = +(avgEarlyCspm - avgLateCspm).toFixed(1)
    if (drop >= 1.2) {
      topLeaks.push({
        severity: drop >= 2.0 ? 'high' : 'med',
        text: `CS/min drops from ${avgEarlyCspm} (0–15m) to ${avgLateCspm} (15m+) — catch side waves between fights.`,
      })
    }
  }
  if (preObjDeaths >= 3 && srGamesWithTelemetry >= 2) {
    topLeaks.push({
      severity: 'med',
      text: `${preObjDeaths} deaths within 60s of an objective spawn — avoid face-checking or overextending right before Dragon/Baron.`,
    })
  }
  if (taggedDeathsTotal >= 3 && sortedTags[0].count >= 2) {
    const top = sortedTags[0]
    const pct = Math.round((top.count / taggedDeathsTotal) * 100)
    topLeaks.push({
      severity: 'info',
      text: `Top self-tagged death cause: "${top.tag}" (${top.count}/${taggedDeathsTotal} tagged deaths, ${pct}%).`,
    })
  }

  return {
    sampleSize: games.length,
    srGamesWithTelemetry,
    wins,
    losses,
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
    champStats,
    topLeaks: topLeaks.slice(0, 3),
  }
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

// Compute current play-session stats (games separated by <= 3 hours, latest within 3 hours)
function computeSessionGuard(history = [], nowMs = Date.now()) {
  const safe = Array.isArray(history) ? history : []
  if (!safe.length) {
    return { active: false, gamesPlayed: 0, wins: 0, losses: 0, lossStreak: 0, winStreak: 0, tiltLevel: 'none', label: '', tip: '' }
  }

  const sorted = [...safe].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
  const SESSION_GAP_MS = 3 * 60 * 60 * 1000 // 3 hours

  const latestMs = new Date(sorted[0].date || 0).getTime()
  if (isNaN(latestMs) || nowMs - latestMs > SESSION_GAP_MS) {
    return { active: false, gamesPlayed: 0, wins: 0, losses: 0, lossStreak: 0, winStreak: 0, tiltLevel: 'none', label: '', tip: '' }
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

module.exports = {
  DEATH_TAGS,
  mergeMatchLogs,
  computeHabitTrends,
  buildPersonalHabitPrompt,
  computeSessionGuard,
  computeAutoChampPools,
}
