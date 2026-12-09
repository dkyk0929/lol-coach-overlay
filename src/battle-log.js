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

function renderTrends(t) {
  const el = document.getElementById('trends-view')
  if (!el) return
  if (!t || !t.sampleSize) {
    el.innerHTML = '<div id="empty-state">Play a few matches to unlock cross-game habit trends.<br>Tracks early deaths, pocket gold on death, CS drop-off, and champion WR.</div>'
    return
  }

  const wrStr = t.winRate != null ? `${t.winRate}% WR` : '—'
  const leaksHtml = t.topLeaks?.length
    ? `<div class="t-section">
        <div class="t-section-title">TOP RECURRING LEAKS</div>
        <div class="t-leaks">
          ${t.topLeaks.map(l => `<div class="t-leak sev-${l.severity}">${escapeHtml(l.text)}</div>`).join('')}
        </div>
      </div>`
    : `<div class="t-section">
        <div class="t-section-title">TOP RECURRING LEAKS</div>
        <div class="t-leak sev-info">No major recurring leaks detected yet — play 2+ new matches with v3.0 telemetry to populate habit patterns.</div>
      </div>`

  const earlyDeathSub = t.srGamesWithTelemetry > 0
    ? `${t.earlyDeathGames}/${t.srGamesWithTelemetry} SR games`
    : 'play new matches to track'
  const goldVal = t.avgGoldOnDeath != null ? `${t.avgGoldOnDeath.toLocaleString()}g` : '—'
  const goldCls = t.avgGoldOnDeath != null && t.avgGoldOnDeath >= 1200 ? 'warn' : ''
  const goldSub = t.deathGoldCount > 0 ? `${t.highGoldDeaths} deaths ≥ 1,200g` : 'no deaths logged yet'

  const csVal = (t.avgEarlyCspm != null && t.avgLateCspm != null)
    ? `${t.avgEarlyCspm} → ${t.avgLateCspm}`
    : (t.avgEarlyCspm != null ? `${t.avgEarlyCspm}` : '—')
  const csDrop = (t.avgEarlyCspm != null && t.avgLateCspm != null) ? +(t.avgEarlyCspm - t.avgLateCspm).toFixed(1) : 0
  const csCls  = csDrop >= 1.5 ? 'warn' : ''
  const csSub  = (t.avgEarlyCspm != null && t.avgLateCspm != null) ? '0–15m vs 15m+ CS/min' : 'needs 18m+ lane games'

  const objVal = t.srGamesWithTelemetry > 0 ? String(t.preObjDeaths) : '—'
  const objSub = 'in 60s before obj spawn'

  const maxTag = Math.max(1, ...(t.deathTags ?? []).map(x => x.count))
  const tagSlug = (tag) => String(tag || '').toLowerCase().replace(/\s+/g, '-')
  const tagsHtml = t.taggedDeathsTotal > 0
    ? `<div class="t-section">
        <div class="t-section-title">DEATH CAUSES (${t.taggedDeathsTotal} TAGGED)</div>
        <div class="t-bars">
          ${t.deathTags.filter(x => x.count > 0).map(x => {
            const pct = Math.round((x.count / t.taggedDeathsTotal) * 100)
            const w   = Math.max(4, Math.round((x.count / maxTag) * 100))
            const slug = tagSlug(x.tag)
            return `<div class="t-bar-row">
              <span class="t-bar-label tag-${slug}">${escapeHtml(x.tag)}</span>
              <div class="t-bar-track"><div class="t-bar-fill tag-${slug}" data-w="${w}"></div></div>
              <span class="t-bar-val">${x.count} (${pct}%)</span>
            </div>`
          }).join('')}
        </div>
      </div>`
    : `<div class="t-section">
        <div class="t-section-title">DEATH CAUSES</div>
        <div class="t-muted-note">Deaths are auto-tagged after each match (and editable in Post-Game) to show what kills you most.</div>
      </div>`

  const champsHtml = t.champStats?.length
    ? `<div class="t-section">
        <div class="t-section-title">CHAMPION POOL (LAST ${t.sampleSize} GAMES)</div>
        <div class="t-champs">
          ${t.champStats.slice(0, 6).map(c => {
            const wrCls = c.wr == null ? '' : c.wr >= 55 ? 'good' : c.wr < 45 && c.games >= 2 ? 'bad' : ''
            return `<div class="t-champ-row">
              <span class="tc-name">${escapeHtml(c.champion)}</span>
              <span class="tc-rec">${c.wins}W–${c.losses}L (${c.games}g)</span>
              <span class="tc-wr ${wrCls}">${c.wr != null ? c.wr + '%' : '—'}</span>
              <span class="tc-kda">${c.avgK}/${c.avgD}/${c.avgA}</span>
            </div>`
          }).join('')}
        </div>
      </div>`
    : ''

  const drillHtml = t.activeDrill?.title
    ? `<div class="t-drill-card">
        <span class="td-badge">🎯 ACTIVE DRILL</span>
        <span class="td-title">${escapeHtml(t.activeDrill.title)}</span>
        <span class="td-detail">${escapeHtml(t.activeDrill.detail || '')}</span>
      </div>`
    : ''

  const sb = t.sessionBreakdown
  const fmtBucket = (b) => b && b.games > 0
    ? `${b.wins}W–${b.losses}L (${b.wr != null ? b.wr + '%' : '—'})`
    : 'No games yet'
  const sessionHtml = sb
    ? `<div class="t-section">
        <div class="t-section-title">SESSION FATIGUE &amp; TIME OF DAY</div>
        <div class="t-grid">
          <div class="t-card">
            <div class="tc-label">GAMES 1–3 (FRESH)</div>
            <div class="tc-value ${sb.block1to3.wr != null && sb.block1to3.wr >= 55 ? 'good' : ''}">${sb.block1to3.wr != null ? sb.block1to3.wr + '%' : '—'}</div>
            <div class="tc-sub">${fmtBucket(sb.block1to3)}</div>
          </div>
          <div class="t-card">
            <div class="tc-label">GAME 4+ (EXTENDED)</div>
            <div class="tc-value ${sb.block4Plus.wr != null && sb.block4Plus.wr < 45 ? 'warn' : ''}">${sb.block4Plus.wr != null ? sb.block4Plus.wr + '%' : '—'}</div>
            <div class="tc-sub">${fmtBucket(sb.block4Plus)}</div>
          </div>
          <div class="t-card">
            <div class="tc-label">DAYTIME (6AM–11PM)</div>
            <div class="tc-value">${sb.daytime.wr != null ? sb.daytime.wr + '%' : '—'}</div>
            <div class="tc-sub">${fmtBucket(sb.daytime)}</div>
          </div>
          <div class="t-card">
            <div class="tc-label">LATE NIGHT (11PM–6AM)</div>
            <div class="tc-value ${sb.lateNight.wr != null && sb.lateNight.wr < 45 ? 'warn' : ''}">${sb.lateNight.wr != null ? sb.lateNight.wr + '%' : '—'}</div>
            <div class="tc-sub">${fmtBucket(sb.lateNight)}</div>
          </div>
        </div>
      </div>`
    : ''

  el.innerHTML = `
    <div class="t-banner">
      <span class="tb-title">LAST ${t.sampleSize} MATCHES</span>
      <span class="tb-rec">${t.wins}W – ${t.losses}L · ${wrStr}</span>
    </div>
    ${drillHtml}
    ${leaksHtml}
    <div class="t-grid">
      <div class="t-card">
        <div class="tc-label">EARLY DEATHS (&lt;4:00)</div>
        <div class="tc-value ${t.totalEarlyDeaths >= 3 ? 'warn' : ''}">${t.srGamesWithTelemetry > 0 ? t.totalEarlyDeaths : '—'}</div>
        <div class="tc-sub">${earlyDeathSub}</div>
      </div>
      <div class="t-card">
        <div class="tc-label">AVG GOLD ON DEATH</div>
        <div class="tc-value ${goldCls}">${goldVal}</div>
        <div class="tc-sub">${goldSub}</div>
      </div>
      <div class="t-card">
        <div class="tc-label">CS/MIN DROP-OFF</div>
        <div class="tc-value ${csCls}">${csVal}</div>
        <div class="tc-sub">${csSub}</div>
      </div>
      <div class="t-card">
        <div class="tc-label">PRE-OBJ DEATHS</div>
        <div class="tc-value ${t.preObjDeaths >= 3 ? 'warn' : ''}">${objVal}</div>
        <div class="tc-sub">${objSub}</div>
      </div>
    </div>
    ${sessionHtml}
    ${tagsHtml}
    ${champsHtml}
  `
  // Apply bar widths via JS property so strict CSP never forces 100% width
  el.querySelectorAll('.t-bar-fill[data-w]').forEach(bar => {
    bar.style.width = `${bar.dataset.w}%`
  })
}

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
