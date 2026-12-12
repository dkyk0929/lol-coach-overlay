let activeTab = 'matches'
let latestPayload = { battleLog: [], history: [], trends: null, champRecs: null, hasAiKey: false, trendsFingerprint: '', skippedCount: 0 }
let recsLoading = false
let recsError = null
const swappingSlots = new Map()   // slot index -> champion name being swapped out

document.getElementById('btn-close').addEventListener('click', () => window.battleLog.close())

document.getElementById('btn-clear-all').addEventListener('click', async () => {
  if (!confirm('Delete all battle log entries?')) return
  await window.battleLog.clearAll()
})

function requestTrendsFit() {
  if (activeTab !== 'trends') return
  requestAnimationFrame(() => {
    const header = document.getElementById('header')
    const board = document.querySelector('#trends-view .v-board')
    if (!board) return
    const h = (header?.offsetHeight || 42) + board.scrollHeight + 10
    window.battleLog.fitHeight?.(h)
  })
}
document.fonts?.ready?.then(() => requestTrendsFit())

function selectTab(tab) {
  activeTab = tab
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab))
  document.getElementById('log-list').classList.toggle('hidden', activeTab !== 'matches')
  document.getElementById('trends-view').classList.toggle('hidden', activeTab !== 'trends')
  if (activeTab === 'trends') requestTrendsFit()
}
document.getElementById('tab-bar').addEventListener('click', (e) => {
  const btn = e.target.closest('.tab-btn')
  if (btn) selectTab(btn.dataset.tab)
})
window.battleLog.onTab?.((tab) => selectTab(tab))

window.battleLog.onData((payload) => {
  latestPayload = payload || { battleLog: [], history: [], trends: null }
  renderMatches(latestPayload.battleLog, latestPayload.history)
  renderTrends(latestPayload.trends)
})

// Use event delegation for delete buttons and expand clicks
document.getElementById('log-list').addEventListener('click', async (e) => {
  const delBtn = e.target.closest('.btn-delete')
  if (delBtn) {
    e.stopPropagation()
    await window.battleLog.deleteEntry(delBtn.dataset.date)
    return
  }
  const entry = e.target.closest('.log-entry.has-analysis')
  if (entry) entry.classList.toggle('expanded')
})

function escapeHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function isGhostEntry(e) {
  return !e || (!e.champion && !(e.gameTime > 60))
}

