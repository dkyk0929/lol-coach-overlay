const POS_SHORT = {
  TOP: 'TOP', JUNGLE: 'JG', MIDDLE: 'MID', BOTTOM: 'BOT', UTILITY: 'SUP', '': '', UNKNOWN: ''
}

const SPELL_NAMES = {
  1:  'Cleanse',  3:  'Exhaust', 4:  'Flash',    6:  'Ghost',
  7:  'Heal',     11: 'Smite',   12: 'Teleport', 13: 'Clarity',
  14: 'Ignite',   21: 'Barrier', 32: 'Mark',     39: 'Mark',
}

const PORTRAIT_BASE = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-icons'

let lastAIPromptKey = null
let aiPending       = false

let csState = null   // latest full cs-update payload
let autoPools      = {}     // auto-detected per-role pools from match history + LCU mastery
let champPools     = {}     // optional manually pinned champs per role
let excludedPools  = {}     // auto-detected champs dismissed by user per role
let prioritizePool = true
let recentChampStats = []   // [{ champion, games, wins, losses, wr }]
let personalBans   = []     // [{ champion, wins, losses, deathsTo }]
let allChampions   = []     // sorted champion names for autocomplete
let poolLoaded     = false

async function ensurePoolLoaded() {
  if (poolLoaded) return
  poolLoaded = true
  try {
    const res = await window.cs.getChampPool()
    if (res) {
      autoPools = res.autoPools ?? {}
      champPools = res.pools ?? {}
      excludedPools = res.excludedPools ?? {}
      prioritizePool = res.prioritizePool !== false
      recentChampStats = Array.isArray(res.champStats) ? res.champStats : []
      personalBans = Array.isArray(res.personalBans) ? res.personalBans : []
      allChampions = Array.isArray(res.allChampions) ? res.allChampions : []
      const cb = document.getElementById('pool-prioritize')
      if (cb) cb.checked = prioritizePool
      const dl = document.getElementById('champ-datalist')
      if (dl && allChampions.length) {
        dl.innerHTML = allChampions.map(c => `<option value="${escapeHtml(c)}"></option>`).join('')
      }
    }
  } catch {}
}

function getPoolKey(pos) {
  return (pos && pos !== 'UNKNOWN') ? pos : 'ALL'
}

// Effective pool combines optional manually pinned champs + auto-detected champs (up to 5 total)
function getEffectivePoolEntries() {
  const key = getPoolKey(csState?.position)
  const pinned = Array.isArray(champPools[key]) ? champPools[key] : []
  const auto   = Array.isArray(autoPools[key])  ? autoPools[key]  : []
  const excl   = new Set((Array.isArray(excludedPools[key]) ? excludedPools[key] : []).map(s => s.toLowerCase()))

  const out = []
  const seen = new Set()
  for (const name of pinned) {
    const lo = name.toLowerCase()
    if (seen.has(lo) || out.length >= 5) continue
    seen.add(lo)
    out.push({ name, source: 'pinned' })
  }
  for (const name of auto) {
    const lo = name.toLowerCase()
    if (seen.has(lo) || excl.has(lo) || out.length >= 5) continue
    seen.add(lo)
    out.push({ name, source: 'auto' })
  }
  return out
}

function getCurrentPool() {
  return getEffectivePoolEntries().map(e => e.name)
}

