let activeTab = 'matches'
let latestPayload = { battleLog: [], history: [], trends: null }

document.getElementById('btn-close').addEventListener('click', () => window.battleLog.close())

document.getElementById('btn-clear-all').addEventListener('click', async () => {
  if (!confirm('Delete all battle log entries?')) return
  await window.battleLog.clearAll()
})

function selectTab(tab) {
  activeTab = tab
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab))
  document.getElementById('log-list').classList.toggle('hidden', activeTab !== 'matches')
  document.getElementById('trends-view').classList.toggle('hidden', activeTab !== 'trends')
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
  const merged = cleanHist.map(h => {
    const hDate = new Date(h.date).getTime()
    let idx = -1
    if (h.matchId) {
      idx = cleanBL.findIndex((b, i) => !usedBL.has(i) && b.matchId && b.matchId === h.matchId)
    }
    if (idx === -1 && !isNaN(hDate)) {
      idx = cleanBL.findIndex((b, i) => !usedBL.has(i) && Math.abs(new Date(b.date).getTime() - hDate) < 180000)
    }
    if (idx !== -1) {
      usedBL.add(idx)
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
    el.innerHTML = `<div class="v-head"><span class="v-rec">No matches yet</span>${rangeHtml}</div>
      <p class="v-empty">Play a few matches and this tab shows what's costing you games: early deaths, gold on death, farming after 15 minutes, and your champion pool.</p>`
    return
  }

  const covered = range === 'all' ? `all ${t.sampleSize} saved matches` : `last ${t.sampleSize} matches`
  const wr = t.winRate != null ? `${t.winRate}%` : '—'
  const noResult = t.undecided > 0 ? ` · ${t.undecided} with no result` : ''
  const head = `<div class="v-head">
      <span class="v-rec nar">${t.wins}–${t.losses} <span>· ${wr} · ${covered}${noResult}</span></span>
      ${rangeHtml}
    </div>`

  const leaks = t.topLeaks ?? []
  const drill = t.activeDrill
  const drillLeak = leaks.find(l => l.key === drill?.id)
  const when = (l) => (l.scope === 'session' ? 'session' : 'game')
  const status = (l) => l.repeated === false ? `Clean last ${when(l)}` : l.repeated === true ? `Again last ${when(l)}` : 'Not measured yet'
  const drillLine = (l) => (drill?.title && l === drillLeak)
    ? `<div class="v-drill"><b>Your drill:</b> ${escapeHtml(drill.title)}.${l.repeated === false ? ' You did it last game.' : ''}</div>` : ''

  // #1 leak: plain sentence on the left, the number that proves it on the right
  let hero = ''
  const top = leaks[0]
  if (top) {
    const clean = top.repeated === false
    let proof
    if (top.compare) {
      const c = top.compare
      const units = (games) => games.length <= 40
        ? `<span class="v-u">${games.map(r => `<i class="${r === 'W' ? '' : 'l'}"></i>`).join('')}</span>`
        : `<span class="v-split"><i style="flex:${games.filter(r => r === 'W').length}"></i><i class="l" style="flex:${games.filter(r => r === 'L').length}"></i></span>`
      proof = `<div class="v-big2 nar"><span>${c.a}</span><span class="arr">→</span><span class="b">${c.b}</span></div>
        <div class="v-units">
          <span>${escapeHtml(c.aLabel)}</span>${units(c.aGames)}
          <span>${escapeHtml(c.bLabel)}</span>${units(c.bGames)}
        </div>
        <div class="v-key">Win rate in %. ${c.aGames.length + c.bGames.length <= 80 ? 'Filled square = win, outline = loss.' : 'Bright = wins, dark = losses.'}</div>`
    } else {
      const icon = top.champion && champIds[top.champion] ? `<img class="v-heroicon" src="${PORTRAIT_BASE}/${champIds[top.champion]}.png" alt="">` : ''
      proof = `${icon}<div class="v-bigstat nar ${clean ? 'clean' : ''}">${escapeHtml(top.stat)}</div><div class="v-key">${escapeHtml(top.sub)}</div>`
    }
    hero = `<section class="v-hero ${clean ? 'clean' : ''}">
        <div>
          <div class="v-kick">Biggest leak · ${top.repeated === true ? `happened again last ${when(top)}` : status(top).toLowerCase()}</div>
          <h2>${escapeHtml(top.headline)}</h2>
          <div class="v-do">${escapeHtml(top.tip)}</div>
          ${drillLine(top)}
        </div>
        <div class="v-proof">${proof}</div>
      </section>`
  } else {
    hero = `<section class="v-hero clean"><div><div class="v-kick">Nothing recurring</div>
      <h2>No habit keeps showing up in your ${covered}.</h2><div class="v-do">Keep it that way.</div></div></section>`
  }

  const rows = leaks.slice(1).map((l, i) => {
    const clean = l.repeated === false
    return `<div class="v-lk ${clean ? 'clean' : ''}" title="${escapeHtml(l.text)}">
        <div class="n nar">${i + 2}</div>
        <div class="tt">${escapeHtml(l.title)} <em>${escapeHtml(l.sub)}</em></div>
        <div class="v nar">${escapeHtml(l.stat)}</div>
        <div class="tip">${escapeHtml(l.tip)}</div>
        <div class="st">${status(l)}</div>
        ${drillLine(l)}
      </div>`
  }).join('')
  const legend = leaks.length > 1
    ? `<div class="v-legend"><b class="nar">2</b> solid gold = happened again last game &nbsp;·&nbsp; <s class="nar">2</s> outlined teal = clean last game</div>` : ''
  const looseDrill = drill?.title && !drillLeak
    ? `<div class="v-drill solo"><b>Your drill:</b> ${escapeHtml(drill.title)}. <span>${escapeHtml(drill.detail || '')}</span></div>` : ''

  // How you die: one tick per tagged death (grouped when there are a lot), worst cause in red
  let deaths = ''
  const tags = (t.deathTags ?? []).filter(x => x.count > 0)
  if (t.taggedDeathsTotal > 0) {
    const per = Math.max(1, Math.ceil(t.taggedDeathsTotal / 170))
    const ticks = tags.map((x, i) => Array(Math.max(1, Math.round(x.count / per))).fill(`<i class="c${Math.min(i, 4)}"></i>`).join('')).join('<i class="gap"></i>')
    deaths = `<h3>How you die <span>${t.taggedDeathsTotal} tagged deaths, ${per === 1 ? 'one tick each' : `each tick is ${per} deaths`}</span></h3>
      <div class="v-ticks" role="img" aria-label="${tags.map(x => `${x.count} ${x.tag}`).join(', ')}">${ticks}</div>
      <div class="v-tlab">${tags.map((x, i) => `<span class="c${Math.min(i, 4)}"><b>${x.count}</b> ${escapeHtml(x.tag)}</span>`).join('')}</div>`
  } else {
    deaths = `<h3>How you die</h3><p class="v-empty">Deaths are tagged after each match (you can change the tag in Post-Game). They'll show up here.</p>`
  }

  // Also in the data: the useful numbers that aren't already a leak above
  const keys = new Set(leaks.map(l => l.key))
  const sb = t.sessionBreakdown
  const notes = []
  if (!keys.has('pocket_gold') && t.avgGoldOnDeath != null)
    notes.push([`${t.avgGoldOnDeath.toLocaleString('en-US')}g`, `Average unspent gold when you die. ${t.highGoldDeaths} deaths at 1,200g or more.`])
  if (!keys.has('cs_dropoff') && t.avgEarlyCspm != null && t.avgLateCspm != null)
    notes.push([`${t.avgEarlyCspm} → ${t.avgLateCspm}`, 'CS per minute, before and after 15 minutes.'])
  if (!keys.has('long_sessions') && sb?.block4Plus?.wr != null && sb?.block1to3?.wr != null)
    notes.push([`${sb.block1to3.wr}% → ${sb.block4Plus.wr}%`, `Win rate in games 1–3 of a session vs game 4 on (${sb.block1to3.wins}W–${sb.block1to3.losses}L, ${sb.block4Plus.wins}W–${sb.block4Plus.losses}L).`])
  if (!keys.has('late_night') && sb?.daytime?.wr != null)
    notes.push([`${sb.daytime.wr}%`, sb.lateNight.games ? `Daytime win rate, ${sb.lateNight.wr}% after 11 PM.` : `Daytime win rate (${sb.daytime.wins}W–${sb.daytime.losses}L). No late-night games yet.`])
  if (!keys.has('pre_obj_deaths') && t.srGamesWithTelemetry > 0)
    notes.push([String(t.preObjDeaths), 'Deaths in the 60 seconds before an objective spawned.'])
  const notesHtml = notes.length
    ? `<h3>Also in the data</h3><div class="v-notes">${notes.slice(0, 3).map(([v, p]) => `<div><div class="v nar">${escapeHtml(v)}</div><p>${escapeHtml(p)}</p></div>`).join('')}</div>` : ''

  // Champion pool with portraits; win rates on 1–2 games are greyed out
  const champs = (t.champStats ?? []).slice(0, range === 20 ? 6 : 8)
  const champsHtml = champs.length ? `<h3>Champion pool <span>${covered}</span></h3>
    ${champs.map(c => {
      const id = champIds[c.champion]
      const pic = id ? `<img src="${PORTRAIT_BASE}/${id}.png" alt="">` : `<span class="ph">${escapeHtml(String(c.champion).slice(0, 1))}</span>`
      const thin = c.games < 3
      const wrCls = thin ? 'thin' : c.wr >= 55 ? 'good' : c.wr != null && c.wr < 45 ? 'bad' : ''
      const extra = c.undecided > 0 ? ` · ${c.undecided} no result` : ''
      return `<div class="v-cp">${pic}<div class="nm">${escapeHtml(c.champion)}</div>
        <div class="g">${c.wins}W–${c.losses}L${c.games > 1 ? ` · ${c.games} games` : ''}${extra}</div>
        <div class="w nar ${wrCls}">${c.wr != null ? c.wr + '%' : '—'}</div>
        <div class="kda">${c.avgK} / ${c.avgD} / ${c.avgA}</div></div>`
    }).join('')}
    <div class="v-foot">Win rates on 1–2 games are greyed out: too few games to mean much yet.</div>` : ''

  el.innerHTML = `<div class="v-trends">${head}${hero}${rows}${legend}${looseDrill}${deaths}${notesHtml}${champsHtml}</div>`
  el.querySelectorAll('.v-cp img, .v-heroicon').forEach(img => img.addEventListener('error', () => {
    const ph = document.createElement('span'); ph.className = 'ph'; ph.textContent = img.closest('.v-cp')?.querySelector('.nm')?.textContent?.slice(0, 1) || '?'
    img.replaceWith(ph)
  }))
}

document.getElementById('trends-view').addEventListener('click', async (e) => {
  const b = e.target.closest('.v-range button')
  if (!b || b.classList.contains('on')) return
  const r = b.dataset.range === 'all' ? 'all' : Number(b.dataset.range)
  e.currentTarget.querySelectorAll('.v-range button').forEach(x => x.classList.toggle('on', x === b))
  await window.battleLog.setRange?.(r)   // main saves it and sends fresh trends for that range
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