function mergeEntries(battleLog = [], history = []) {
  const cleanBL = (battleLog || []).filter(e => !isGhostEntry(e))
  const cleanHist = (history || []).filter(e => !isGhostEntry(e))
  const usedBL = new Set()
  const matchedIdx = new Array(cleanHist.length).fill(-1)

  for (let hi = 0; hi < cleanHist.length; hi++) {
    const h = cleanHist[hi]
    if (!h.matchId) continue
    const idx = cleanBL.findIndex((b, bi) => !usedBL.has(bi) && b.matchId && b.matchId === h.matchId)
    if (idx !== -1) {
      usedBL.add(idx)
      matchedIdx[hi] = idx
    }
  }

  for (let hi = 0; hi < cleanHist.length; hi++) {
    if (matchedIdx[hi] !== -1) continue
    const h = cleanHist[hi]
    const hDate = new Date(h.date).getTime()
    if (isNaN(hDate)) continue
    const idx = cleanBL.findIndex((b, bi) => {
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

  const merged = cleanHist.map((h, hi) => {
    const idx = matchedIdx[hi]
    if (idx !== -1) {
      const b = cleanBL[idx]
      return {
        ...h,
        ...b,
        result: b.result || h.result || null,
        analysis: b.analysis || h.analysis || null,
        deathLog: (Array.isArray(b.deathLog) && b.deathLog.length ? b.deathLog : h.deathLog) || [],
      }
    }
    return { ...h, deathLog: Array.isArray(h.deathLog) ? h.deathLog : [] }
  })

  for (let i = 0; i < cleanBL.length; i++) {
    if (!usedBL.has(i)) merged.push(cleanBL[i])
  }

  merged.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
  return merged
}

function renderMatches(battleLog = [], history = []) {
  const list = document.getElementById('log-list')
  const merged = mergeEntries(battleLog, history)

  document.getElementById('btn-clear-all').style.display = merged.length ? '' : 'none'

  if (!merged.length) {
    list.innerHTML = '<div id="empty-state">No games recorded yet.<br>Stats save automatically after each match.</div>'
    return
  }

  list.innerHTML = merged.map(entryHTML).join('')
}

function entryHTML(e) {
  const result   = e.result === 'Win' ? 'win' : e.result === 'Lose' ? 'lose' : 'none'
  const badge    = e.result === 'Win' ? 'W'   : e.result === 'Lose' ? 'L'   : '?'
  const pos      = { TOP:'Top', JUNGLE:'JG', MIDDLE:'Mid', BOTTOM:'Bot', UTILITY:'Sup' }[e.position] ?? (e.position ?? '')
  const kda      = `${e.kills ?? 0}/${e.deaths ?? 0}/${e.assists ?? 0}`
  const cspm     = e.cspm != null ? `${Number(e.cspm).toFixed(1)} cs/m`
                 : (e.cs != null && e.gameTime > 60 ? `${(e.cs / (e.gameTime / 60)).toFixed(1)} cs/m` : '')
  const dur      = fmtTime(e.gameTime ?? 0)
  const stats    = [cspm, dur].filter(Boolean).join(' · ')
  const date     = fmtDate(e.date)
  const dLog     = Array.isArray(e.deathLog) ? e.deathLog : []
  const hasAI    = !!e.analysis
  const expandable = hasAI || dLog.length > 0 || (e.earlyCspm && e.lateCspm)
  const hasResearch = !!e.matchupResearchUsed

  const analysisBlock = hasAI
    ? `<div class="entry-ai-text">${escapeHtml(e.analysis)}</div>`
    : ''

  const metaParts = []
  if (e.earlyCspm && e.lateCspm) metaParts.push(`CS/m: 0–15m ${e.earlyCspm} → 15m+ ${e.lateCspm}`)
  if (e.avgGoldOnDeath != null)  metaParts.push(`Avg gold on death: ${e.avgGoldOnDeath}g`)
  const metaHtml = metaParts.length ? `<div class="entry-meta">${metaParts.join(' · ')}</div>` : ''

  const deathsHtml = dLog.length
    ? `<div class="entry-deaths">Deaths: ${dLog.map(d => {
        const g = typeof d.pocketGold === 'number' ? ` ${d.pocketGold}g` : ''
        const t = d.tag ? ` · ${escapeHtml(d.tag)}` : ''
        return `<span class="death-chip">${fmtTime(d.time ?? 0)} ${escapeHtml(d.killer || '?')}${g}${t}</span>`
      }).join('')}</div>`
    : ''

  return `<div class="log-entry${expandable ? ' has-analysis' : ''}">
    <div class="entry-summary">
      <span class="result-badge ${result}">${badge}</span>
      <span class="entry-champ">${escapeHtml(e.champion ?? '?')}</span>
      ${hasResearch ? '<span class="entry-research" title="Matchup research loaded — coaching was grounded in live search">✦</span>' : ''}
      <span class="entry-pos">${escapeHtml(pos)}</span>
      <span class="entry-kda">${kda}</span>
      <span class="entry-stats">${stats}</span>
      <span class="entry-date">${date}</span>
      ${expandable ? '<span class="entry-chevron">▾</span>' : ''}
      <button class="btn-delete" data-date="${escapeHtml(e.date)}" title="Delete entry">✕</button>
    </div>
    ${expandable ? `<div class="entry-analysis">${analysisBlock}${metaHtml}${deathsHtml}</div>` : ''}
  </div>`
}

// Trends tab ("Box Score" design): the #1 leak as a headline, the rest ranked, then supporting data.
// Colour rule: gold = it happened again last game, teal = last game was clean of it.
const PORTRAIT_BASE = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-icons'
const RANGES = [20, 50, 100, 'all']

function renderTrends(t) {
  const el = document.getElementById('trends-view')
  if (!el) return
  const range = latestPayload.range ?? 20
  const champIds = latestPayload.champIds ?? {}

  const rangeHtml = `<span class="v-range" role="tablist" aria-label="How many matches">
    ${RANGES.map(r => `<button role="tab" data-range="${r}" class="${r === range ? 'on' : ''}" aria-selected="${r === range}">${r === 'all' ? 'All' : r}</button>`).join('')}
  </span>`

  if (!t || !t.sampleSize) {
    el.innerHTML = `<div class="v-board"><div class="v-head"><span class="v-rec">No matches yet</span>${rangeHtml}</div>
      <p class="v-empty">Play a few matches and this board fills in: your top 5 leaks, how you die, and your champion pool.</p></div>`
    return
  }

  const covered = range === 'all' ? `all ${t.sampleSize} saved matches` : `last ${t.sampleSize} matches`
  const wr = t.winRate != null ? `${t.winRate}%` : '—'
  const noResult = t.undecided > 0 ? ` · ${t.undecided} with no result` : ''
  const head = `<div class="v-head">
      <span class="v-rec"><b class="nar">${t.wins}–${t.losses}</b> <span class="nar">${wr}</span> <em>${covered}${noResult}</em></span>
      ${rangeHtml}
    </div>`

  // ── Top 5 leaks as cards. Amber = it happened again last game. Teal = you did it right last game.
  const leaks = t.topLeaks ?? []
  const drill = t.activeDrill
  const when = (l) => (l.scope === 'session' ? 'session' : 'game')
  const cards = leaks.length ? `<div class="v-cards" style="grid-template-columns: repeat(${leaks.length}, minmax(0, 1fr))">
      ${leaks.map((l, i) => {
        const state = l.repeated === false ? 'ok' : l.repeated === true ? 'again' : 'na'
        const word = state === 'ok' ? `Clean last ${when(l)}` : state === 'again' ? `Again last ${when(l)}` : 'Not measured yet'
        const isDrill = drill?.id && l.key === drill.id
        return `<div class="v-card ${state}" title="${escapeHtml(l.text)}">
          <div class="c-top"><span class="c-rank nar">${i + 1}</span>${isDrill ? '<span class="c-drill">Drill</span>' : ''}</div>
          <div class="c-stat nar">${escapeHtml(l.stat)}</div>
          <div class="c-title">${escapeHtml(l.title)}</div>
          <div class="c-sub">${escapeHtml(l.sub)}</div>
          <div class="c-tip">${escapeHtml(l.tip)}</div>
          <div class="c-state">${state === 'ok' ? '✓ ' : state === 'again' ? '✕ ' : ''}${word}</div>
        </div>`
      }).join('')}
    </div>` : `<div class="v-cards none"><div class="v-card ok"><div class="c-stat nar">0</div><div class="c-title">No recurring leaks</div><div class="c-tip">Nothing keeps showing up in your ${covered}. Keep it that way.</div></div></div>`
  const drillLine = drill?.title
    ? `<div class="v-drillbar"><b>Drill this game:</b> ${escapeHtml(drill.title)}<span>${escapeHtml(drill.detail || '')}</span></div>` : ''

  // ── Numbers strip: what isn't already a card
  const keys = new Set(leaks.map(l => l.key))
  const sb = t.sessionBreakdown
  const nums = []
  if (!keys.has('pocket_gold') && t.avgGoldOnDeath != null) nums.push([`${t.avgGoldOnDeath.toLocaleString('en-US')}g`, 'Gold on death', `${t.highGoldDeaths} deaths at 1,200g+`])
  if (!keys.has('cs_dropoff') && t.avgEarlyCspm != null && t.avgLateCspm != null) nums.push([`${t.avgEarlyCspm}→${t.avgLateCspm}`, 'CS/min', 'before / after 15 min'])
  if (!keys.has('long_sessions') && sb?.block1to3?.wr != null && sb?.block4Plus?.wr != null) nums.push([`${sb.block1to3.wr}→${sb.block4Plus.wr}%`, 'Session win rate', 'games 1–3 / game 4+'])
  if (!keys.has('pre_obj_deaths') && t.srGamesWithTelemetry > 0) nums.push([String(t.preObjDeaths), 'Pre-objective deaths', 'in the 60s before a spawn'])
  if (!keys.has('early_deaths') && t.srGamesWithTelemetry > 0) nums.push([String(t.totalEarlyDeaths), 'Deaths before 4:00', `in ${t.earlyDeathGames} of ${t.srGamesWithTelemetry} games`])
  if (!keys.has('late_night') && sb?.daytime?.wr != null) nums.push([`${sb.daytime.wr}%`, 'Daytime win rate', sb.lateNight.games ? `${sb.lateNight.wr}% after 11 PM` : 'no late-night games'])
  const numsHtml = nums.length ? `<div class="v-nums">${nums.slice(0, 4).map(([v, k, s]) =>
    `<div><div class="n-v nar">${escapeHtml(v)}</div><div class="n-k">${escapeHtml(k)}</div><div class="n-s">${escapeHtml(s)}</div></div>`).join('')}</div>` : ''

  // ── How you die + Tough matchups (left) | Champion pool (right)
  const tags = (t.deathTags ?? []).filter(x => x.count > 0)
  const dp = t.deathPhases
  let phaseHtml = ''
  if (dp && dp.total > 0) {
    const items = [
      ['0–10m', Math.round((dp.early / dp.total) * 100)],
      ['10–20m', Math.round((dp.mid / dp.total) * 100)],
      ['20m+', Math.round((dp.late / dp.total) * 100)],
    ]
    const maxPct = Math.max(...items.map(x => x[1]))
    phaseHtml = `<div class="v-phases"><span class="ph-lbl">When</span>${items.map(([lbl, pct]) =>
      `<span class="ph-item${pct === maxPct && pct > 0 ? ' top' : ''}">${lbl} <b class="nar">${pct}%</b></span>`).join('')}</div>`
  }

  let deaths
  if (t.taggedDeathsTotal > 0) {
    const per = Math.max(1, Math.ceil(t.taggedDeathsTotal / 120))
    deaths = `<div class="v-panel"><div class="p-h">How you die <span>${t.taggedDeathsTotal} deaths</span></div>
      ${tags.map((x, i) => {
        const pct = Math.round((x.count / t.taggedDeathsTotal) * 100)
        const ticks = Array(Math.max(1, Math.round(x.count / per))).fill('<i></i>').join('')
        return `<div class="d-row ${i === 0 ? 'top' : ''}"><span class="d-n">${escapeHtml(x.tag)}</span><span class="d-t">${ticks}</span><span class="d-v nar">${pct}%</span></div>`
      }).join('')}
      ${phaseHtml}
      <div class="p-foot">${per === 1 ? 'One tick per death.' : `One tick per ${per} deaths.`} Tags are editable in Post-Game.</div></div>`
  } else {
    deaths = `<div class="v-panel"><div class="p-h">How you die</div>${phaseHtml}<p class="v-empty">Deaths get tagged after each match.</p></div>`
  }

  const hard = (t.hardMatchups ?? []).slice(0, 3)
  const toughHtml = `<div class="v-panel v-tough">
    <div class="p-h">Tough matchups <span>ban radar</span></div>
    ${hard.length ? hard.map(m => {
      const id = champIds[m.champion]
      const pic = id ? `<img src="${PORTRAIT_BASE}/${id}.png" alt="">` : `<span class="ph">${escapeHtml(String(m.champion).slice(0, 1))}</span>`
      const dec = m.wins + m.losses
      const wr = dec > 0 ? Math.round((m.wins / dec) * 100) : null
      const deathsStr = m.deathsTo > 0 ? ` · ${m.deathsTo} ${m.deathsTo === 1 ? 'death' : 'deaths'}` : ''
      const wrCls = wr != null && wr <= 35 ? 'bad' : 'warn'
      return `<div class="v-tm">${pic}<div class="cp-mid"><div class="nm">${escapeHtml(m.champion)}</div><div class="g">${m.wins}W–${m.losses}L${deathsStr}</div></div>
        <div class="w nar ${wrCls}">${wr != null ? wr + '%' : '—'}</div></div>`
    }).join('') : `<p class="v-empty">No repeat problem enemies in ${covered}.</p>`}
  </div>`

  const champs = (t.champStats ?? []).slice(0, 6)
  const champsHtml = `<div class="v-panel"><div class="p-h">Champion pool <span>${covered}</span></div>
    ${champs.map(c => {
      const id = champIds[c.champion]
      const pic = id ? `<img src="${PORTRAIT_BASE}/${id}.png" alt="">` : `<span class="ph">${escapeHtml(String(c.champion).slice(0, 1))}</span>`
      const thin = c.games < 3
      const wrCls = thin ? 'thin' : c.wr >= 55 ? 'good' : c.wr != null && c.wr < 45 ? 'bad' : ''
      const extra = c.undecided > 0 ? ` · ${c.undecided} no result` : ''
      return `<div class="v-cp">${pic}<div class="cp-mid"><div class="nm">${escapeHtml(c.champion)}</div><div class="g">${c.wins}W–${c.losses}L${extra} · ${c.avgK}/${c.avgD}/${c.avgA}</div></div>
        <div class="w nar ${wrCls}">${c.wr != null ? c.wr + '%' : '—'}</div></div>`
    }).join('') || '<p class="v-empty">No games yet.</p>'}
    <div class="p-foot">Grey = fewer than 3 games.</div></div>`

  // ── AI Recommended picks (full-width bottom band)
  const recsHtml = renderChampionRecs(t, champIds)

  el.innerHTML = `<div class="v-board">${head}${cards}${drillLine}${numsHtml}<div class="v-two"><div class="v-col">${deaths}${toughHtml}</div>${champsHtml}</div>${recsHtml}</div>`
  el.querySelectorAll('.v-cp img, .v-tm img, .v-rec-card img').forEach(img => img.addEventListener('error', () => {
    const ph = document.createElement('span'); ph.className = 'ph'; ph.textContent = img.closest('.v-cp, .v-tm, .v-rec-card')?.querySelector('.nm')?.textContent?.slice(0, 1) || '?'
    img.replaceWith(ph)
  }))
  requestTrendsFit()
}

function renderChampionRecs(t, champIds) {
  const recs = latestPayload.champRecs
  const hasKey = !!latestPayload.hasAiKey
  const fp = latestPayload.trendsFingerprint || ''
  const hasPicks = !!(recs && Array.isArray(recs.picks) && recs.picks.length)
  const isStale = hasPicks && !!fp && recs.fingerprint !== fp
  const canRun = hasKey && (t?.sampleSize ?? 0) >= 3

  const sub = hasPicks
    ? [recs.primaryRole, isStale ? 'new games available' : `${recs.sampleSize || t.sampleSize} matches`].filter(Boolean).join(' · ')
    : 'AI'

  let btnHtml = ''
  if (recsLoading) {
    btnHtml = `<button class="v-ai-btn" disabled>Analyzing…</button>`
  } else if (canRun) {
    btnHtml = hasPicks
      ? `<button class="v-ai-btn${isStale ? ' stale' : ''}" data-action="recs-refresh">Refresh</button>`
      : `<button class="v-ai-btn primary" data-action="recs">Analyze pool</button>`
  }

  const errHtml = recsError ? `<div class="v-rec-err">${escapeHtml(recsError)}</div>` : ''

  let bodyHtml = ''
  if (recsLoading && !hasPicks) {
    bodyHtml = `<p class="v-empty">Studying your habits, leaks, and champion pool…</p>`
  } else if (hasPicks) {
    const readBoxes = []
    if (recs.strength) readBoxes.push(`<div class="fit-box good"><b>Good at</b><span>${escapeHtml(recs.strength)}</span></div>`)
    if (recs.weakness) readBoxes.push(`<div class="fit-box warn"><b>Watch out</b><span>${escapeHtml(recs.weakness)}</span></div>`)
    const readHtml = readBoxes.length ? `<div class="v-fit-read">${readBoxes.join('')}</div>` : ''

    const cardsHtml = `<div class="v-rec-grid">${recs.picks.map((p, i) => {
      if (swappingSlots.has(i)) {
        return `<div class="v-rec-card swapping">
          <div class="rec-swap-msg">Skipping ${escapeHtml(swappingSlots.get(i))}…<br><span>Finding another fit</span></div>
        </div>`
      }
      const id = champIds[p.champion]
      const pic = id ? `<img src="${PORTRAIT_BASE}/${id}.png" alt="">` : `<span class="ph">${escapeHtml(String(p.champion).slice(0, 1))}</span>`
      const role = p.role ? `<span class="rec-role">${escapeHtml(p.role)}</span>` : ''
      const tag  = p.tag  ? `<div class="rec-tag">${escapeHtml(p.tag)}</div>` : ''
      const swappable = canRun && !recsLoading
      return `<div class="v-rec-card${swappable ? ' swappable' : ''}"${swappable ? ` data-action="recs-swap" data-idx="${i}" data-champ="${escapeHtml(p.champion)}" title="Click to skip ${escapeHtml(p.champion)} for this session and swap in another pick"` : ''}>
        <div class="rec-head">${pic}<div class="rec-meta"><div class="rec-top"><span class="nm">${escapeHtml(p.champion)}</span>${role}</div>${tag}</div>${swappable ? '<span class="rec-skip" aria-hidden="true">✕</span>' : ''}</div>
        <div class="rec-why">${escapeHtml(p.reason)}</div>
      </div>`
    }).join('')}</div>`

    const skippedCount = latestPayload.skippedCount ?? 0
    const resetLink = skippedCount > 0
      ? ` · <button class="v-link-btn" data-action="recs-reset">Reset skipped (${skippedCount})</button>`
      : ''
    const foot = isStale
      ? `Saved from ${recs.sampleSize} matches · Click Refresh to update.${resetLink}`
      : `Click a pick to skip it for this session.${resetLink}`
    bodyHtml = `${readHtml}${cardsHtml}<div class="p-foot">${foot}</div>`
  } else if (!hasKey) {
    bodyHtml = `<p class="v-empty">Add an API key in AI Setup to study your habits and recommend picks.</p>`
  } else if ((t?.sampleSize ?? 0) < 3) {
    bodyHtml = `<p class="v-empty">Play at least 3 matches so AI can study your habits and suggest picks.</p>`
  } else {
    bodyHtml = `<p class="v-empty">Studies your leaks, strengths, and pool to suggest 3 champions that fit your style.</p>`
  }

  return `<div class="v-panel v-recs">
    <div class="p-h"><span><b>Recommended picks</b> <em>${escapeHtml(sub)}</em></span>${btnHtml}</div>
    ${errHtml}${bodyHtml}
  </div>`
}

document.getElementById('trends-view').addEventListener('click', async (e) => {
  const b = e.target.closest('.v-range button')
  if (b && !b.classList.contains('on')) {
    const r = b.dataset.range === 'all' ? 'all' : Number(b.dataset.range)
    e.currentTarget.querySelectorAll('.v-range button').forEach(x => x.classList.toggle('on', x === b))
    await window.battleLog.setRange?.(r)   // main saves it and sends fresh trends for that range
    return
  }

  const resetBtn = e.target.closest('.v-link-btn[data-action="recs-reset"]')
  if (resetBtn && !recsLoading && swappingSlots.size === 0) {
    recsError = null
    await window.battleLog.resetSkippedRecs?.()
    return
  }

  const swapCard = e.target.closest('.v-rec-card[data-action="recs-swap"]')
  if (swapCard && !recsLoading) {
    const idx = Number(swapCard.dataset.idx)
    const champ = swapCard.dataset.champ
    if (!champ || Number.isNaN(idx) || swappingSlots.has(idx)) return
    swappingSlots.set(idx, champ)
    recsError = null
    renderTrends(latestPayload.trends)
    try {
      const res = await window.battleLog.swapRecommended?.({ champion: champ, index: idx })
      swappingSlots.delete(idx)
      if (res?.ok && res.data) {
        latestPayload.champRecs = res.data
        latestPayload.champIds = { ...(latestPayload.champIds || {}), ...(res.champIds || {}) }
        if (typeof res.skippedCount === 'number') latestPayload.skippedCount = res.skippedCount
      } else {
        if (typeof res?.skippedCount === 'number') latestPayload.skippedCount = res.skippedCount
        recsError = res?.error === 'parse-failed'
          ? `Skipped ${champ}, but AI didn't return a clean replacement — click Refresh.`
          : (res?.error || `Could not swap ${champ}.`)
      }
    } catch (err) {
      swappingSlots.delete(idx)
      recsError = err?.message || `Could not swap ${champ}.`
    }
    renderTrends(latestPayload.trends)
    return
  }

  const aiBtn = e.target.closest('.v-ai-btn[data-action]')
  if (!aiBtn || recsLoading) return
  const forceRefresh = aiBtn.dataset.action === 'recs-refresh'
  recsLoading = true
  recsError = null
  renderTrends(latestPayload.trends)
  try {
    const res = await window.battleLog.recommendChampions?.(forceRefresh)
    recsLoading = false
    if (res?.ok && res.data) {
      latestPayload.champRecs = res.data
      latestPayload.champIds = { ...(latestPayload.champIds || {}), ...(res.champIds || {}) }
      if (typeof res.skippedCount === 'number') latestPayload.skippedCount = res.skippedCount
    } else {
      const code = res?.error
      recsError = code === 'no-key' ? 'Add an API key in AI Setup first.'
        : code === 'too-few-games' ? 'Play at least 3 matches first.'
        : code === 'parse-failed' ? 'AI returned an unexpected reply — try Refresh.'
        : (code || 'Could not load recommendations.')
    }
  } catch (err) {
    recsLoading = false
    recsError = err?.message || 'Could not load recommendations.'
  }
  renderTrends(latestPayload.trends)
})

function fmtTime(s) {
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}

function fmtDate(iso) {
  if (!iso) return ''
  try {
    const d  = new Date(iso)
    const mo = String(d.getMonth() + 1).padStart(2, '0')
    const da = String(d.getDate()).padStart(2, '0')
    const hh = String(d.getHours()).padStart(2, '0')
    const mm = String(d.getMinutes()).padStart(2, '0')
    return `${mo}/${da} ${hh}:${mm}`
  } catch { return '' }
}