function renderPoolBar() {
  const short = POS_SHORT[csState?.position] || ''
  const entries = getEffectivePoolEntries()
  const hasAutoOnly = entries.length > 0 && entries.every(e => e.source === 'auto')
  const label = document.getElementById('pool-label')
  if (label) {
    const prefix = hasAutoOnly ? 'Auto' : 'My'
    label.textContent = short ? `${prefix} ${short.toLowerCase()} pool` : `${prefix} pool`
    label.title = hasAutoOnly
      ? 'Auto-detected from your recent games & League Client mastery — click × to dismiss or type to pin'
      : 'Combines your pinned picks and auto-detected comfort champions'
  }

  const chipsEl = document.getElementById('pool-chips')
  if (chipsEl) {
    chipsEl.innerHTML = entries.map((e) => {
      const cls = e.source === 'auto' ? 'pool-chip auto' : 'pool-chip pinned'
      const tip = e.source === 'auto' ? 'Auto-detected comfort pick (click × to dismiss)' : 'Pinned comfort pick (click × to remove)'
      return `<span class="${cls}" title="${tip}">${escapeHtml(e.name)}<button class="pool-rm" data-name="${escapeHtml(e.name)}" data-source="${e.source}" title="Remove">×</button></span>`
    }).join('')
  }

  // Off-pool warning check on hovered or locked champ
  const warnEl = document.getElementById('off-pool-warn')
  if (warnEl) {
    const pool = entries.map(e => e.name)
    const picked = csState?.myLocked || csState?.myHovered
    const inPool = picked && pool.some(c => c.toLowerCase() === picked.toLowerCase())
    if (picked && pool.length > 0 && !inPool) {
      const st = recentChampStats.find(s => s.champion.toLowerCase() === picked.toLowerCase())
      if (st && st.games >= 2 && st.wr != null && st.wr < 45) {
        warnEl.textContent = `⚠ Off-pool ${picked} (${st.wins}W–${st.losses}L)`
        warnEl.className = 'warn-bad'
      } else if (!st && prioritizePool) {
        warnEl.textContent = `ℹ Off-pool: ${picked}`
        warnEl.className = 'warn-info'
      } else {
        warnEl.className = 'hidden'
      }
    } else {
      warnEl.className = 'hidden'
    }
  }
}

async function savePoolAndRefresh() {
  await window.cs.saveChampPool({ pools: champPools, excludedPools, prioritizePool }).catch(() => {})
  renderPoolBar()
  if (csState && !csState.myLocked) {
    lastAIPromptKey = null
    maybeRequestAI(csState)
  }
}

document.getElementById('pool-input').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return
  const input = e.target
  const raw = input.value.trim()
  if (!raw) return
  const key = getPoolKey(csState?.position)
  // Normalize against Data Dragon champion list if exact case-insensitive match exists
  const canonical = allChampions.find(c => c.toLowerCase() === raw.toLowerCase()) ||
    (raw.charAt(0).toUpperCase() + raw.slice(1))

  // If previously dismissed from auto pool, un-dismiss it
  if (Array.isArray(excludedPools[key])) {
    excludedPools[key] = excludedPools[key].filter(c => c.toLowerCase() !== canonical.toLowerCase())
  }
  const list = Array.isArray(champPools[key]) ? [...champPools[key]] : []
  if (!list.some(c => c.toLowerCase() === canonical.toLowerCase()) && list.length < 5) {
    list.push(canonical)
    champPools[key] = list
  }
  input.value = ''
  savePoolAndRefresh()
})

document.getElementById('pool-chips').addEventListener('click', (e) => {
  const btn = e.target.closest('.pool-rm')
  if (!btn) return
  const name = btn.dataset.name
  const source = btn.dataset.source
  const key = getPoolKey(csState?.position)
  if (!name) return
  if (source === 'pinned' && Array.isArray(champPools[key])) {
    champPools[key] = champPools[key].filter(c => c.toLowerCase() !== name.toLowerCase())
  }
  if (source === 'auto') {
    const excl = Array.isArray(excludedPools[key]) ? [...excludedPools[key]] : []
    if (!excl.some(c => c.toLowerCase() === name.toLowerCase())) excl.push(name)
    excludedPools[key] = excl
  }
  savePoolAndRefresh()
})

document.getElementById('pool-prioritize').addEventListener('change', (e) => {
  prioritizePool = !!e.target.checked
  savePoolAndRefresh()
})

window.cs.onUpdate(async (state) => {
  await ensurePoolLoaded()
  csState = state
  renderHeader(state)
  renderTeams(state)
  renderPoolBar()
  maybeRequestAI(state)
})

function renderHeader({ position, bans }) {
  const pos = POS_SHORT[position] ?? ''
  document.getElementById('role-label').textContent =
    pos ? `Champ select · ${pos.charAt(0) + pos.slice(1).toLowerCase()}` : 'Champ select'
  document.getElementById('bans-label').textContent =
    bans.length ? `Bans: ${bans.join(', ')}` : ''

  const banEl = document.getElementById('ban-idea')
  if (banEl) {
    const bannedSet = new Set((bans ?? []).map(b => b.toLowerCase()))
    const topBan = personalBans.find(b => !bannedSet.has(b.champion.toLowerCase()))
    if (topBan) {
      const rec = topBan.games > 0 ? `${topBan.wins}W–${topBan.losses}L` : `${topBan.deathsTo} deaths`
      banEl.textContent = `Ban idea: ${topBan.champion} (${rec})`
      banEl.title = `Personal tough matchup from your recent games (${topBan.wins}W–${topBan.losses}L, ${topBan.deathsTo} deaths to ${topBan.champion})`
      banEl.classList.remove('hidden')
    } else {
      banEl.classList.add('hidden')
    }
  }
}

