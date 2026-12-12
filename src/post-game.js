const DEATH_TAGS = ['Gank', 'Greedy', 'Bad Fight', 'Caught', 'Outplayed']
let currentData = null

document.getElementById('btn-close').addEventListener('click', () => window.postGame.close())

document.getElementById('coffee-link').addEventListener('click', (e) => {
  e.preventDefault()
  window.postGame.openCoffee()
})

window.postGame.onData(async (d) => {
  currentData = { ...d, deathLog: Array.isArray(d.deathLog) ? d.deathLog.map(x => ({ ...x })) : [] }
  renderHeader(currentData)
  renderDrillResult(currentData.drillResult)
  renderPlaybookGoal(currentData.playbookGoal)
  renderDeaths(currentData)
  renderEvents(currentData)
  // Save base entry immediately so 1-click death tags persist even before AI finishes
  window.postGame.saveLog(currentData)
  await requestAnalysis(currentData)
})

function renderDrillResult(dr) {
  const banner = document.getElementById('drill-banner')
  if (!banner) return
  if (!dr || !dr.title) {
    banner.classList.add('hidden')
    return
  }
  banner.className = `drill-${dr.status || 'na'}`
  const badgeText = dr.status === 'pass' ? '✓ DRILL PASS' : dr.status === 'fail' ? '✕ DRILL FAIL' : '— DRILL N/A'
  document.getElementById('drill-badge').textContent  = badgeText
  document.getElementById('drill-goal').textContent   = dr.title
  document.getElementById('drill-actual').textContent = dr.actualText || ''
}

// The champion playbook's goal for this game (Rift SensAI checks it from match data)
function renderPlaybookGoal(g) {
  const banner = document.getElementById('goal-banner')
  if (!banner) return
  if (!g || !g.text) { banner.classList.add('hidden'); return }
  const status = g.met === true ? 'pass' : g.met === false ? 'fail' : 'na'
  banner.className = `goal-${status}`
  document.getElementById('goal-badge').textContent  = status === 'pass' ? '✓ PLAYBOOK GOAL' : status === 'fail' ? '✕ PLAYBOOK GOAL' : '— PLAYBOOK GOAL'
  document.getElementById('goal-text').textContent   = g.text
  document.getElementById('goal-actual').textContent = g.detail || ''
}

function escapeHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function renderDeaths(d) {
  const appEl = document.getElementById('app')
  const wrap  = document.getElementById('death-recap')
  const list  = document.getElementById('death-list')
  if (!wrap || !list) return
  if (!d.deathLog || !d.deathLog.length) {
    wrap.classList.add('hidden')
    appEl?.classList.add('no-deaths')
    return
  }
  wrap.classList.remove('hidden')
  appEl?.classList.remove('no-deaths')
  list.innerHTML = d.deathLog.map((death, idx) => {
    const goldVal = typeof death.pocketGold === 'number' ? death.pocketGold : null
    const goldCls = goldVal !== null && goldVal >= 1200 ? 'dr-gold high' : 'dr-gold'
    const goldStr = goldVal !== null ? `<span class="${goldCls}">${goldVal.toLocaleString()}g</span>` : ''
    const objStr  = death.nearObj ? `<span class="dr-obj" title="Died near ${escapeHtml(death.nearObj)} window">⚠ ${escapeHtml(death.nearObj)}</span>` : ''
    const tagsHtml = DEATH_TAGS.map(t => {
      const isActive = death.tag === t
      const cls = isActive ? (death.autoTagged ? ' active auto' : ' active') : ''
      const tip = isActive && death.autoTagged ? 'Auto-detected (click to clear or pick another tag)' : `Tag as ${t}`
      return `<button class="dr-tag${cls}" data-idx="${idx}" data-tag="${t}" title="${tip}">${t}</button>`
    }).join('')
    return `<div class="dr-row">
      <span class="dr-time">${fmtTime(death.time ?? 0)}</span>
      <span class="dr-killer">vs ${escapeHtml(death.killer || '?')}</span>
      ${goldStr}
      ${objStr}
      <div class="dr-tags">${tagsHtml}</div>
    </div>`
  }).join('')
}