function renderTeams({ myTeam, theirTeam, myLocked }) {
  document.getElementById('ally-list').innerHTML  = myTeam.map(p => playerRow(p, true,  myLocked)).join('')
  document.getElementById('enemy-list').innerHTML = theirTeam.map(p => playerRow(p, false, null)).join('')
}

function playerRow(p, isAlly, myLocked) {
  const posKey = POS_SHORT[p.position] ?? ''
  const isMe   = isAlly && p.isMe
  const champ  = p.champion
  const cid    = p.championId

  const rowClass = isAlly ? 'player-row' : 'player-row enemy-row'

  let champClass = 'champ-name'
  let champText  = champ ?? '—'
  if (!champ)    { champClass += ' empty'; champText = '—' }
  else if (isMe) { champClass += ' me' }
  else           { champClass += ' locked' }

  let portraitEl
  if (cid && cid > 0) {
    const pClass = `portrait${isMe ? ' me' : champ ? ' locked' : ''}`
    portraitEl = `<img class="${pClass}" src="${PORTRAIT_BASE}/${cid}.png"
      onerror="this.outerHTML='<div class=\\'portrait-placeholder\\'></div>'">`
  } else {
    portraitEl = `<div class="portrait-placeholder"></div>`
  }

  const posPill = posKey
    ? `<span class="pos-pill pos-${posKey}">${posKey}</span>`
    : ''

  const spellPill = (id) => {
    const name = SPELL_NAMES[id]
    if (!name) return ''
    const cls = `spell-pill spell-${name.toLowerCase()}`
    return `<span class="${cls}">${name}</span>`
  }
  const spells = (p.spell1 || p.spell2)
    ? `<div class="spell-line">${spellPill(p.spell1)}${spellPill(p.spell2)}</div>`
    : ''

  return `<div class="${rowClass}">
    ${portraitEl}
    <div class="player-info">
      <div class="name-line">
        <span class="${champClass}">${isMe ? '▶ ' : ''}${champText}</span>
        ${posPill}
      </div>
      ${spells}
    </div>
  </div>`
}

// Parses "1. ChampName — reason" lines (also tolerates a plain "-" instead of an em dash)
function parsePicks(text) {
  const picks = []
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*\d+[.):]?\s*([\w' .]+?)\s*[—–-]\s*(.+?)\s*$/)
    if (m) picks.push({ champion: m[1].trim(), reason: m[2].trim() })
  }
  return picks
}

// Champions the player swapped out this champ select (lowercase → display name).
// The window is recreated per champ select, so this resets on its own.
const dismissedPicks = new Map()
let shownPicks     = []     // [{champion, reason} | {loading:true} | {note}] — one entry per card
let lastPromptCtx  = null   // draft context reused when asking for a single replacement

function pickCard(p, idx) {
  if (p.loading) return `<div class="pick-card loading"><div class="pick-name">…</div><div class="pick-reason">Finding another pick</div></div>`
  if (p.note)    return `<div class="pick-card note"><div class="pick-reason">${escapeHtml(p.note)}</div></div>`
  return `<div class="pick-card swappable" data-idx="${idx}" title="Click to swap for a different pick">
    <div class="pick-name">${escapeHtml(p.champion)}</div>
    <div class="pick-reason">${escapeHtml(p.reason)}</div>
  </div>`
}

function renderPicks() {
  document.getElementById('ai-cards').innerHTML = shownPicks.map(pickCard).join('')
}

function buildPickPrompt(ctx, count, shownNames) {
  const { posName, allyPicks, enemyPicks, bans, comfortPool, useComfortPool } = ctx
  const dismissed = [...dismissedPicks.values()]
  const avoid = [...new Set([...dismissed, ...shownNames])]
  const poolLine = (useComfortPool && comfortPool?.length)
    ? `My comfort champion pool for ${posName}: ${comfortPool.join(', ')}. Prioritize recommending available champions from my comfort pool first when they fit the draft; only suggest outside my pool to fill remaining slots.`
    : ''
  return [
    `Champion select. My role: ${posName}`,
    allyPicks.length  ? `Ally picks so far:  ${allyPicks.join(', ')}` : 'Ally picks: none yet',
    enemyPicks.length ? `Enemy picks so far: ${enemyPicks.join(', ')}` : 'Enemy picks: none yet',
    bans.length       ? `Bans: ${bans.join(', ')}` : 'Bans: none yet',
    poolLine,
    avoid.length      ? `Do not recommend: ${avoid.join(', ')}` : '',
    `Recommend ${count} champion${count === 1 ? '' : 's'} for ${posName} that counter the enemy and synergize with allies.`,
  ].filter(Boolean).join('\n')
}