document.getElementById('death-list').addEventListener('click', (e) => {
  const btn = e.target.closest('.dr-tag')
  if (!btn || !currentData) return
  const idx = Number(btn.dataset.idx)
  const tag = btn.dataset.tag
  const item = currentData.deathLog?.[idx]
  if (!item) return
  item.tag = item.tag === tag ? null : tag
  item.autoTagged = false
  renderDeaths(currentData)
  window.postGame.updateDeathTags({ matchId: currentData.matchId, deathLog: currentData.deathLog })
})

function renderHeader({ result, champion, position, kills, deaths, assists, cspm, gameTime, allyDrakes, enemyDrakes }) {
  const badge = document.getElementById('result-badge')
  if (result === 'Win') {
    badge.textContent = '🏆 VICTORY'
    badge.className = 'win'
  } else if (result === 'Lose') {
    badge.textContent = '💀 DEFEAT'
    badge.className = 'lose'
  } else {
    badge.textContent = 'GAME OVER'
    badge.className = 'unknown'
  }

  const pos = { TOP:'Top', JUNGLE:'JG', MIDDLE:'Mid', BOTTOM:'Bot', UTILITY:'Sup' }[position] ?? position ?? '?'
  document.getElementById('champ-label').textContent = `${champion ?? '?'} · ${pos}`

  const dur = fmtTime(gameTime)
  const drakeStr = ` · Drakes ${allyDrakes}–${enemyDrakes}`
  document.getElementById('stats-label').textContent =
    `${kills}/${deaths}/${assists}  ·  ${cspm} CS/min${drakeStr}  ·  ${dur}`
}

function renderEvents({ alertLogFull }) {
  if (!alertLogFull?.length) return
  // Exclude objective timer alerts (grub/baron spawn reminders) — those are
  // in-game prompts, not meaningful key events worth showing in a recap
  const urgent = alertLogFull
    .filter(a => a.pri === 'urgent' && a.cat !== 'objective')
    .slice(0, 5)
  if (!urgent.length) return
  const el = document.getElementById('events-label')
  el.textContent = 'KEY EVENTS: ' + urgent.map(a => {
    const t = fmtTime(a.time)
    return `${t} ${a.msg.replace(/[🐛🐉🟣⚔⚠✅📍🗡🔥🛡👁💀⚡✦●]/gu, '').trim()}`
  }).join('  ·  ')
}