// Clicking a card dismisses that champion and swaps in one fresh recommendation,
// keeping the other cards where they are.
async function swapPick(idx) {
  const old = shownPicks[idx]
  if (!old || old.loading || old.note || !lastPromptCtx) return

  dismissedPicks.set(old.champion.toLowerCase(), old.champion)
  const slot = { loading: true }
  shownPicks[idx] = slot
  renderPicks()

  const stillShown = () => shownPicks.filter(p => p.champion).map(p => p.champion)
  let replacement = null
  try {
    const result = await window.cs.aiRecommend(buildPickPrompt(lastPromptCtx, 1, stillShown()))
    const candidate = result ? parsePicks(result)[0] : null
    const key = candidate?.champion.toLowerCase()
    const taken = shownPicks.some(p => p.champion && p.champion.toLowerCase() === key)
    if (candidate && !dismissedPicks.has(key) && !taken) replacement = candidate
  } catch { /* falls through to the note below */ }

  // The draft may have changed (cards reset, or you locked in) while we waited
  const at = shownPicks.indexOf(slot)
  if (at === -1) return
  shownPicks[at] = replacement ?? { note: 'No other suggestion right now' }
  renderPicks()
}

document.getElementById('ai-cards').addEventListener('click', (e) => {
  const card = e.target.closest('.pick-card.swappable')
  if (card) swapPick(Number(card.dataset.idx))
})

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// ── AI recommendations ────────────────────────────────────────────────────────
async function maybeRequestAI({ position, myTeam, theirTeam, bans, myLocked }) {
  if (aiPending) return

  const enemyPicks = theirTeam.filter(p => p.champion).map(p => p.champion)
  if (!position || position === 'UNKNOWN' || enemyPicks.length < 1) return

  if (myLocked) {
    const el = document.getElementById('ai-content')
    if (!el.classList.contains('locked-in')) {
      el.className   = 'locked-in'
      el.textContent = `✓ Locked in: ${myLocked}`
      el.style.color = ''
      shownPicks = []
      renderPicks()
    }
    return
  }

  const allyPicks = myTeam.filter(p => p.champion && !p.isMe).map(p => p.champion)
  const comfortPool = getCurrentPool()
  const promptKey = `${position}|${allyPicks.join(',')}|${enemyPicks.join(',')}|${bans.join(',')}|${prioritizePool ? comfortPool.join(',') : ''}`
  if (promptKey === lastAIPromptKey) return
  lastAIPromptKey = promptKey

  const el       = document.getElementById('ai-content')
  el.className   = 'loading'
  el.style.color = ''
  el.textContent = '✦ Asking AI for picks...'
  shownPicks = []
  renderPicks()

  const posName = { TOP:'Top', JUNGLE:'Jungle', MIDDLE:'Mid', BOTTOM:'Bot', UTILITY:'Support' }[position] ?? position
  lastPromptCtx = { posName, allyPicks, enemyPicks, bans, comfortPool, useComfortPool: prioritizePool }

  aiPending = true
  try {
    const result = await window.cs.aiRecommend(buildPickPrompt(lastPromptCtx, 3, []))
    if (result) {
      const picks = parsePicks(result).filter(p => !dismissedPicks.has(p.champion.toLowerCase()))
      if (picks.length) {
        el.textContent = ''
        el.className   = 'hidden'
        shownPicks = picks
        renderPicks()
      } else {
        // Fallback: AI didn't follow the expected format — show raw text rather than nothing
        el.className   = ''
        el.style.color = '#7ee8f5'
        el.textContent = '✦ ' + result
      }
    } else {
      el.className   = 'waiting'
      el.textContent = 'AI picks need a key: open AI on the bar'
    }
  } catch (err) {
    el.className   = 'waiting'
    el.textContent = `AI error: ${err.message || 'Could not reach AI'}`
  } finally {
    aiPending = false
  }
}