async function requestAnalysis(d) {
  const el = document.getElementById('analysis-text')
  el.className = 'loading'
  el.textContent = '✦ Analyzing your game...'

  const { result, champion, position, kills, deaths, assists, cspm, gameTime,
          allyDrakes, enemyDrakes, allyTeam, enemyTeam, isARAM, alertLogFull,
          deathLog, earlyCspm, lateCspm, avgGoldOnDeath, playbookGoal, playbookMoments } = d

  const pos     = position ?? 'unknown'
  const phase   = gameTime < 1200 ? 'early' : gameTime < 2100 ? 'mid' : 'late'
  // Exclude objective timer reminders from key events sent to AI — same as display filter
  const urgents = (alertLogFull ?? [])
    .filter(a => a.pri === 'urgent' && a.cat !== 'objective')
    .map(a => a.msg.replace(/[^\w\s·\-]/gu, '').trim())
    .slice(0, 6)

  const deathSummary = (deathLog ?? []).slice(0, 8).map(dd => {
    const gStr = typeof dd.pocketGold === 'number' ? `, ${dd.pocketGold}g unspent` : ''
    const oStr = dd.nearObj ? `, near ${dd.nearObj}` : ''
    const tStr = dd.tag ? `, likely ${dd.tag}` : ''
    return `${fmtTime(dd.time ?? 0)} to ${dd.killer || '?'}${gStr}${oStr}${tStr}`
  }).join(' | ')

  const csSplitStr = (!isARAM && earlyCspm && lateCspm)
    ? ` | CS/min split: 0-15m ${earlyCspm} -> 15m+ ${lateCspm}`
    : ''

  const resultKnown   = result === 'Win' || result === 'Lose'
  const outcomeWord   = result === 'Win' ? 'won' : 'lost'
  const closingPrompt = resultKnown
    ? `In 3-4 sentences, explain the main reason we ${outcomeWord} and the top 1-2 things to improve. Be specific. Reference champions and stats.`
    : `Game result was not captured. Do NOT guess or assume the outcome — do not say "you won" or "you lost". In 3-4 sentences, analyze the performance based on the stats and give the top 1-2 specific improvements.`

  const lines = [
    `Game result: ${result ?? 'UNKNOWN — do not assume win or loss'}`,
    `My champion: ${champion ?? '?'} (${pos}) — ${phase} game ended at ${fmtTime(gameTime)}`,
    `KDA: ${kills}/${deaths}/${assists} | CS/min: ${cspm}${csSplitStr}${avgGoldOnDeath != null ? ` | Avg unspent gold on death: ${avgGoldOnDeath}g` : ''}`,
    isARAM ? 'Game mode: ARAM' : `Drakes: Ally ${allyDrakes} vs Enemy ${enemyDrakes}`,
    allyTeam?.length  ? `Ally team:  ${allyTeam.join(', ')}` : '',
    enemyTeam?.length ? `Enemy team: ${enemyTeam.join(', ')}` : '',
    deathSummary      ? `Death breakdown: ${deathSummary}` : '',
    urgents.length    ? `Key events: ${urgents.join(' | ')}` : '',
    playbookGoal?.text ? `Champion playbook goal: "${playbookGoal.text}" — ${playbookGoal.met === true ? 'REACHED' : playbookGoal.met === false ? 'MISSED' : 'could not be measured'}${playbookGoal.detail ? ` (${playbookGoal.detail})` : ''}` : '',
    playbookMoments?.length ? `Champion moments the coach called: ${playbookMoments.map(m => `${fmtTime(m.time)} ${String(m.msg).replace(/^[^A-Za-z]+/, '')}`).join(' | ')}` : '',
    closingPrompt,
  ].filter(Boolean)

  try {
    const analysis = await window.postGame.aiAnalysis(lines.join('\n'))
    if (analysis) {
      const clean = analysis.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1').trim()
      el.className = ''
      el.textContent = clean
      // Persist to battle log
      window.postGame.saveLog({ ...d, deathLog: currentData?.deathLog ?? d.deathLog, analysis: clean })   // keep tags clicked while AI ran
    } else {
      // No API key — show a rule-based summary
      const fallback = buildFallbackAnalysis(d)
      el.className = 'no-ai'
      el.textContent = fallback
      window.postGame.saveLog({ ...d, deathLog: currentData?.deathLog ?? d.deathLog, analysis: fallback })
    }
  } catch (err) {
    const errMsg = err.message || 'Unknown API error'
    const fallback = buildFallbackAnalysis(d, errMsg)
    el.className = 'no-ai'
    el.textContent = fallback
    window.postGame.saveLog({ ...d, deathLog: currentData?.deathLog ?? d.deathLog, analysis: fallback })
  }
}

function buildFallbackAnalysis({ result, champion, position, kills, deaths, assists, cspm, gameTime, allyDrakes, enemyDrakes, isARAM }, apiErrorMsg = '') {
  const outcome  = result === 'Win' ? 'won' : result === 'Lose' ? 'lost' : 'finished (result not captured)'
  const csRate   = parseFloat(cspm)
  const parts    = []

  parts.push(`You ${outcome} as ${champion ?? 'your champion'} — ${kills}/${deaths}/${assists} KDA in ${fmtTime(gameTime)}.`)

  if (!isARAM && position !== 'UTILITY' && position !== 'JUNGLE') {
    const csGrade = csRate >= 7.5 ? 'excellent' : csRate >= 6 ? 'solid' : csRate >= 4.5 ? 'average' : 'below average'
    parts.push(`CS rate: ${cspm}/min (${csGrade}).`)
  }

  if (!isARAM) {
    if (allyDrakes > enemyDrakes)       parts.push(`Team controlled Dragon (${allyDrakes}–${enemyDrakes}).`)
    else if (enemyDrakes > allyDrakes)  parts.push(`Enemy had Dragon advantage (${enemyDrakes}–${allyDrakes}).`)
  }

  if (deaths >= 7)
    parts.push('High death count — safer positioning and knowing when to disengage will help.')
  else if (csRate < 5 && position !== 'UTILITY' && position !== 'JUNGLE' && !isARAM)
    parts.push('CS rate needs work — prioritize wave management over trading.')
  else if (result === 'Win' && kills + assists >= deaths * 2)
    parts.push('Positive KDA contributed to the win — keep it up.')

  if (apiErrorMsg) {
    parts.push(`(AI analysis failed: ${apiErrorMsg})`)
  } else {
    parts.push('Add an API key in the AI Setup panel for detailed coaching.')
  }
  return parts.join(' ')
}

function fmtTime(s) {
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}
