// ── DOM refs ────────────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id)
const waitingScreen = $('waiting-screen')
const gameScreen    = $('game-screen')
const focusText     = $('focus-text')
const appEl         = $('app')

// ── Opacity system ───────────────────────────────────────────────────────────
// Set from Settings → Bar options (saved in config). localStorage is only the first-run
// fallback so existing users keep the value they picked on the old bar slider.
let opacityValue = parseInt(localStorage.getItem('opacityValue2') ?? '100')

function applyOpacity(val) {
  if (Number.isFinite(val)) opacityValue = Math.min(100, Math.max(20, Math.round(val)))
  const active = opacityValue / 100
  document.documentElement.style.setProperty('--active-opacity', active)
  document.documentElement.style.setProperty('--dimmed-opacity', active) // no auto-dim
  localStorage.setItem('opacityValue2', opacityValue)
}
window.lolCoach.onPreviewOpacity?.((v) => applyOpacity(v))   // live while dragging the Settings slider

// ── TTS / Voice system ───────────────────────────────────────────────────────
let ttsMuted = false
let bestVoice = null
let voicePrefs = { name: '', rate: 1.06, volume: 0.95 }
let repickVoice = () => {}

function initVoice() {
  const pick = () => {
    const voices = window.speechSynthesis.getVoices()
    if (!voices.length) return
    // Prefer low-latency local English voices so TTS never lags behind live events
    const localEnUS = voices.find(v => v.localService && v.lang === 'en-US')
    const localEn   = voices.find(v => v.localService && v.lang.startsWith('en'))
    const enUS      = voices.find(v => v.lang === 'en-US')
    const enAny     = voices.find(v => v.lang.startsWith('en'))
    bestVoice = localEnUS || localEn || enUS || enAny || voices[0]
    const chosen = voicePrefs.name && voices.find(v => v.name === voicePrefs.name)
    if (chosen) bestVoice = chosen
  }
  repickVoice = pick
  pick()
  window.speechSynthesis.onvoiceschanged = pick
}

initVoice()

function sanitizeForTTS(text) {
  return text
    .replace(/\brespawn(s|ed|ing)?\b/gi, 'back up')
    .replace(/\brespawned\b/gi, 'back up')
    .replace(/\bjg\b/gi, 'jungle')
    .replace(/\badc\b/gi, 'marksman')
    .replace(/\bcs\b/gi, 'CS')
    .replace(/\bkda\b/gi, 'K D A')
    .replace(/\bbaron\b/gi, 'Baron')
    .replace(/\brift herald\b/gi, 'Rift Herald')
    .replace(/[⚠✅📍🗡🔥🛡👁💀🐉🟣⚔⚡✦●—·🛍💰⏳]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

let currentSpeechUrgent = false
function speak(text, urgent = false) {
  if (ttsMuted || !window.speechSynthesis) return
  if (urgent) {
    window.speechSynthesis.cancel()
  } else if (window.speechSynthesis.speaking) {
    // Never pile up a multi-item backlog: if an urgent callout is speaking, drop
    // low-priority speech; if a routine tip is speaking, interrupt it for the new event.
    if (currentSpeechUrgent) return
    window.speechSynthesis.cancel()
  }
  const utt   = new SpeechSynthesisUtterance(sanitizeForTTS(text))
  utt.voice   = bestVoice
  utt.rate    = voicePrefs.rate
  utt.pitch   = 1.0
  utt.volume  = voicePrefs.volume
  currentSpeechUrgent = urgent
  utt.onend   = () => { currentSpeechUrgent = false }
  utt.onerror = () => { currentSpeechUrgent = false }
  window.speechSynthesis.speak(utt)
}

function isCoachStatementRelevant(text, apiElapsedTime = 0) {
  if (state.isARAM) return true;

  const lowerText = text.toLowerCase();
  
  // Parse relative time mentions, e.g. "in 30s", "in 30 seconds", "in 1 minute", "in 1m"
  const relativeTimeRegex = /(\d+)\s*(seconds?|secs?|s|minutes?|mins?|m)\b/gi;
  let match;
  let mentionedTimeSec = null;

  while ((match = relativeTimeRegex.exec(lowerText)) !== null) {
    const value = parseInt(match[1], 10);
    const unit = match[2].toLowerCase();
    if (unit.startsWith('m')) {
      mentionedTimeSec = value * 60;
    } else {
      mentionedTimeSec = value;
    }
    break; // Only check the first relative time mention
  }

  // A window this tight is unusable by the time it's rendered and spoken —
  // reject outright regardless of how fast the API call itself was, since
  // rendering + TTS add their own real-world delay on top of the round trip.
  if (mentionedTimeSec !== null && mentionedTimeSec <= 5) {
    console.log(`[Relevance Filter] Rejected — window too tight to act on (${mentionedTimeSec}s): "${text}"`);
    return false;
  }

  // If a short relative time is mentioned (e.g. under 45 seconds),
  // and the API request itself took longer than 10 seconds,
  // reject if the API latency is significant relative to the time mentioned.
  if (mentionedTimeSec !== null && mentionedTimeSec <= 45 && apiElapsedTime > 10) {
    console.log(`[Relevance Filter] Rejected short time advice due to API latency (${Math.round(apiElapsedTime)}s): "${text}"`);
    return false;
  }

  // Parse absolute times, e.g. "at 20:00", "at 15:30"
  const absoluteTimeRegex = /\b(\d{1,2}):(\d{2})\b/gi;
  let absMatch = absoluteTimeRegex.exec(lowerText);
  let mentionedAbsoluteSec = null;
  if (absMatch) {
    const mins = parseInt(absMatch[1], 10);
    const secs = parseInt(absMatch[2], 10);
    mentionedAbsoluteSec = mins * 60 + secs;
  }

  // Generic "already happened" check — applies to ANY absolute time mention,
  // not just Dragon/Baron. If the AI names a clock time already in the past,
  // it's stale no matter what it's talking about.
  if (mentionedAbsoluteSec !== null && state.gameTime > mentionedAbsoluteSec + 5) {
    console.log(`[Relevance Filter] Rejected — absolute time ${fmtTime(mentionedAbsoluteSec)} has already passed: "${text}"`);
    return false;
  }

  if (state.isARAM) {
    const invalidAramWords = /\b(dragon|drake|baron|grub|grubs|herald|scuttle|scuttler|jungle|jungler|roam|roaming)\b/i
    if (invalidAramWords.test(lowerText)) {
      console.log(`[Relevance Filter] Rejected ARAM invalid objective/jungle advice: "${text}"`)
      return false
    }
  }

  const hasDragon = lowerText.includes('dragon') || lowerText.includes('drake');
  const hasBaron = lowerText.includes('baron');
  const hasGrubs = lowerText.includes('grub');
  const hasHerald = lowerText.includes('herald');

  // Void Grubs and Rift Herald are one-time objectives with a hard despawn —
  // once that window's closed, any mention of them is stale by definition.
  if ((hasGrubs || hasHerald) && state.isSwiftplay) {
    console.log(`[Relevance Filter] Rejected — Swiftplay has no Void Grubs or Rift Herald: "${text}"`);
    return false;
  }
  if (hasGrubs && state.gameTime > 495) {
    console.log(`[Relevance Filter] Rejected — Void Grubs window already closed: "${text}"`);
    return false;
  }
  if (hasHerald && state.gameTime > 915) {
    console.log(`[Relevance Filter] Rejected — Rift Herald window already closed: "${text}"`);
    return false;
  }

  // Generic champion life/death staleness — catches any named champion whose
  // dead/alive/respawning status the AI got wrong by the time the response
  // came back, not just Dragon/Baron. Live status comes from state.allPlayers,
  // which the poll loop keeps fresh independent of the AI round trip.
  const deathWords  = /\b(is dead|currently dead|dead right now|dying|respawning|respawns in)\b/i;
  const aliveWords  = /\b(alive|respawned|back (?:up|in lane)|returned)\b/i;
  for (const p of state.allPlayers ?? []) {
    const champLower = p.championName?.toLowerCase();
    if (!champLower || !lowerText.includes(champLower)) continue;

    if (deathWords.test(lowerText) && !aliveWords.test(lowerText) && !p.isDead) {
      console.log(`[Relevance Filter] Rejected — ${p.championName} is alive now, but AI said: "${text}"`);
      return false;
    }
    if (aliveWords.test(lowerText) && p.isDead) {
      console.log(`[Relevance Filter] Rejected — ${p.championName} is dead now, but AI said: "${text}"`);
      return false;
    }
    // If a respawn timer was quoted, check it against the real one.
    if (p.isDead && mentionedTimeSec !== null && Math.abs((p.respawnTimer ?? 0) - mentionedTimeSec) > 10) {
      console.log(`[Relevance Filter] Rejected — ${p.championName} respawns in ${Math.round(p.respawnTimer ?? 0)}s, but AI said ${mentionedTimeSec}s: "${text}"`);
      return false;
    }
  }

  if (hasDragon) {
    const dragonLeft = state.nextDragonSpawn - state.gameTime;

    if (mentionedTimeSec !== null) {
      if (dragonLeft <= 0) {
        console.log(`[Relevance Filter] Rejected dragon advice: dragon is already alive, but AI said: "${text}"`);
        return false;
      }
      if (Math.abs(dragonLeft - mentionedTimeSec) > 15) {
        console.log(`[Relevance Filter] Rejected dragon advice: dragon spawns in ${Math.round(dragonLeft)}s, but AI said relative ${mentionedTimeSec}s: "${text}"`);
        return false;
      }
    }

    // Already-passed case is caught by the generic absolute-time check above.
    if (mentionedAbsoluteSec !== null && Math.abs(state.nextDragonSpawn - mentionedAbsoluteSec) > 20) {
      console.log(`[Relevance Filter] Rejected dragon advice: next spawn is at ${fmtTime(state.nextDragonSpawn)}, but AI said absolute ${fmtTime(mentionedAbsoluteSec)}: "${text}"`);
      return false;
    }
  }

  if (hasBaron) {
    const baronLeft = state.nextBaronSpawn - state.gameTime;

    if (mentionedTimeSec !== null) {
      if (baronLeft <= 0) {
        console.log(`[Relevance Filter] Rejected baron advice: baron is already alive, but AI said: "${text}"`);
        return false;
      }
      if (Math.abs(baronLeft - mentionedTimeSec) > 20) {
        console.log(`[Relevance Filter] Rejected baron advice: baron spawns in ${Math.round(baronLeft)}s, but AI said relative ${mentionedTimeSec}s: "${text}"`);
        return false;
      }
    }

    // Already-passed case is caught by the generic absolute-time check above.
    if (mentionedAbsoluteSec !== null) {
      if (Math.abs(state.nextBaronSpawn - mentionedAbsoluteSec) > 20) {
        console.log(`[Relevance Filter] Rejected baron advice: next spawn is at ${fmtTime(state.nextBaronSpawn)}, but AI said absolute ${fmtTime(mentionedAbsoluteSec)}: "${text}"`);
        return false;
      }
    }
  }

  return true;
}

function setTTSMuted(muted, notify = true) {
  ttsMuted = !!muted
  const btn = $('btn-tts')
  if (muted) {
    btn.textContent = '🔇'
    btn.classList.add('muted')
    window.speechSynthesis.cancel()
  } else {
    btn.textContent = '🔊'
    btn.classList.remove('muted')
  }
  if (notify) window.lolCoach.notifyTtsMuted(muted)
}

// Control panel can toggle TTS and climb-mode preferences remotely
let overlayPrefs = { minimapChime: true, quietClimbMode: false, clickThrough: true, autoHideMenu: true, barParts: { jg: true, cs: true, drake: true, coach: true } }
let currentActiveDrill = null

window.lolCoach.onSetTtsMuted((muted) => setTTSMuted(muted, false))
window.lolCoach.onTestMinimapChime?.(() => playMinimapChime(true))
function applyBarPrefs(p) {
  if (!p) return
  if (typeof p.ttsMuted === 'boolean' && p.ttsMuted !== ttsMuted) setTTSMuted(p.ttsMuted, false)   // saved mute state from main
  overlayPrefs.minimapChime = !!p.minimapChime
  overlayPrefs.quietClimbMode = !!p.quietClimbMode
  overlayPrefs.clickThrough = p.clickThrough !== false
  overlayPrefs.autoHideMenu = p.autoHideMenu !== false
  if (p.voice) { voicePrefs = { ...voicePrefs, ...p.voice }; repickVoice() }
  if (Number.isFinite(p.barOpacity)) applyOpacity(p.barOpacity)
  else window.lolCoach.setBarOpacity?.(opacityValue)
  overlayPrefs.barParts = { jg: true, cs: true, drake: true, coach: true, ...(p.barParts || {}) }
  const b = document.body
  b.classList.toggle('clickthrough', overlayPrefs.clickThrough)
  for (const k of ['jg', 'cs', 'drake', 'coach']) b.classList.toggle('hide-' + k, overlayPrefs.barParts[k] === false)
  // Click-through off → normal window; on → start ignoring the mouse until a control is hovered
  barIgnoring = null                      // force a resync with the window
  setBarIgnoring(!!overlayPrefs.clickThrough)
}
window.lolCoach.onOverlayPrefs?.(applyBarPrefs)
window.lolCoach.getOverlayState?.().then(applyBarPrefs).catch(() => {})

// ── Click-through: clicks pass to the game except over bar controls ──────────
const INTERACTIVE_SEL = 'button, input, #drag-grip, #ctrl-tab'
let barIgnoring = null
function setBarIgnoring(v) {
  if (barIgnoring === v) return
  barIgnoring = v
  window.lolCoach.setBarMouse?.(v)
}
document.addEventListener('mousemove', (e) => {
  if (!overlayPrefs.clickThrough || dragging) return
  setBarIgnoring(!e.target.closest?.(INTERACTIVE_SEL))
})
document.addEventListener('mouseleave', () => { if (overlayPrefs.clickThrough && !dragging) setBarIgnoring(true) })
// Cursor position polled by the main process (works even while the game has focus)
window.lolCoach.onBarCursor?.((pt) => {
  if (!overlayPrefs.clickThrough) return
  if (dragging) { if (Date.now() - lastDragMove > 1200) forceEndDrag(); else return }
  if (!pt) return setBarIgnoring(true)
  const el = document.elementFromPoint(pt.x, pt.y)
  setBarIgnoring(!el?.closest?.(INTERACTIVE_SEL))
})

// Menu edge tab: collapses / expands the right-side menu (remembered between sessions)
const ctrlTab = $('ctrl-tab')
function setMenuCollapsed(on) {
  document.body.classList.toggle('menu-collapsed', !!on)
  localStorage.setItem('menuCollapsed', on ? '1' : '0')
  ctrlTab.textContent = on ? '‹' : '›'
  ctrlTab.title = on ? 'Show menu (Trends, Dashboard, Settings…)' : 'Hide menu'
}
setMenuCollapsed(localStorage.getItem('menuCollapsed') === '1')
ctrlTab.addEventListener('click', () => setMenuCollapsed(!document.body.classList.contains('menu-collapsed')))

// Auto-hide: fold the menu at game start; reopen after the game only if auto-hide was what closed it
let menuAutoHidden = false
function autoHideMenuForGame() {
  if (!overlayPrefs.autoHideMenu) return
  menuAutoHidden = true
  setMenuCollapsed(true)
}
function restoreMenuAfterGame() {
  if (!overlayPrefs.autoHideMenu || !menuAutoHidden) return   // only after a game it hid the menu for
  menuAutoHidden = false
  setMenuCollapsed(false)
}

// Collapse: global hotkeys don't reach League in game, so the grip itself (always clickable) toggles a tiny bar
function setCollapsed(on) {
  document.body.classList.toggle('collapsed', !!on)
  localStorage.setItem('barCollapsed', on ? '1' : '0')
  $('drag-grip').title = on ? 'Click to expand the bar · drag to move' : 'Drag to move · click to collapse the bar'
}
setCollapsed(localStorage.getItem('barCollapsed') === '1')

// Manual drag via the grip (OS drag regions don't work while click-through)
let dragging = false
let dragEndFn = null
let lastDragMove = 0
function forceEndDrag() { if (dragEndFn) dragEndFn(false) }
$('drag-grip').addEventListener('mousedown', (e) => {
  if (e.button !== 0) return
  forceEndDrag()
  dragging = true
  lastDragMove = Date.now()
  const sx = e.screenX, sy = e.screenY
  window.lolCoach.barDragStart()
  let moved = false
  const move = (ev) => {
    if (ev.buttons === 0) return end(true)   // button released outside the window: finish the drag
    lastDragMove = Date.now()
    if (Math.abs(ev.screenX - sx) + Math.abs(ev.screenY - sy) > 4) moved = true
    if (moved) window.lolCoach.barDragMove(ev.screenX - sx, ev.screenY - sy)
  }
  const up = () => end(true)
  function end(clean) {
    if (!dragging) return
    dragging = false
    dragEndFn = null
    window.lolCoach.barDragEnd()
    document.removeEventListener('mousemove', move)
    document.removeEventListener('mouseup', up)
    window.removeEventListener('blur', up)
    if (clean && !moved) setCollapsed(!document.body.classList.contains('collapsed')) // a click (no drag) collapses/expands
    barIgnoring = null                         // re-evaluate what is under the cursor
  }
  dragEndFn = end
  document.addEventListener('mousemove', move)
  document.addEventListener('mouseup', up)
  window.addEventListener('blur', up)
})

$('btn-tts').addEventListener('click', () => setTTSMuted(!ttsMuted))

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 'm') { e.preventDefault(); setTTSMuted(!ttsMuted) }
})

// ── State ───────────────────────────────────────────────────────────────────
let state = freshState()

function freshState() {
  return {
    running: false,
    gameTime: 0,
    activeName: '',
    allPlayers: [],
    prevLevel: 0,
    prevItemCount: 0,
    shownTimeline: new Set(),
    respawnAlerted: new Set(),
    seenEventIds: new Set(),
    currentFocus: '',
    alertLog: [],
    myChampion: null,
    myPosition: null,
    cs: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    currentGold: 0,
    allyTeam: [],
    enemyTeam: [],
    allyDrakes: 0,
    enemyDrakes: 0,
    justDied: false,
    lastAICallAt: -999,
    aiEnabled: false,
    gamePlanFired: false,
    matchupBriefFired: false,
    matchupBrief: null,
    lastVisionReminderAt: -999,
    gamePlanShowing: false,
    enemyDeadPrev: {},
    enemyLastSeen: {},
    missingAlertAt: {},
    enemyItemSets: {},
    recallAlertedAt: {},
    objJgAlertedAt: {},
    csDeltaHistory: [],
    nextDragonSpawn: 300,
    nextDragonIsElder: false,
    isSwiftplay: false,
    nextBaronSpawn: 1200,
    isARAM: false,
    unsupportedMode: false,
    aiMessageAt: -999,
    gameResult: null,
    alertLogFull: [],
    targetCS: 7.0,
    recentGameEvents: [],
    roamAlerts: new Set(),
    laneOpponentWasDead: false,
    opponentPrevItems: [],
    enemyNotedItems: {},
    baronBuffUntil: 0,
    baronBuffAlly: false,
    elderBuffUntil: 0,
    elderBuffAlly: false,
    buffExpiryAlerted: new Set(),
    pocketGoldAlerted: new Set(),
    lastOverstayAlertAt: -999,
    fedEnemyAlerted: new Set(),
    myStreak: 0,
    myStreakAlerted: false,
    enemyDamageSplit: '',
    enemyTpCount: 0,
    matchId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    deathLog: [],
    allKills: [],
    csAt15: null,
    activeDrill: currentActiveDrill,
    lastMinimapChimeAt: 90,
    shownHints: new Set(),
    // Champion intel (playbook + scouting cards) and what the playbook goal needs measured
    intel: null,
    intelCheckedAt: -999,
    intelSnapshot: null,
    intelSeen: new Set(),
    intelEventIds: new Set(),
    intelMoments: [],
    learning: false,
    goalShown: false,
    level6At: null,
    csAt10: null,
    visionScore: null,
    takedowns: [],
    jungler: {
      name: null, champion: null, level: 1,
      isDead: false, lastSeenTime: 0, lastSeenSide: null,
      unseenAlertAt: 0,
    },
  }
}


// ── Hover to un-dim ──────────────────────────────────────────────────────────
// Window is always interactive — no pass-through toggling needed.
// Just remove the dim when the cursor enters, re-apply when it leaves.
document.addEventListener('mouseenter', () => appEl.classList.remove('dimmed'))
document.addEventListener('mouseleave', () => { if (state.running) appEl.classList.add('dimmed') })

// ── Icon grid buttons ─────────────────────────────────────────────────────────
$('btn-log').addEventListener('click',     () => window.lolCoach.toggleBattleLog('trends'))
$('btn-coffee').addEventListener('click',  () => window.lolCoach.openUrl('https://buymeacoffee.com/bdannykimt'))
const btnInfo = $('btn-info')
if (localStorage.getItem('settingsSeen32') !== '1') btnInfo.classList.add('attention')
btnInfo.addEventListener('click', () => {
  localStorage.setItem('settingsSeen32', '1')
  btnInfo.classList.remove('attention')
  window.lolCoach.toggleInfoWindow()
})
$('btn-dashboard').addEventListener('click', () => window.lolCoach.toggleDashboard())

// ── Window controls ───────────────────────────────────────────────────────────
$('btn-minimize').addEventListener('click', () => window.lolCoach.minimizeWindow())
$('btn-close').addEventListener('click',    () => window.lolCoach.closeWindow())

// ── Back button ───────────────────────────────────────────────────────────────
const backBtn = $('back-btn')
backBtn.addEventListener('click', () => {
  restoreMenuAfterGame()
  gameScreen.classList.add('hidden')
  waitingScreen.classList.remove('hidden')
  backBtn.classList.add('hidden')
  appEl.classList.remove('dimmed')
  refreshSessionGuard()
})

// ── Waiting-screen Session & Tilt Guardrail ──────────────────────────────────
function esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])) }

function renderSessionGuard(guard) {
  const pill = $('session-pill')
  if (guard?.activeDrill) currentActiveDrill = guard.activeDrill
  if (!pill) return
  if (!guard || (!guard.active && !guard.activeDrill)) {
    pill.classList.add('hidden')
    return
  }
  if (guard.active) {
    pill.className = guard.tiltLevel && guard.tiltLevel !== 'none' ? `tilt-${guard.tiltLevel}` : ''
    const icon = guard.tiltLevel === 'warning' ? '⚠ ' : guard.tiltLevel === 'hot' ? '🔥 ' : ''
    const subLine = guard.tip
      ? guard.tip
      : (guard.activeDrill?.title ? `🎯 Drill: ${guard.activeDrill.title}` : '')
    pill.innerHTML = `<span class="sess-main">${icon}${esc(guard.label)}</span>` +
      (subLine ? `<span class="sess-tip">${esc(subLine)}</span>` : '')
  } else if (guard.activeDrill?.title) {
    pill.className = ''
    pill.innerHTML = `<span class="sess-main">🎯 NEXT DRILL</span><span class="sess-tip">${esc(guard.activeDrill.title)}</span>`
  }
}

function refreshSessionGuard() {
  window.lolCoach.getSessionGuard?.().then(renderSessionGuard).catch(() => {})
}

// ── AI setup popup ────────────────────────────────────────────────────────────
function setAiActive(active) {
  state.aiEnabled = active
  const btn = $('btn-ai')
  if (active) {
    btn.classList.add('active')
    btn.title = 'AI Coaching active — click to manage'
  } else {
    btn.classList.remove('active')
    btn.title = 'Set up AI Coaching'
  }
}

async function initApiKeyUI() {
  const hasKey = await window.lolCoach.hasApiKey()
  setAiActive(hasKey)
}

$('btn-ai').addEventListener('click', () => window.lolCoach.toggleAiSetup())
window.lolCoach.onAiKeySaved(() => setAiActive(true))

initApiKeyUI()
applyOpacity()
refreshSessionGuard()
window.lolCoach.getVersion().then(v => {
  const el = document.querySelector('.waiting-version')
  if (el) el.textContent = `v${v}`
})

// ── Window controls already wired above in controls hover zone ───────────────

// ── IPC: game data ────────────────────────────────────────────────────────────
window.lolCoach.onGameData((data) => {
  if (!data?.gameData) return

  const { gameData, activePlayer, allPlayers, events } = data

  if (!state.running) {
    const aiEnabled  = state.aiEnabled
    state            = freshState()
    state.running    = true
    state.aiEnabled  = aiEnabled
    state.activeName = activePlayer?.summonerName || activePlayer?.riotId || activePlayer?.riotIdGameName || ''
    waitingScreen.classList.add('hidden')
    gameScreen.classList.remove('hidden')
    autoHideMenuForGame()
    appEl.classList.add('dimmed')
  }

  // Swiftplay runs on Summoner's Rift (map 11); its gameMode may not read 'CLASSIC'
  const isRiftMap = gameData.mapNumber === 11 || /summoner|map11/i.test(gameData.mapName || '')
  const isSwiftplay = /swift/i.test(gameData.gameMode || '') || data.swiftplay === true
  if (isSwiftplay && !state.isSwiftplay) {
    state.isSwiftplay = true
    if (state.nextBaronSpawn === CLASSIC_BARON_AT) state.nextBaronSpawn = SWIFT_BARON_AT
  }
  const isAramDetected = (
    gameData.gameMode?.toUpperCase().includes('ARAM') ||
    gameData.mapName?.toLowerCase().includes('howling') ||
    gameData.mapName?.toLowerCase().includes('map12') ||
    gameData.mapNumber === 12 ||
    // Position-less lobbies look like ARAM, but Summoner's Rift (map 11, incl. Swiftplay) has no roles assigned
    (!isRiftMap && allPlayers && allPlayers.length >= 8 && allPlayers.every(p => !p.position || p.position === 'NONE' || p.position === ''))
  )

  if (!state.isARAM && isAramDetected) {
    state.isARAM = true
    $('jg-last').textContent  = 'ARAM'
    $('jg-threat').textContent = ''
    $('drake-icon').textContent = '⚔'
    $('ally-drakes').textContent = ''
    $('enemy-drakes').textContent = ''
    document.querySelector('.drake-sep').textContent = ''
    $('obj-countdown').textContent = ''
  }

  // Anything that isn't ARAM or modern Summoner's Rift (e.g. League Classic,
  // which uses old-school objective/item rules we don't track) gets disabled
  // rather than risk confidently giving wrong advice. Only acts on a positive
  // detection — a blank gameMode on an early tick never triggers this, so a
  // real SR/ARAM game can't get falsely locked out by incomplete first-tick data.
  if (!state.unsupportedMode && !state.isARAM && gameData.gameMode && gameData.gameMode !== 'CLASSIC' && !isSwiftplay && !(isRiftMap && /^(CLASSIC|SWIFTPLAY)$/i.test(gameData.gameMode))) {
    state.unsupportedMode = true
    restoreMenuAfterGame()
    console.log('Unsupported game mode detected, disabling tracking:', gameData.gameMode, gameData.mapName, gameData.mapNumber)
    gameScreen.classList.add('hidden')
    waitingScreen.classList.remove('hidden')
    const sub = document.querySelector('.waiting-sub')
    if (sub) sub.textContent = `Unsupported mode (${gameData.gameMode}) — coaching disabled`
  }
  if (state.unsupportedMode) return

  state.gameTime   = gameData.gameTime
  state.allPlayers = allPlayers
  state.currentGold = activePlayer.currentGold ?? 0

  if (state.gamePlanShowing && gameData.gameTime > 15) {
    state.gamePlanShowing = false
    window.lolCoach.dismissCenterNotif()
  }

  const activeName = activePlayer?.summonerName || activePlayer?.riotId || activePlayer?.riotIdGameName || state.activeName
  if (activeName && !state.activeName) state.activeName = activeName
  const me      = findMe(allPlayers, activePlayer)
  const cs      = me?.scores?.creepScore ?? 0
  const kills   = me?.scores?.kills      ?? 0
  const deaths  = me?.scores?.deaths     ?? 0
  const assists = me?.scores?.assists    ?? 0
  const level   = activePlayer.level ?? 1
  const items   = me?.items ?? []
  const prevLevel = state.prevLevel

  state.cs      = cs
  state.kills   = kills
  state.deaths  = deaths
  state.assists = assists
  state.level   = level
  if (state.csAt15 === null && gameData.gameTime >= 900) {
    state.csAt15 = cs
  }
  if (me?.championName) state.myChampion = me.championName
  if (me?.position)     state.myPosition = me.position

  // Capture team comps once on game start — then fire game plan
  if (!state.allyTeam.length && me?.team) {
    state.allyTeam  = allPlayers.filter(p => p.team === me.team).map(p => `${p.championName}(${p.position})`)
    state.enemyTeam = allPlayers.filter(p => p.team !== me.team).map(p => `${p.championName}(${p.position})`)
    // Feature 2: game plan AI call fires after team comps are known
    if (state.aiEnabled && !state.gamePlanFired) {
      state.gamePlanFired = true
      requestGamePlan()
    }
  }

  updateCS(gameData.gameTime, cs, me)
  updateGoldDiff(me, allPlayers)
  checkEvents(events?.Events ?? [], activeName, allPlayers, me?.team)
  checkPowerSpikes(level, prevLevel, items, state.prevItemCount)
  trackIntel(me, allPlayers, level, items, events?.Events ?? [])
  checkEnemyPushWindow(allPlayers, me?.team, me, gameData.gameTime)
  checkEnemyKeyItems(allPlayers, me?.team, gameData.gameTime)
  checkFedThreats(allPlayers, me?.team, gameData.gameTime)

  if (!state.isARAM) {
    updateDrakeDisplay()
    checkTimeline(gameData.gameTime)
    checkRespawnAlerts(gameData.gameTime)
    checkActiveBuffTimers(gameData.gameTime)
    checkObjectiveRecallWindow(gameData.gameTime, state.currentGold, me)
    checkWaveHints(gameData.gameTime)
    updateJungler(gameData.gameTime, allPlayers, me?.team)
    checkEnemyRecalls(allPlayers, me?.team, gameData.gameTime, state.myPosition)
    if (!overlayPrefs.quietClimbMode) {
      checkMissingLaners(allPlayers, me?.team, me, gameData.gameTime)
    }
    checkAllinWindow(level, me, allPlayers, gameData.gameTime)
    updateObjectiveCountdown(gameData.gameTime)

    // Optional minimap-glance chime during laning (1:30 - 15:00)
    if (overlayPrefs.minimapChime && (me?.respawnTimer ?? 0) <= 0 &&
        gameData.gameTime >= 90 && gameData.gameTime <= 900 &&
        gameData.gameTime - state.lastMinimapChimeAt >= 14) {
      state.lastMinimapChimeAt = gameData.gameTime
      playMinimapChime()
    }

    const opponent = allPlayers.find(p =>
      p.team !== me?.team &&
      p.position === state.myPosition &&
      p.position !== 'JUNGLE'
    )
    if (opponent) {
      checkRoamWindows(me, opponent, gameData.gameTime)
    }

    const pos = state.myPosition
    if (gameData.gameTime < 300 && pos !== 'UTILITY' && pos !== 'JUNGLE') updateEarlyFocus(gameData.gameTime, cs)
  }

  // Flush any non-urgent hint that was queued while AI message lock was active
  if (pendingFocusHint && state.gameTime - state.aiMessageAt >= 8) {
    const p = pendingFocusHint
    pendingFocusHint = null
    setFocus(p.msg, false, p.color)
  }

  // Feature 3: Vision score reminder (not applicable in ARAM)
  if (!state.isARAM) checkVisionReminder(gameData.gameTime, me)

  // Respawn timer overrides coaching text while dead
  const respawn = me?.respawnTimer ?? 0
  if (respawn > 0) {
    focusText.textContent = `💀 Respawn in ${Math.ceil(respawn)}s`
    focusText.style.color = '#5A6A7A'
  }

  // AI coaching (skipped in Quiet Climb Mode so HUD stays strictly deterministic)
  if (state.aiEnabled && !overlayPrefs.quietClimbMode && respawn <= 0) {
    if (state.justDied) {
      state.justDied = false
      requestAICoaching('death')
    } else if (state.gameTime - state.lastAICallAt >= (state.learning ? 60 : 45) && state.gameTime > 120) {
      requestAICoaching('periodic')
    }
  }
  if (overlayPrefs.quietClimbMode && respawn <= 0 && state.activeDrill?.title &&
      state.gameTime - state.aiMessageAt >= 8 && !pendingFocusHint &&
      (!state.currentFocus || state.currentFocus.startsWith('Warming') || state.currentFocus.startsWith('CS on pace') || state.currentFocus.startsWith('Last hit'))) {
    setFocus(`🎯 DRILL: ${state.activeDrill.title}`, false, '#00dec9')
  }
  showPlaybookGoal(respawn)
  if (state.justDied && respawn <= 0) state.justDied = false

  state.prevLevel     = level
  state.prevItemCount = items.length

  broadcastDashboard()
})

// ── Dashboard window feed ────────────────────────────────────────────────────
// Reads the same DOM/state the bar already computed each tick — no duplicate
// tracking logic, just a compact summary forwarded to the optional dashboard.
function broadcastDashboard() {
  const allInBadge = $('allin-badge')
  const csEl = $('cs-delta'), goldEl = $('gold-diff'), waveEl = $('wave-trend'), objEl = $('obj-countdown')

  window.lolCoach.sendDashboardUpdate({
    running:      state.running,
    gameTime:     state.gameTime,
    champion:     state.myChampion,
    position:     state.myPosition,
    jgLine:       $('jg-last')?.textContent ?? '',
    jgColor:      $('jg-last')?.style.color ?? '',
    csText:       csEl?.textContent ?? '',
    csColor:      csEl?.style.color ?? '',
    goldText:     goldEl?.textContent ?? '',
    goldColor:    goldEl?.style.color ?? '',
    pocketGold:   Math.floor(state.currentGold ?? 0),
    dmgSplit:     state.enemyDamageSplit || '',
    enemyTpCount: state.enemyTpCount || 0,
    waveTrend:    waveEl?.textContent ?? '',
    objCountdown: objEl?.textContent ?? '',
    allyDrakes:   $('ally-drakes')?.textContent ?? '0',
    enemyDrakes:  $('enemy-drakes')?.textContent ?? '0',
    focusText:    focusText?.textContent ?? '',
    focusColor:   focusText?.style.color ?? '',
    activeDrill:  state.activeDrill,
    allIn:        allInBadge && !allInBadge.classList.contains('hidden') ? allInBadge.textContent : null,
    alerts:       state.alertLogFull.slice(-40).slice().reverse(),
  })
}

window.lolCoach.onGameNotRunning(() => {
  if (state.running) {
    // Feature 5: Post-game recap — show before resetting
    showPostGameRecap()
  }
})

// Final events sent by main.js just before declaring game-not-running.
// Used to capture the GameEnd event (Win/Lose result) if it wasn't in the
// last game-data poll before the Live Client API shut down.
window.lolCoach.onFinalEvents((data) => {
  const events = data?.Events ?? []
  for (const ev of events) {
    if (ev.EventName === 'GameEnd' && ev.Result) {
      state.gameResult = ev.Result
    }
  }
})

// ── Feature 5: Post-game recap ───────────────────────────────────────────────
function showPostGameRecap() {
  restoreMenuAfterGame()
  state.running = false  // prevent re-trigger on repeated game-not-running events
  broadcastDashboard()

  // Never save ghost 0/0/0 records from unsupported modes (League Classic / Arena) or aborted loads
  if (state.unsupportedMode || state.gameTime < 60 || !state.myChampion) {
    return
  }

  const duration = fmtTime(state.gameTime)
  const kda      = `${state.kills}/${state.deaths}/${state.assists}`
  const cspm     = state.gameTime > 60 ? (state.cs / (state.gameTime / 60)).toFixed(1) : '0.0'
  const resultTag = state.gameResult ? ` · ${state.gameResult.toUpperCase()}` : ''
  const modeTag   = state.isARAM ? ' · ARAM' : ` | Drakes: ${state.allyDrakes} vs ${state.enemyDrakes}`
  const recap     = `GG${resultTag} — KDA: ${kda} | CS/min: ${cspm}${modeTag} | ${duration}`

  focusText.textContent = recap
  focusText.style.color = state.gameResult === 'Win' ? '#1FD65F' : state.gameResult === 'Lose' ? '#FF3B3B' : '#C084FC'
  appEl.classList.remove('dimmed')
  backBtn.classList.remove('hidden')  // show ← back button

  // Auto-classify any untagged deaths using killer/assister roles, pocket gold, and nearby teamfight kills
  autoTagDeaths(state.deathLog, state.allKills, state.isARAM)

  const matchDate = new Date().toISOString()
  const earlyCspm = (state.gameTime >= 900 && state.csAt15 !== null)
    ? (state.csAt15 / 15).toFixed(1)
    : (state.gameTime >= 300 ? cspm : null)
  const lateCspm = (state.gameTime >= 1080 && state.csAt15 !== null)
    ? ((state.cs - state.csAt15) / ((state.gameTime - 900) / 60)).toFixed(1)
    : null
  const earlyDeaths = state.deathLog.filter(d => d.time < 240).length
  const preObjDeaths = state.deathLog.filter(d => !!d.nearObj).length
  const avgGoldOnDeath = state.deathLog.length
    ? Math.round(state.deathLog.reduce((s, d) => s + (d.pocketGold ?? 0), 0) / state.deathLog.length)
    : null

  const pb = myPlaybook()
  const playbookGoal = pb?.goal ? {
    text: pb.goal.text,
    ...ChampionIntel.evaluateGoal(pb.goal, {
      gameTime: state.gameTime, deaths: state.deathLog, csAt10: state.csAt10,
      visionScore: state.visionScore, level6At: state.level6At, takedowns: state.takedowns,
    }),
  } : null

  const habitPayload = {
    playbookGoal,
    playbookMoments: state.intelMoments.slice(0, 8),
    matchId:        state.matchId,
    date:           matchDate,
    deathLog:       state.deathLog,
    earlyDeaths,
    preObjDeaths,
    avgGoldOnDeath,
    earlyCspm,
    lateCspm,
    isARAM:         state.isARAM,
    activeDrill:    state.activeDrill,
  }

  window.lolCoach.saveGameResult({
    ...habitPayload,
    champion: state.myChampion, position: state.myPosition,
    kills: state.kills, deaths: state.deaths, assists: state.assists,
    cs: state.cs, cspm, gameTime: state.gameTime,
    allyDrakes: state.allyDrakes, enemyDrakes: state.enemyDrakes,
    result: state.gameResult,
    matchupResearchUsed: !!state.matchupBrief,
  }).then(renderSessionGuard).catch(() => {})

  // Launch post-game analysis window
  if (state.gameTime > 300) {
    window.lolCoach.showPostGame({
      ...habitPayload,
      result:       state.gameResult,
      champion:     state.myChampion,
      position:     state.myPosition,
      kills:        state.kills,
      deaths:       state.deaths,
      assists:      state.assists,
      cs:           state.cs,
      cspm,
      gameTime:     state.gameTime,
      allyDrakes:   state.allyDrakes,
      enemyDrakes:  state.enemyDrakes,
      allyTeam:     state.allyTeam,
      enemyTeam:    state.enemyTeam,
      alertLogFull: state.alertLogFull.slice(-30),
      matchupResearchUsed: !!state.matchupBrief,
    })
  }
}

// ── CS display ───────────────────────────────────────────────────────────────
function updateCS(gameTime, cs, me) {
  const el  = $('cs-delta')
  const pos = state.myPosition

  if (pos === 'UTILITY') {
    // Support: show ward score instead
    const wards = Math.floor(me?.scores?.wardScore ?? 0)
    const expectedWards = (gameTime / 60) * 1.5
    el.textContent = `👁 ${wards}`
    el.style.color = wards >= expectedWards ? '#1FD65F' : '#C89B3C'
    $('wave-trend').textContent = ''
    return
  }

  if (pos === 'JUNGLE') {
    // Jungle: lane CS pace is meaningless — show raw CS count
    if (gameTime > 90) {
      el.textContent = `${cs}`
      el.style.color = '#C8AA6E'
    } else {
      el.textContent = '—'; el.style.color = ''
    }
    $('wave-trend').textContent = ''
    return
  }

  // Laners: existing delta vs pace
  if (gameTime > 90) {
    const target = state.targetCS || 7.0
    const delta = cs - Math.floor((gameTime / 60) * target)
    el.textContent = delta >= 0 ? `+${delta}` : String(delta)
    el.style.color = delta >= 0 ? '#1FD65F' : delta >= -15 ? '#C89B3C' : '#FF3B3B'
    state.csDeltaHistory.push({ t: gameTime, d: delta })
    if (state.csDeltaHistory.length > 30) state.csDeltaHistory.shift()
    updateWaveTrend(delta)

    // Add title / tooltip comparing with opponent and clarifying target pace
    const opponent = state.allPlayers.find(p => p.team !== me?.team && p.position === me?.position && p.position !== 'JUNGLE')
    if (opponent) {
      const oppCS = opponent.scores?.creepScore ?? 0
      const vsOpp = cs - oppCS
      const vsOppStr = vsOpp >= 0 ? `+${vsOpp}` : String(vsOpp)
      el.title = `CS vs Target Pace: ${delta >= 0 ? '+' : ''}${delta}\nCS vs Opponent (${opponent.championName}): ${vsOppStr}`
    } else {
      el.title = `CS vs Target Pace: ${delta >= 0 ? '+' : ''}${delta}`
    }
  } else {
    el.textContent = '—'; el.style.color = ''; el.title = ''
  }
}

function updateWaveTrend(current) {
  const el   = $('wave-trend')
  const hist = state.csDeltaHistory
  if (!el || hist.length < 5) { if (el) el.textContent = ''; return }
  const prev  = hist[Math.max(0, hist.length - 5)].d
  const trend = current - prev
  if      (trend >= 2)  { el.textContent = '↑'; el.className = 'wave-up' }
  else if (trend <= -2) { el.textContent = '↓'; el.className = 'wave-down' }
  else                  { el.textContent = '';  el.className = '' }
}

// ── Gold diff ────────────────────────────────────────────────────────────────
function estimateGoldSpent(player) {
  return (player?.items ?? []).reduce((sum, i) => sum + (i.price ?? 0), 0)
}

function updateGoldDiff(me, allPlayers) {
  const el = $('gold-diff')
  if (!me || state.gameTime < 90) { el.textContent = ''; return }

  const myTotal      = state.currentGold + estimateGoldSpent(me)
  const enemyLaner   = allPlayers.find(p => p.position === me.position && p.team !== me.team)
  if (!enemyLaner)   { el.textContent = ''; return }

  const diff = myTotal - estimateGoldSpent(enemyLaner)
  const abs  = Math.abs(diff)
  el.textContent = abs < 50 ? 'even' : (diff >= 0 ? `+${fmtg(abs)}` : `-${fmtg(abs)}`)
  el.style.color = diff > 200 ? '#1FD65F' : diff < -200 ? '#FF3B3B' : '#4A5A6A'
}

function fmtg(n) { return n >= 1000 ? `${(n/1000).toFixed(1)}k` : String(Math.round(n)) }

// ── Drake tracker ─────────────────────────────────────────────────────────────
function updateDrakeDisplay() {
  $('ally-drakes').textContent  = state.allyDrakes
  $('enemy-drakes').textContent = state.enemyDrakes
  const zone = $('drake-zone')
  zone.classList.toggle('soul-warning', state.enemyDrakes >= (state.isSwiftplay ? 1 : 3))
}

// ── Early game focus ─────────────────────────────────────────────────────────
function updateEarlyFocus(gameTime, cs) {
  if (gameTime < 90) { setFocus('Early CS: 6 minions are worth about one kill in gold', false); return }
  const target = state.targetCS || 7.0
  const deficit = Math.floor((gameTime / 60) * target) - cs
  if      (deficit <= 5)  setFocus('CS on pace', false)
  else if (deficit <= 15) setFocus(`${deficit} CS behind pace`, false)
  else                    setFocus(`${deficit} CS behind target`, true)
}

// Pending non-urgent hint to show once AI message lock expires
let pendingFocusHint = null

function setFocus(msg, urgent, color, isLiveAlert = false) {
  // Only passive background hints wait for the AI message lock (8s) — live tactical
  // alerts (isLiveAlert = true) always display immediately so the bar never lags.
  if (!urgent && !isLiveAlert && state.gameTime - state.aiMessageAt < 8) {
    pendingFocusHint = { msg, color }
    return
  }
  pendingFocusHint = null
  focusText.textContent = msg
  if (color) {
    focusText.style.color = color
  } else {
    focusText.style.color = urgent ? '#FF6B35' : '#C89B3C'
  }
  state.currentFocus = msg
}

// ── Jungler display ──────────────────────────────────────────────────────────
function setJunglerThreat(level) {
  const el = $('jg-zone')
  el.classList.remove('jg-dead', 'jg-warning', 'jg-danger')
  if (level) el.classList.add(`jg-${level}`)
}

function fmtClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function renderJungler(livePlayer, gameTime) {
  const j = state.jungler
  if (!j.name) return
  const lastEl = $('jg-last')

  // Objective countdown already lives in the drake-zone — this line stays
  // focused on the jungler themselves: where/when last seen, plus KDA.
  const elapsed = Math.max(0, Math.floor((gameTime ?? state.gameTime) - j.lastSeenTime))
  const elapsedStr = elapsed < 60 ? `${elapsed}s ago` : `${fmtClock(elapsed)} ago`

  let eventStr
  if (j.isDead) {
    eventStr = `${j.champion} 💀 dead`
  } else if (j.lastSeenSide === 'objective') {
    eventStr = `${j.champion} · obj ${elapsedStr}`
  } else if (j.lastSeenSide) {
    eventStr = `${j.champion} · ${j.lastSeenSide} ${elapsedStr}`
  } else {
    eventStr = `${j.champion} · untracked`
  }

  const kda = livePlayer?.scores ? ` | ${livePlayer.scores.kills ?? 0}·${livePlayer.scores.deaths ?? 0}` : ''

  lastEl.textContent = 'JG ' + eventStr + kda
  const stale = !j.isDead && elapsed > 45
  lastEl.style.color = j.isDead ? '#1FD65F' : (stale ? '#f3c66f' : '#9aa7ba')
}

// ── Timeline alerts ──────────────────────────────────────────────────────────
// TIMELINE_ALERTS is defined in data/timeline.js (loaded before this script)
const ALERT_CATS = new Set(['objective'])

function checkTimeline(gameTime) {
  if (state.isARAM) return
  const list = state.isSwiftplay ? SWIFTPLAY_TIMELINE : TIMELINE_ALERTS
  for (const alert of list) {
    const key = alert.time + '|' + alert.msg
    if (!state.shownTimeline.has(key) && gameTime >= alert.time) {
      state.shownTimeline.add(key)
      // Skip alerts more than 45s in the past — avoids firing stale objective
      // warnings when the overlay starts mid-game or state resets
      if (gameTime - alert.time > 45) continue
      // Skip pre-spawn countdowns ("spawns in 15s") if the objective has
      // already spawned by the time this tick runs (e.g. after a lagged/
      // delayed poll) — the hardcoded countdown text would otherwise claim
      // something is about to spawn when it's already up on the map.
      if (alert.spawnAt && gameTime >= alert.spawnAt) continue

      let msg = alert.msg
      if (alert.time === 5 && state.targetCS && state.targetCS !== 7.0) {
        msg = `Focus CS — target ${state.targetCS.toFixed(1)}+ per minute`
      }

      if (ALERT_CATS.has(alert.cat)) {
        pushAlert(msg, alert.cat, alert.pri)
        // Feature 1: Speak urgent objective alerts
        if (alert.pri === 'urgent') speak(msg.replace(/[🐛🐉🟣⚔⚠]/gu, '').replace(/\(\d+:\d+\)/, '').trim(), true)
      } else {
        setFocus(msg, alert.pri === 'urgent')
      }
    }
  }
}

// ── Dragon / Baron respawn alerts ────────────────────────────────────────────
// TIMELINE_ALERTS covers first spawns; this handles subsequent respawns.
function checkRespawnAlerts(gameTime) {
  if (state.isARAM) return

  // Dragon respawns (first spawn at 300s handled by TIMELINE_ALERTS)
  const dSpawn = state.nextDragonSpawn
  if (dSpawn > 300) {
    const dLeft = dSpawn - gameTime
    const d30 = `d-${dSpawn}-30`, d15 = `d-${dSpawn}-15`, d0 = `d-${dSpawn}-0`
    const dName = state.nextDragonIsElder ? 'Elder Dragon' : 'Dragon'
    // Swiftplay's fixed 15:00 Elder is announced by the timeline already
    const fixedElder = state.isSwiftplay && dSpawn === SWIFT_ELDER_AT
    if (!fixedElder && !state.respawnAlerted.has(d30) && dLeft <= 30 && dLeft > 15) {
      state.respawnAlerted.add(d30)
      pushAlert(`🐉 ${dName} spawns in 30s`, 'objective', 'warning')
    }
    if (!fixedElder && !state.respawnAlerted.has(d15) && dLeft <= 15 && dLeft > 0) {
      state.respawnAlerted.add(d15)
      pushAlert(`🐉 ${dName} spawns in 15s`, 'objective', 'warning')
    }
    if (!fixedElder && !state.respawnAlerted.has(d0) && dLeft <= 0) {
      state.respawnAlerted.add(d0)
      pushAlert(`🐉 ${dName.toUpperCase()} UP`, 'objective', 'urgent')
      speak(`${dName} is up`, true)
    }
  }

  // Baron respawns (first spawn handled by the timeline: 20:00, or 12:00 in Swiftplay)
  const bSpawn = state.nextBaronSpawn
  if (bSpawn !== (state.isSwiftplay ? SWIFT_BARON_AT : CLASSIC_BARON_AT)) {
    const bLeft = bSpawn - gameTime
    const b50 = `b-${bSpawn}-50`, b15 = `b-${bSpawn}-15`, b0 = `b-${bSpawn}-0`
    if (!state.respawnAlerted.has(b50) && bLeft <= 50 && bLeft > 35) {
      state.respawnAlerted.add(b50)
      pushAlert('🟣 Baron respawns in 50s', 'objective', 'warning')
    }
    if (!state.respawnAlerted.has(b15) && bLeft <= 15 && bLeft > 0) {
      state.respawnAlerted.add(b15)
      pushAlert('🟣 Baron respawns in 15s', 'objective', 'warning')
    }
    if (!state.respawnAlerted.has(b0) && bLeft <= 0) {
      state.respawnAlerted.add(b0)
      pushAlert('🟣 BARON NASHOR BACK UP', 'objective', 'urgent')
      speak('Baron Nashor is back up', true)
    }
  }
}

// ── Game event alerts ─────────────────────────────────────────────────────────
function checkEvents(events, activeName, allPlayers, myTeam) {
  for (const ev of events) {
    if (state.seenEventIds.has(ev.EventID)) continue
    state.seenEventIds.add(ev.EventID)

    // Log important game events for momentum context
    let evDesc = ''
    if (ev.EventName === 'ChampionKill') {
      evDesc = `[${fmtTime(ev.EventTime)}] ${ev.KillerName} killed ${ev.VictimName}`
    } else if (ev.EventName === 'TurretKilled') {
      evDesc = `[${fmtTime(ev.EventTime)}] Turret destroyed by ${ev.KillerName || 'minions'}`
    } else if (ev.EventName === 'DragonKill' || ev.EventName === 'BaronKill' || ev.EventName === 'RiftHeraldKill') {
      evDesc = `[${fmtTime(ev.EventTime)}] ${ev.EventName.replace('Kill', '')} taken by ${ev.KillerName}`
    } else if (ev.EventName === 'InhibKilled') {
      evDesc = `[${fmtTime(ev.EventTime)}] Inhibitor destroyed by ${ev.KillerName}`
    }
    if (evDesc) {
      state.recentGameEvents.push(evDesc)
      if (state.recentGameEvents.length > 10) state.recentGameEvents.shift()
    }

    // Events older than 60s relative to current game time are stale — update
    // state silently but never announce them to avoid alerts for things that
    // already happened before the overlay connected or after a state reset.
    const stale = ev.EventTime < state.gameTime - 60

    // Drake stack tracking (ARAM has no Drake/Baron/JG)
    if (!state.isARAM && ev.EventName === 'DragonKill') {
      const killerIsAlly = isAllyObjectiveEvent(ev, myTeam, allPlayers)
      const SOUL_AT = state.isSwiftplay ? 2 : 4
      const isElder = String(ev.DragonType || '').toLowerCase().includes('elder') ||
        (state.allyDrakes >= SOUL_AT || state.enemyDrakes >= SOUL_AT)
      if (isElder) {
        state.elderBuffUntil = ev.EventTime + 150
        state.elderBuffAlly  = killerIsAlly
      } else if (killerIsAlly) {
        state.allyDrakes++
      } else {
        state.enemyDrakes++
        if (!stale) {
          if (state.enemyDrakes === SOUL_AT - 1) {
            window.lolCoach.showCenterNotif('🐉 ENEMY SOUL POINT — their next dragon is Dragon Soul', 'urgent')
            playUrgentSound()
            speak('Enemy soul point. Their next dragon is Dragon Soul.', true)
          } else if (state.enemyDrakes === SOUL_AT) {
            window.lolCoach.showCenterNotif('🐉 Enemy has Dragon Soul', 'urgent')
            playUrgentSound()
            speak('Enemy has Dragon Soul.', true)
          }
        }
      }

      if (state.isSwiftplay) {
        // Swiftplay: 2 elemental drakes total; Elder always arrives at 15:00 (an uncontested drake
        // despawns then), and respawns 6 min after each Elder kill
        const drakesTaken = state.allyDrakes + state.enemyDrakes
        if (isElder)                          { state.nextDragonSpawn = ev.EventTime + 360; state.nextDragonIsElder = true }
        else if (drakesTaken >= 2)            { state.nextDragonSpawn = Math.max(SWIFT_ELDER_AT, ev.EventTime + 1); state.nextDragonIsElder = true }
        else if (ev.EventTime + 300 >= SWIFT_ELDER_AT) { state.nextDragonSpawn = SWIFT_ELDER_AT; state.nextDragonIsElder = true }
        else                                  { state.nextDragonSpawn = ev.EventTime + 300; state.nextDragonIsElder = false }
      } else {
        // Elder Dragon spawns 6 min after Soul (4th drake by either team) or after an Elder kill
        const soulClaimed = state.allyDrakes >= 4 || state.enemyDrakes >= 4
        state.nextDragonSpawn = ev.EventTime + (soulClaimed ? 360 : 300)
        state.nextDragonIsElder = soulClaimed
      }

      if (!stale && !killerIsAlly && !isElder) {
        if (state.gameTime > 600 && state.allyDrakes < state.enemyDrakes) {
          setFocus('Enemy leads drakes — next Dragon is contestable', false)
        }
      }
    }

    // Baron trade logic & active buff duration (180s)
    if (!state.isARAM && ev.EventName === 'BaronKill') {
      state.nextBaronSpawn = ev.EventTime + 360
      const baronAlly = isAllyObjectiveEvent(ev, myTeam, allPlayers)
      state.baronBuffUntil = ev.EventTime + 180
      state.baronBuffAlly  = baronAlly
      if (!stale) {
        if (!baronAlly && state.allyDrakes < 4) {
          setFocus("Enemy has Baron — Dragon is contestable if it's up", false)
        }
      }
    }

    // Always update last-seen timestamps from kill events — even stale ones
    // give us accurate tracking data for the missing-laner system
    if (ev.EventName === 'ChampionKill') {
      const killerP = findPlayerByName(allPlayers, ev.KillerName)
      const victimP = findPlayerByName(allPlayers, ev.VictimName)
      state.allKills.push({
        id:           ev.EventID,
        time:         Math.round(ev.EventTime ?? state.gameTime),
        killerIsAlly: !!(myTeam && killerP?.team === myTeam),
        victimIsAlly: !!(myTeam && victimP?.team === myTeam),
        isMyDeath:    isMeEvent(ev.VictimName, activeName, allPlayers),
      })
      const allInvolved = [ev.KillerName, ...(ev.Assisters ?? []), ev.VictimName]
      for (const name of allInvolved) {
        const p = findPlayerByName(allPlayers, name)
        if (p && myTeam && p.team !== myTeam) {
          state.enemyLastSeen[p.summonerName] = ev.EventTime
        }
      }
      // Track player's own kill streak for shutdown protection
      if (isMeEvent(ev.KillerName, activeName, allPlayers)) {
        state.myStreak++
        if (!stale && state.myStreak === 3 && !state.myStreakAlerted) {
          state.myStreakAlerted = true
          pushAlert('🔥 3-kill streak active — dying gives shutdown gold', 'macro', 'warning')
        }
      } else if (isMeEvent(ev.VictimName, activeName, allPlayers)) {
        state.myStreak = 0
        state.myStreakAlerted = false
      }
    }

    // JG tracking — always update lastSeenTime, only alert if fresh
    if (!state.isARAM && ev.EventName === 'ChampionKill' && state.jungler.name) {
      const jn       = state.jungler.name
      const jPlayer  = findPlayerByName(allPlayers, jn)
      const isJgName = (n) => matchName(n, jn) || (jPlayer && matchPlayer(jPlayer, n))
      const involved = isJgName(ev.KillerName) ||
        (Array.isArray(ev.Assisters) && ev.Assisters.some((a) => isJgName(a)))
      if (involved) {
        state.jungler.lastSeenTime = ev.EventTime
        if (!stale) {
          const victim  = findPlayerByName(allPlayers, ev.VictimName)
          const pos     = victim?.position ?? ''
          const laneMap = { TOP: 'top', MIDDLE: 'mid', MID: 'mid', BOT: 'bot', UTILITY: 'bot', BOTTOM: 'bot' }
          const lane    = laneMap[pos] ?? (isMeEvent(ev.VictimName, activeName, allPlayers) ? 'lane' : null)
          if (lane) {
            state.jungler.lastSeenSide = `${lane} side`
            pushAlert(`🗡 JG ganked ${lane}`, 'gank', 'warning')
          }
        }
      }
      if (isJgName(ev.VictimName)) state.jungler.lastSeenTime = ev.EventTime
    }

    if (!state.isARAM && ['DragonKill','BaronKill','RiftHeraldKill'].includes(ev.EventName) && state.jungler.name) {
      const jPlayer = findPlayerByName(allPlayers, state.jungler.name)
      const jgKilledObj = matchName(ev.KillerName, state.jungler.name) || (jPlayer && matchPlayer(jPlayer, ev.KillerName))
      if (jgKilledObj) {
        state.jungler.lastSeenTime = ev.EventTime
        state.jungler.lastSeenSide = 'objective'
      }
    }

    if (ev.EventName === 'ChampionKill' && isMeEvent(ev.VictimName, activeName, allPlayers)) {
      const killerPlayer = findPlayerByName(allPlayers, ev.KillerName)
      const killerLabel  = killerPlayer?.championName || ev.KillerName || 'Unknown'
      const killerPos    = (killerPlayer?.position || '').toUpperCase()
      const assisterRoles = (Array.isArray(ev.Assisters) ? ev.Assisters : []).map(a => {
        const ap = findPlayerByName(allPlayers, a)
        return { champion: ap?.championName || a, position: (ap?.position || '').toUpperCase() }
      })
      let nearObj = null
      if (!state.isARAM) {
        const t = ev.EventTime ?? state.gameTime
        // Only the 60s BEFORE a spawn counts. A ±60s window also caught every
        // death in the minute after each spawn, which inflated the stat by chance.
        const untilDragon = state.nextDragonSpawn - t
        const untilBaron  = state.nextBaronSpawn - t
        if (untilDragon >= 0 && untilDragon <= 60) nearObj = 'Dragon'
        else if (untilBaron >= 0 && untilBaron <= 60) nearObj = 'Baron'
        else if (!state.isSwiftplay && t >= 420 && t < 480) nearObj = 'Void Grubs'
        else if (!state.isSwiftplay && t >= 840 && t < 900) nearObj = 'Rift Herald'
      }
      state.deathLog.push({
        id:            ev.EventID,
        time:          Math.round(ev.EventTime ?? state.gameTime),
        killer:        killerLabel,
        killerPos,
        assisterCount: assisterRoles.length,
        assisterRoles: assisterRoles.map(a => a.position).filter(Boolean),
        myPos:         (state.myPosition || '').toUpperCase(),
        pocketGold:    !stale ? Math.floor(state.currentGold ?? 0) : null,
        nearObj,
        tag:           null,
        autoTagged:    false,
      })
      if (!stale) {
        state.justDied = true
        state.lastKillerName = ev.KillerName
        speak('You died', true)
      }
    }

    if (ev.EventName === 'GameEnd') {
      state.gameResult = ev.Result ?? null  // 'Win' or 'Lose'
      restoreMenuAfterGame()                // victory / defeat screen: bring the menu back
    }

    if (!stale) {
      if (state.isARAM && ['DragonKill', 'BaronKill', 'RiftHeraldKill'].includes(ev.EventName)) {
        continue
      }
      const alert = handleGameEvent(ev, activeName, allPlayers, myTeam)
      if (alert) pushAlert(alert.msg, alert.cat, alert.pri)
    }
  }
}

// ── Power spikes ─────────────────────────────────────────────────────────────
function checkPowerSpikes(level, prevLevel, items, prevItemCount) {
  // prevLevel=0 means this is the first data point after a state reset —
  // we don't know the real previous level so skip to avoid stale level alerts
  if (prevLevel === 0) return
  // When the champion playbook has its own note for a spike, that one speaks instead (see trackIntel)
  const pb = myPlaybook()
  const playbookHas = (lv) => !overlayPrefs.quietClimbMode && !!pb?.spikes.some(s => s.level === lv)
  if (prevLevel < 6  && level >= 6  && !playbookHas(6))  pushAlert('🔥 Level 6 — ultimate unlocked', 'power', 'urgent')
  if (prevLevel < 11 && level >= 11 && !playbookHas(11)) pushAlert('🔥 Level 11 — ult rank 2 power spike', 'power', 'warning')
  if (prevLevel < 16 && level >= 16 && !playbookHas(16)) pushAlert('🔥 Level 16 — max ult, full power', 'power', 'warning')
  if (items.length > prevItemCount && prevItemCount > 0) {
    const item = items[items.length - 1]
    const nBig = bigItemCount(items)
    const itemNote = !overlayPrefs.quietClimbMode && pb?.spikes.some(s => s.item === nBig)
    if (item?.price >= 2500 && !itemNote) pushAlert('🛡 Big item completed — power spike', 'power', 'normal')
  }
}

// ── Wave hints ───────────────────────────────────────────────────────────────
const WAVE_HINTS = [
  { time: 480,  msg: "Before roaming: crash your wave so they can't free farm" },
  { time: 840,  msg: 'Slow-push = stack 2–3 waves, then shove and take a fight' },
  { time: 1080, msg: 'Crash waves before any major teamfight or objective' },
  { time: 1380, msg: 'Keep waves crashed in enemy base when you have Baron buff' },
]

const SUPPORT_HINTS = [
  { time: 480,  msg: 'Objective fights incoming — vision around them matters' },
  { time: 840,  msg: 'River vision matters from here — Control Wards provide it' },
  { time: 1080, msg: 'Roam mid when ADC shoves — look for picks with JG' },
  { time: 1380, msg: 'Zone enemies off Baron with vision before your team engages' },
]

function checkWaveHints(gameTime) {
  const hints = state.myPosition === 'UTILITY' ? SUPPORT_HINTS : WAVE_HINTS
  if (state.myPosition === 'JUNGLE') return
  for (const h of hints) {
    const key = `${state.myPosition === 'UTILITY' ? 'sup' : 'wave'}-${h.time}`
    if (!state.shownHints.has(key) && gameTime >= h.time) {
      state.shownHints.add(key)
      // Skip if hint is more than 60s stale — avoids coaching about the past
      if (gameTime - h.time > 60) continue
      setFocus(h.msg, false)
    }
  }
}

// ── Feature 3: Vision score reminder ─────────────────────────────────────────
function checkVisionReminder(gameTime, me) {
  if (!me || gameTime < 300) return
  const isSupport  = state.myPosition === 'UTILITY'
  const cooldown   = isSupport ? 90 : 180
  const multiplier = isSupport ? 2.5 : 1.5   // supports expected to ward more
  if (gameTime - state.lastVisionReminderAt < cooldown) return
  const wardScore = Math.floor(me?.scores?.wardScore ?? 0)
  const expected  = (gameTime / 60) * multiplier
  if (wardScore < expected) {
    state.lastVisionReminderAt = gameTime
    const msg = isSupport
      ? `👁 Ward score low (${wardScore})`
      : `👁 Vision score low`
    setFocus(msg, false)
  }
}

// ── Jungler tracking ─────────────────────────────────────────────────────────
function updateJungler(gameTime, allPlayers, myTeam) {
  if (!myTeam) return

  if (!state.jungler.name) {
    const j = allPlayers.find((p) => p.position === 'JUNGLE' && p.team !== myTeam)
    if (!j) return
    state.jungler.name     = j.summonerName
    state.jungler.champion = j.championName
    state.jungler.level    = j.level
    state.jungler.lastSeenTime = gameTime
    // Note: game plan (Feature 2) fires first via requestGamePlan() in the team comp block
    // This focus message shows if no game plan was fired (AI not enabled)
    if (!state.gamePlanFired) {
      setFocus(`Enemy JG: ${j.championName} — first gank ~2:55`, false)
    }
    return
  }

  const j       = allPlayers.find((p) => matchName(p.summonerName, state.jungler.name))
  if (!j) return
  const wasDead = state.jungler.isDead
  const prevLvl = state.jungler.level
  state.jungler.isDead = j.isDead
  state.jungler.level  = j.level

  if (!wasDead && j.isDead)               { state.jungler.lastSeenTime = gameTime; pushAlert(`✅ ${state.jungler.champion} is dead`, 'gank', 'normal') }
  if (wasDead  && !j.isDead && gameTime > 60) { state.jungler.lastSeenTime = gameTime; pushAlert(`⚠ ${state.jungler.champion} respawned`, 'gank', 'warning') }
  if (prevLvl  < 6 && j.level >= 6)      pushAlert(`⚠ ${state.jungler.champion} hit 6 — gank threat up`, 'gank', 'warning')

  if (!j.isDead) {
    const unseen      = gameTime - state.jungler.lastSeenTime
    const sinceWarned = gameTime - state.jungler.unseenAlertAt
    const scuttleWin  = gameTime >= 160 && gameTime <= 230
    if (!overlayPrefs.quietClimbMode && unseen > 90 && gameTime > 300) {
      setJunglerThreat('danger')
      if (sinceWarned > 150) {
        const msg = `⚠ ${state.jungler.champion} missing`
        window.lolCoach.showCenterNotif(msg, 'urgent')
        playUrgentSound()
        speak(`${state.jungler.champion} missing`, true)
        state.jungler.unseenAlertAt = gameTime
      }
    } else if (scuttleWin || (gameTime >= 160 && gameTime <= 210)) {
      setJunglerThreat('warning')
    } else {
      setJunglerThreat(null)
    }
    if (!overlayPrefs.quietClimbMode) checkObjectiveJgProximity(gameTime, unseen)
  }
  renderJungler(j, gameTime)
}

// Objectives draw junglers toward them before/around spawn — heads-up the
// player when the enemy JG hasn't been confirmed recently and an objective
// window is open, since that's exactly when a river/objective-area gank is likely.
function checkObjectiveJgProximity(gameTime, unseen) {
  if (state.isARAM || unseen < 25) return

  const windows = [
    ...(state.isSwiftplay ? [] : [
      { key: 'grubs',  start: 440,                       end: 495,                       label: 'Void Grubs' },
      { key: 'herald', start: 860,                       end: 915,                       label: 'Rift Herald' },
    ]),
    { key: 'dragon', start: state.nextDragonSpawn - 35,  end: state.nextDragonSpawn + 25, label: state.nextDragonIsElder ? 'Elder Dragon' : 'Dragon' },
    { key: 'baron',  start: state.nextBaronSpawn  - 45,  end: state.nextBaronSpawn  + 25, label: 'Baron'       },
  ]

  for (const w of windows) {
    if (gameTime < w.start || gameTime > w.end) continue
    const lastAlert = state.objJgAlertedAt[w.key] ?? -999
    if (gameTime - lastAlert < (w.end - w.start) + 5) continue
    state.objJgAlertedAt[w.key] = gameTime
    setJunglerThreat('warning')
    pushAlert(`👀 ${state.jungler.champion} unaccounted for — likely near ${w.label}`, 'gank', 'warning')
    speak(`${state.jungler.champion} unaccounted for, likely near ${w.label}`, false)
  }
}

// ── Alert system ─────────────────────────────────────────────────────────────
function pushAlert(msg, cat, pri) {
  setFocus(msg, pri === 'urgent', undefined, true)
  state.alertLog.unshift({ msg, pri, time: state.gameTime })
  if (state.alertLog.length > 4) state.alertLog.pop()
  // Keep full log for post-game analysis
  state.alertLogFull.push({ msg, cat, pri, time: state.gameTime })
  if      (pri === 'urgent')  { window.lolCoach.showCenterNotif(msg, 'urgent'); playUrgentSound() }
  else if (pri === 'warning') { playWarningSound() }
}

// ── Champion intel: playbook moments, enemy spikes, ally combos ──────────────
// Playbooks and scouting cards are learned by main.js (src/services/championIntel.js) and saved on this PC.
const BIG_ITEM_PRICE = 2200   // completed legendary items; boots and components cost less
const bigItemCount = (items) => (items ?? []).filter(i => (i?.price ?? 0) >= BIG_ITEM_PRICE).length
const myPlaybook = () => (state.intel?.store ? ChampionIntel.getPlaybook(state.intel.store, state.intel.me, state.intel.role) : null)
let pendingIntelNote = null

async function refreshIntel(waitMs = 0) {
  try {
    const intel = await window.lolCoach.getChampIntel({ waitMs })
    if (intel && state.running) {
      state.intel = intel
      state.learning = !!intel.learning
    }
    return intel
  } catch { return null }
}

window.lolCoach.onChampIntelUpdated?.((s) => {
  const parts = []
  if (s?.playbook) parts.push(`${s.playbook} playbook`)
  if (s?.cards?.length) parts.push(`${s.cards.length} scouting card${s.cards.length === 1 ? '' : 's'}`)
  if (!parts.length) return
  pendingIntelNote = `📘 Learned ${parts.join(' + ')} · knows ${s.known} champions`
  if (state.running) refreshIntel()
})

function intelSnapshot(me, allPlayers, level, items) {
  const players = {}
  for (const p of allPlayers ?? []) {
    if (!me || p === me || !p.championName) continue
    const ally = p.team === me.team
    const pos = String(p.position || '').toUpperCase()
    players[p.championName] = {
      level: p.level ?? 1,
      bigItems: bigItemCount(p.items),
      team: ally ? 'ally' : 'enemy',
      lane: !ally && !!state.myPosition && state.myPosition !== 'JUNGLE' && pos === state.myPosition,
      jungle: pos === 'JUNGLE',
      partner: ally && ((state.myPosition === 'BOTTOM' && pos === 'UTILITY') || (state.myPosition === 'UTILITY' && pos === 'BOTTOM')),
    }
  }
  return { myLevel: level, myBigItems: bigItemCount(items), players }
}

function trackIntel(me, allPlayers, level, items, events) {
  // What the playbook goal needs measured at the end
  if (state.level6At === null && level >= 6 && state.prevLevel > 0) state.level6At = state.gameTime
  if (state.csAt10 === null && state.gameTime >= 600) state.csAt10 = state.cs
  if (Number.isFinite(me?.scores?.wardScore)) state.visionScore = me.scores.wardScore
  for (const ev of events) {
    if (ev.EventName !== 'ChampionKill' || state.intelEventIds.has(ev.EventID)) continue
    state.intelEventIds.add(ev.EventID)
    if (!me || !(matchPlayer(me, ev.KillerName) || (ev.Assisters ?? []).some(a => matchPlayer(me, a)))) continue
    const victim = findPlayerByName(allPlayers, ev.VictimName)
    const lane = !!victim && !!state.myPosition && state.myPosition !== 'JUNGLE' && victim.position === state.myPosition
    state.takedowns.push({ time: ev.EventTime, lane })
  }

  // Keep asking until the playbook and all 9 cards are in (they may finish during the first minutes)
  const every = state.intel ? 20 : 10
  if (!state.intel?.complete && state.gameTime - state.intelCheckedAt >= every) {
    state.intelCheckedAt = state.gameTime
    refreshIntel()
  }
  if (pendingIntelNote && state.gameTime > 20 && !state.gamePlanShowing) {
    pushAlert(pendingIntelNote, 'info', 'normal')
    pendingIntelNote = null
  }

  const snap = intelSnapshot(me, allPlayers, level, items)
  const prev = state.intelSnapshot
  state.intelSnapshot = snap
  if (!state.intel?.store || !prev || state.prevLevel === 0 || overlayPrefs.quietClimbMode) return
  for (const m of ChampionIntel.detectMoments(state.intel.store, { me: state.intel.me, role: state.intel.role }, prev, snap)) {
    if (state.intelSeen.has(m.key)) continue
    state.intelSeen.add(m.key)
    pushAlert(m.msg, 'intel', m.pri)
    speak(m.msg.replace(/^[^A-Za-z]+/, ''), m.pri === 'urgent')
    state.intelMoments.push({ time: state.gameTime, msg: m.msg })
  }
}

// Learning mode: show the playbook's goal for this game once early, then whenever the bar is idle.
function showPlaybookGoal(respawn) {
  const goal = myPlaybook()?.goal
  if (!state.learning || !goal || respawn > 0 || overlayPrefs.quietClimbMode) return
  if (state.gamePlanShowing || state.gameTime - state.aiMessageAt < 8 || pendingFocusHint) return
  const idle = !state.currentFocus || /^(Warming|CS on pace|Last hit)/.test(state.currentFocus)
  if ((!state.goalShown && state.gameTime >= 25) || (state.goalShown && idle && state.gameTime % 30 < 1)) {
    state.goalShown = true
    setFocus(`🎯 GOAL: ${goal.text}`, false, '#00dec9')
  }
}

// ── Feature 2: Game plan at match start ──────────────────────────────────────
async function requestGamePlan() {
  const [scoutCtx, champKit, intel] = await Promise.all([
    window.lolCoach.getScoutContext(),
    window.lolCoach.getChampKit(),
    refreshIntel(8000),   // playbook + scouting cards: usually ready from champ select; wait a little if not
  ])
  const prompt = [
    `My champion: ${state.myChampion ?? '?'}${state.isARAM ? ' (ARAM Mode on Howling Abyss)' : ` (${state.myPosition ?? '?'})`}`,
    champKit ? `Current kit (Riot Data Dragon live patch; if anything conflicts with CHAMPION REWORKS INFO, trust CHAMPION REWORKS INFO): ${champKit}` : '',
    intel?.promptFull || '',
    intel?.lastLesson ? `Last game on this champion, the coach said: ${intel.lastLesson}` : '',
    intel?.learning ? "LEARNING MODE: on — the player is new to this champion. Make the first sentence teach the champion's core pattern from the playbook." : '',
    `Ally team:  ${state.allyTeam.join(', ') || 'unknown'}`,
    `Enemy team: ${state.enemyTeam.join(', ') || 'unknown'}`,
    scoutCtx ? scoutCtx : '',
    state.isARAM
      ? 'CRITICAL ARAM RULES: This is an ARAM match. There are NO junglers, NO Scuttle Crabs, NO Void Grubs, NO Dragons, NO Barons, NO laning phases, and NO roaming. DO NOT mention Scuttle Crab, Void Grubs, Dragon, Baron, junglers, or roaming under any circumstances.\nTRIGGER: ARAM game just started — give a 2-sentence teamfight and positioning strategy.'
      : (state.isSwiftplay ? 'MODE: SWIFTPLAY — Baron at 12:00, NO Void Grubs or Rift Herald, 2 drakes = Dragon Soul, Elder at 15:00.\n' : '') + 'TRIGGER: game just started — give a 2-sentence laning strategy. If any enemies are high elo (Diamond+), mention the threat.',
  ].filter(Boolean).join('\n')

  try {
    const response = await window.lolCoach.aiGameStart(prompt)
    if (response) {
      let advice = response.advice || response
      if (state.isARAM && typeof advice === 'string') {
        advice = advice
          .replace(/(?:roam|secure|contest)\s+with\s+your\s+jungler[^\.\!\?]*[\.\!\?]?/gi, '')
          .replace(/(?:secure|contest)\s+(?:Scuttle|Scuttle Crab|Void Grubs|Dragon|Baron)[^\.\!\?]*[\.\!\?]?/gi, '')
          .replace(/Scuttle\s+Crab[^\.\!\?]*[\.\!\?]?/gi, '')
          .replace(/Void\s+Grubs[^\.\!\?]*[\.\!\?]?/gi, '')
          .trim()
      }
      state.targetCS = response.targetCS || 7.0
      focusText.textContent = `✦ ${advice}`
      focusText.style.color = '#C084FC'
      state.currentFocus = `✦ ${advice}`
      state.aiMessageAt  = state.gameTime  // lock bar for 15s
      state.gamePlanShowing = true
      window.lolCoach.showCenterNotif(`✦ ${advice}`, 'gameplan')
      speak(advice, false)
      state.lastAICallAt = -999
    }
  } catch {}

  // Fire the deeper, web-search-grounded matchup/itemization brief once,
  // in parallel — it has more slack time than the fast advice above, so a
  // few extra seconds of search latency here is fine. Cached in state and
  // appended to every requestAICoaching() call afterward.
  if (!state.isARAM && !state.matchupBriefFired) {
    const me       = findPlayerByName(state.allPlayers, state.activeName)
    const opponent = state.allPlayers.find(p =>
      p.team !== me?.team && p.position === state.myPosition && p.position !== 'JUNGLE'
    )
    if (opponent) {
      state.matchupBriefFired = true
      const briefPrompt = `I'm playing ${state.myChampion} as ${state.myPosition} against ${opponent.championName}. Search for current-patch matchup advice and itemization for this specific matchup, then answer.`
      window.lolCoach.getMatchupBrief(briefPrompt).then(brief => {
        if (brief) {
          state.matchupBrief = brief
          pushAlert('✓ Matchup research loaded — coaching grounded in live search', 'info', 'normal')
        } else {
          pushAlert('⚠ Matchup research unavailable — coaching using general knowledge', 'info', 'normal')
        }
      })
    }
  }
}

// ── AI coaching ───────────────────────────────────────────────────────────────
async function requestAICoaching(trigger) {
  if (!state.running || state.gameTime < 120) return
  state.lastAICallAt = state.gameTime

  const j     = state.jungler
  const targetCS = state.targetCS || 7.0
  const delta = state.cs - Math.floor((state.gameTime / 60) * targetCS)
  const phase = state.gameTime < 600 ? 'early' : state.gameTime < 1200 ? 'mid' : 'late'

  const jgStatus = j.isDead ? 'dead'
    : (state.gameTime - j.lastSeenTime > 90 ? `MISSING ${Math.floor(state.gameTime - j.lastSeenTime)}s` : `last seen ${j.lastSeenSide ?? 'unknown'}`)

  const myItems    = findPlayerByName(state.allPlayers, state.activeName)?.items?.map(i => i.displayName).filter(Boolean) ?? []
  const recentEvts = state.alertLog.slice(0, 3).map(a => a.msg).join(' | ') || 'none'

  const [scoutCtx, champKit] = await Promise.all([
    window.lolCoach.getScoutContext(),
    window.lolCoach.getChampKit(),
  ])

  // Build live objective state so AI never references spawns that already happened
  const baronLeft  = state.nextBaronSpawn  - state.gameTime
  const dragonLeft = state.nextDragonSpawn - state.gameTime
  const objParts   = []
  if (!state.isARAM) {
    if (state.isSwiftplay) {
      objParts.push('MODE: SWIFTPLAY — Baron spawns at 12:00 (not 20:00), there are NO Void Grubs and NO Rift Herald, only 2 elemental drakes spawn (2 = Dragon Soul), and Elder Dragon spawns at 15:00. These override any general timing rules.')
    }
    if (state.baronBuffUntil > state.gameTime) {
      objParts.push(`Active Baron Buff: ${state.baronBuffAlly ? 'ALLY' : 'ENEMY'} (${Math.ceil(state.baronBuffUntil - state.gameTime)}s left)`)
    }
    if (state.elderBuffUntil > state.gameTime) {
      objParts.push(`Active Elder Buff: ${state.elderBuffAlly ? 'ALLY' : 'ENEMY'} (${Math.ceil(state.elderBuffUntil - state.gameTime)}s left)`)
    }
    if (state.gameTime >= state.nextBaronSpawn - 180) {
      objParts.push(baronLeft <= 0
        ? `Baron: ALIVE NOW (spawned at ${fmtTime(state.nextBaronSpawn)})`
        : `Baron: spawns at ${fmtTime(state.nextBaronSpawn)} (in ${Math.ceil(baronLeft)}s)`)
    }
    const dLabel = state.nextDragonIsElder ? 'Elder Dragon' : 'Dragon'
    objParts.push(dragonLeft <= 0
      ? `${dLabel}: ALIVE NOW (spawned at ${fmtTime(state.nextDragonSpawn)})`
      : `${dLabel}: spawns at ${fmtTime(state.nextDragonSpawn)} (in ${Math.ceil(dragonLeft)}s)`)
  }

  // Find lane opponent for accurate level/CS comparison
  const me       = findPlayerByName(state.allPlayers, state.activeName)
  const opponent = state.allPlayers.find(p =>
    p.team !== me?.team &&
    p.position === state.myPosition &&
    p.position !== 'JUNGLE'
  )
  const oppLvl = opponent?.level ?? '?'
  const oppCS  = opponent?.scores?.creepScore ?? '?'
  const myLvl  = state.level ?? '?'

  const oppCSNum = typeof oppCS === 'number' ? oppCS : 0
  const vsOpponentDelta = state.cs - oppCSNum
  const vsOpponentStr = opponent ? `, vs Lane Opponent: ${vsOpponentDelta >= 0 ? '+' : ''}${vsOpponentDelta} CS` : ''

  const recentRecallsStr = Object.entries(state.recallAlertedAt)
    .filter(([, t]) => state.gameTime - t < 30)
    .map(([name]) => findPlayerByName(state.allPlayers, name)?.championName ?? name)
    .join(', ')

  const allySummary = state.allPlayers
    .filter(p => me && p.team === me.team && p !== me)
    .map(p => {
      const status = p.isDead ? `DEAD (respawns in ${Math.ceil(p.respawnTimer)}s)` : 'ALIVE'
      const kda = `${p.scores?.kills ?? 0}/${p.scores?.deaths ?? 0}/${p.scores?.assists ?? 0}`
      const spells = fmtPlayerSpells(p)
      return `${p.championName} (${p.position ?? 'unknown'}, ${status}, KDA: ${kda}${spells ? `, Spells: ${spells}` : ''})`
    })
    .join(' | ')

  const enemySummary = state.allPlayers
    .filter(p => me && p.team !== me.team)
    .map(p => {
      const status = p.isDead ? `DEAD (respawns in ${Math.ceil(p.respawnTimer)}s)` : 'ALIVE'
      const items = p.items?.map(i => i.displayName).filter(Boolean).join(', ') || 'none'
      const kda = `${p.scores?.kills ?? 0}/${p.scores?.deaths ?? 0}/${p.scores?.assists ?? 0}`
      const cs = p.scores?.creepScore ?? 0
      const spells = fmtPlayerSpells(p)
      return `${p.championName} (${p.position ?? 'unknown'}, ${status}, KDA: ${kda}, CS: ${cs}${spells ? `, Spells: ${spells}` : ''}, Items: ${items})`
    })
    .join(' | ')

  const mySpells = fmtPlayerSpells(me)
  const lines = [
    `My champion: ${state.myChampion ?? '?'}${state.isARAM ? ' (ARAM)' : ` (${state.myPosition ?? '?'})`} — ${phase} game (${fmtTime(state.gameTime)})`,
    champKit ? `Current kit (Riot Data Dragon live patch; if anything conflicts with CHAMPION REWORKS INFO, trust CHAMPION REWORKS INFO): ${champKit}` : '',
    state.matchupBrief ? `Verified Matchup Brief (web-search grounded, gathered at game start): ${state.matchupBrief}` : '',
    state.intel?.promptCompact || '',
    state.learning ? 'LEARNING MODE: on' : '',
    scoutCtx ?? '',
    `My Status: ${state.kills}/${state.deaths}/${state.assists} | Level: ${myLvl} | Unspent Gold: ${Math.floor(state.currentGold ?? 0)}g | CS: ${state.cs} (vs Target Pace: ${delta >= 0 ? '+' : ''}${delta} CS${vsOpponentStr})${mySpells ? ` | Spells: ${mySpells}` : ''} | Items: ${myItems.join(', ') || 'none'}`,
    state.enemyDamageSplit ? `Enemy Team Damage Profile: ${state.enemyDamageSplit}${state.enemyTpCount > 0 ? ` | Enemy Teleports: ${state.enemyTpCount}` : ''}` : '',
    `Allies Status: ${allySummary || 'none'}`,
    `Enemies Status: ${enemySummary || 'none'}`,
    ...(!state.isARAM ? [
      `Drakes: Ally ${state.allyDrakes} · Enemy ${state.enemyDrakes}`,
      `Enemy JG: ${j.champion ?? '?'} — ${jgStatus}`,
      objParts.join(' | '),
      recentRecallsStr ? `Recently recalled (last 30s, likely absent from lane/river): ${recentRecallsStr}` : '',
    ] : []),
    `Recent Alerts: ${recentEvts}`,
    `Recent Game Events: ${state.recentGameEvents?.join(' | ') || 'None'}`,
  ].filter(Boolean)

  if (trigger === 'death') {
    lines.push('TRIGGER: player just died — advise on respawn plan')
    if (state.lastKillerName) {
      const killer = findPlayerByName(state.allPlayers, state.lastKillerName)
      if (killer) {
        const kKDA = `${killer.scores?.kills ?? 0} Kills / ${killer.scores?.deaths ?? 0} Deaths / ${killer.scores?.assists ?? 0} Assists`
        const kItems = killer.items?.map(i => i.displayName).filter(Boolean).join(', ') || 'none'
        lines.push(`Death Info: Killed by ${killer.championName} (KDA: ${kKDA}, Items: ${kItems})`)
      }
    }
  }

  const requestTime = state.gameTime
  try {
    const advice = await window.lolCoach.aiCoaching(lines.join('\n'))
    if (advice) {
      const apiElapsedTime = state.gameTime - requestTime
      if (!isCoachStatementRelevant(advice, apiElapsedTime)) {
        return
      }
      focusText.textContent = `✦ ${advice}`
      focusText.style.color = '#7ee8f5'
      state.aiMessageAt = state.gameTime  // lock bar for 15s
      window.lolCoach.showCenterNotif(`✦ ${advice}`, 'ai')
      speak(advice, false)
    }
  } catch {}
}


// ── Enemy recall detector ─────────────────────────────────────────────────────
// Items can only be purchased at base, so a new item ID appearing on an enemy
// is a confirmed "they were at base a moment ago" signal — unlike CS/level/HP,
// which the API reports regardless of fog-of-war visibility.
function checkEnemyRecalls(allPlayers, myTeam, gameTime, myPosition) {
  if (!myTeam || gameTime < 90) return
  for (const p of allPlayers) {
    if (p.team === myTeam) continue
    // Direct lane opponent already gets dedicated recall handling in checkRoamWindows
    if (myPosition && myPosition !== 'JUNGLE' && p.position === myPosition) continue
    const name = p.summonerName
    const currentIds = new Set((p.items ?? []).map(i => i.itemID))
    const prevIds = state.enemyItemSets[name]
    state.enemyItemSets[name] = currentIds

    if (!prevIds || p.isDead) continue
    const gotNewItem = [...currentIds].some(id => !prevIds.has(id))
    if (!gotNewItem) continue

    const lastAlert = state.recallAlertedAt[name] ?? -999
    if (gameTime - lastAlert < 25) continue
    state.recallAlertedAt[name] = gameTime

    if (state.jungler.name && matchName(name, state.jungler.name)) {
      state.jungler.lastSeenTime = gameTime
      state.jungler.lastSeenSide = 'base (recalled)'
      setJunglerThreat(null)
      pushAlert('🛍 Enemy jungler recalled', 'gank', 'warning')
    } else {
      const laneLabel = { TOP: 'Top', MIDDLE: 'Mid', BOTTOM: 'Bot', UTILITY: 'Support' }[p.position] ?? 'Enemy laner'
      pushAlert(`🛍 ${laneLabel} recalled`, 'wave', 'normal')
    }
  }
}

// ── Missing laner tracker ─────────────────────────────────────────────────────
// NOTE: Riot's Live Client Data API reports all champions' CS/level/HP/items
// regardless of actual fog-of-war visibility, so those fields can't be used
// as a "seen" signal — enemyLastSeen is only updated from kill/death events
// (see checkEvents) and the resets below, which are timing signals we can trust.
const MISSING_THRESHOLD = { MIDDLE: 150, TOP: 210, BOTTOM: 210, UTILITY: 210 }

function checkMissingLaners(allPlayers, myTeam, me, gameTime) {
  if (!myTeam || !me || gameTime < 180) return
  const jgName = state.jungler.name

  const enemies = allPlayers.filter(p =>
    p.team !== myTeam &&
    p.position !== 'JUNGLE' &&
    !matchName(p.summonerName, jgName) &&
    p.position !== me.position  // skip our own matchup — JG handles that pressure
  )

  for (const enemy of enemies) {
    if (enemy.isDead) {
      // Reset tracking when they die — they'll re-appear on respawn events
      state.enemyLastSeen[enemy.summonerName] = gameTime
      state.missingAlertAt[enemy.summonerName] = 0
      continue
    }

    const lastSeen   = state.enemyLastSeen[enemy.summonerName] ?? gameTime
    const alertedAt  = state.missingAlertAt[enemy.summonerName] ?? 0
    const unseen     = gameTime - lastSeen
    const threshold  = MISSING_THRESHOLD[enemy.position] ?? 210

    if (unseen >= threshold && gameTime - alertedAt > threshold) {
      state.missingAlertAt[enemy.summonerName] = gameTime
      const role = enemy.position === 'MIDDLE' ? 'Mid' : enemy.position === 'TOP' ? 'Top' : 'Bot'
      const msg  = `👁 Enemy ${role} (${enemy.championName}) missing`
      pushAlert(msg, 'missing', enemy.position === 'MIDDLE' ? 'warning' : 'normal')
      if (enemy.position === 'MIDDLE') speak(`Enemy mid ${enemy.championName} missing.`, false)
    }
  }
}

// ── Enemy death push window ───────────────────────────────────────────────────
function checkEnemyPushWindow(allPlayers, myTeam, me, gameTime) {
  if (!myTeam || !me || gameTime < 60) return

  const enemies = allPlayers.filter(p => p.team !== myTeam)
  const jgName  = state.jungler.name
  const prev    = state.enemyDeadPrev

  const next = {}
  enemies.forEach(p => { next[p.summonerName] = p.isDead })
  state.enemyDeadPrev = next

  // First tick after state reset: prev is empty so every dead enemy would
  // look "newly dead" — skip to avoid a flood of stale push-window alerts
  if (Object.keys(prev).length === 0) return

  // Only react to newly dead non-JG enemies (JG death already alerted by updateJungler)
  const newlyDead = enemies.filter(p =>
    p.isDead && !prev[p.summonerName] && !matchName(p.summonerName, jgName)
  )
  if (newlyDead.length === 0) return

  const totalDead = enemies.filter(p => p.isDead).length
  const lanerDied = newlyDead.find(p => p.position === me.position)

  if (totalDead >= 3) {
    const msg = state.isARAM
      ? `${totalDead} enemies down — numbers advantage`
      : `${totalDead} enemies down — objectives are open`
    pushAlert(msg, 'push', 'urgent')
    speak(state.isARAM ? `${totalDead} enemies down. Numbers advantage.` : `${totalDead} enemies down. Objectives are open.`, true)
  } else if (lanerDied && totalDead >= 2) {
    const msg = state.isARAM
      ? '2 enemies down'
      : 'Laner down with backup — objective window open'
    pushAlert(msg, 'push', 'warning')
    speak(state.isARAM ? '2 enemies down.' : 'Laner down with backup. Objective window open.', false)
  } else if (lanerDied) {
    const t = Math.ceil(lanerDied.respawnTimer ?? 0)
    const tStr = t > 0 ? ` — ${t}s window` : ''
    pushAlert(`Enemy laner dead${tStr}`, 'push', 'normal')
    speak('Enemy laner is dead.', false)
  }
}

function checkRoamWindows(me, opponent, gameTime) {
  if (!me || !opponent || gameTime < 180) return
  if (state.myPosition === 'JUNGLE' || state.myPosition === 'UTILITY') return

  const isDead = opponent.isDead
  const respawnTimer = opponent.respawnTimer ?? 0

  if (isDead) {
    if (respawnTimer > 8 && respawnTimer <= 14 && !state.roamAlerts.has(`respawn-soon-${opponent.summonerName}`)) {
      state.roamAlerts.add(`respawn-soon-${opponent.summonerName}`)
      const msg = `⚠ Enemy ${opponent.championName} respawning in ${Math.ceil(respawnTimer)}s`
      pushAlert(msg, 'wave', 'warning')
      speak(`Enemy ${opponent.championName} respawning in ${Math.ceil(respawnTimer)} seconds.`, false)
    }
  } else {
    if (state.laneOpponentWasDead && !isDead) {
      const msg = `⚔ Enemy ${opponent.championName} respawned — returning to lane`
      pushAlert(msg, 'wave', 'normal')
      speak(`Enemy ${opponent.championName} respawned, returning to lane.`, false)
      state.roamAlerts.delete(`respawn-soon-${opponent.summonerName}`)
    }

    // Recall item scanning
    const oppItems = opponent.items?.map(i => i.itemID).filter(Boolean) ?? []
    const prevItems = state.opponentPrevItems || []

    const boughtItem = oppItems.some(id => !prevItems.includes(id))
    if (boughtItem && prevItems.length > 0 && !state.laneOpponentWasDead) {
      const msg = `⚡ Enemy ${opponent.championName} recalled & bought items — possible power spike`
      pushAlert(msg, 'wave', 'normal')
      speak(`Enemy ${opponent.championName} recalled and bought items.`, false)
    }
    state.opponentPrevItems = oppItems
  }
  state.laneOpponentWasDead = isDead
}

// ── Situational context badge ─────────────────────────────────────────────────
// Shows raw facts (HP%, JG status, enemy combat summoner spell) — player decides what to do with them
function checkAllinWindow(level, me, allPlayers, gameTime) {
  const badge = $('allin-badge')
  if (!me || !badge) return
  if (level < 6) { badge.classList.add('hidden'); return }
  // Jungle has no fixed lane opponent — "my position" would match the enemy
  // jungler themselves, making the JG-safety check self-referential/meaningless
  if (state.myPosition === 'JUNGLE') { badge.classList.add('hidden'); return }

  const j      = state.jungler
  const jgSafe = j.name && (j.isDead || gameTime - j.lastSeenTime > 90)
  if (!jgSafe) { badge.classList.add('hidden'); return }

  const enemyLaner = allPlayers.find(p => p.position === me.position && p.team !== me.team)
  if (!enemyLaner || enemyLaner.isDead) { badge.classList.add('hidden'); return }

  const eHP = (enemyLaner.stats?.currentHealth && enemyLaner.stats?.maxHealth)
    ? enemyLaner.stats.currentHealth / enemyLaner.stats.maxHealth : null
  if (eHP !== null && eHP > 0.65) { badge.classList.add('hidden'); return }

  // Show context data, including enemy combat summoner spell if present
  const hpStr = eHP !== null ? `${Math.round(eHP * 100)}% HP` : 'Low HP'
  const jgStr = j.isDead ? 'JG dead' : 'JG MIA'
  const combatSpell = getEnemyCombatSpellTag(enemyLaner)
  badge.textContent = `${hpStr} · ${jgStr}${combatSpell ? ` · ${combatSpell}` : ''}`
  badge.classList.remove('hidden')
}

// ── Active Baron / Elder buff expiry alerts ───────────────────────────────────
function checkActiveBuffTimers(gameTime) {
  if (state.baronBuffUntil > gameTime) {
    const left = state.baronBuffUntil - gameTime
    const key = `baron-exp-${state.baronBuffUntil}`
    if (left <= 30 && left > 15 && !state.buffExpiryAlerted.has(key)) {
      state.buffExpiryAlerted.add(key)
      const msg = state.baronBuffAlly
        ? '🟣 Allied Baron buff expires in 30s'
        : '🟣 Enemy Baron buff expires in 30s'
      pushAlert(msg, 'macro', 'normal')
    }
  }
  if (state.elderBuffUntil > gameTime) {
    const left = state.elderBuffUntil - gameTime
    const key = `elder-exp-${state.elderBuffUntil}`
    if (left <= 30 && left > 15 && !state.buffExpiryAlerted.has(key)) {
      state.buffExpiryAlerted.add(key)
      const msg = state.elderBuffAlly
        ? '🐉 Allied Elder buff expires in 30s'
        : '🐉 Enemy Elder buff expires in 30s'
      pushAlert(msg, 'macro', 'normal')
    }
  }
}

// ── Objective recall window & pocket gold alert ───────────────────────────────
function checkObjectiveRecallWindow(gameTime, currentGold, me) {
  if (!me || me.isDead) return

  // General pocket-gold overstay reminder outside of objectives
  const overstayThreshold = gameTime < 840 ? 1500 : 2000
  if (currentGold >= overstayThreshold && gameTime - state.lastOverstayAlertAt >= 120) {
    state.lastOverstayAlertAt = gameTime
    const goldStr = `${Math.floor(currentGold / 100) * 100}g`
    setFocus(`💰 ${goldStr}+ unspent gold`, false)
  }

  if (currentGold < 1100) return
  const upcoming = [
    { key: `d-${state.nextDragonSpawn}`, spawn: state.nextDragonSpawn, label: 'Dragon' },
    { key: `b-${state.nextBaronSpawn}`,  spawn: state.nextBaronSpawn,  label: 'Baron' },
    ...(!state.isSwiftplay && gameTime < 480 ? [{ key: 'grubs-480',  spawn: 480, label: 'Void Grubs' }] : []),
    ...(!state.isSwiftplay && gameTime < 900 ? [{ key: 'herald-900', spawn: 900, label: 'Rift Herald' }] : []),
  ]
  for (const obj of upcoming) {
    const left = obj.spawn - gameTime
    if (left >= 42 && left <= 55 && !state.pocketGoldAlerted.has(obj.key)) {
      state.pocketGoldAlerted.add(obj.key)
      const goldStr = `${Math.floor(currentGold / 100) * 100}g`
      pushAlert(`💰 ${goldStr}+ unspent — ${Math.round(left)}s to ${obj.label} (reset window)`, 'macro', 'warning')
      return
    }
  }
}

// ── Enemy key item / defensive active detector ────────────────────────────────
const KEY_DEFENSIVE_ITEMS = /zhonya|stopwatch|guardian angel|quicksilver|mercurial|hexdrinker|maw of malmortius|executioner|oblivion orb|bramble vest|verdant barrier|banshee|edge of night|mejai/i

function checkEnemyKeyItems(allPlayers, myTeam, gameTime) {
  if (!myTeam || gameTime < 120) return
  for (const p of allPlayers) {
    if (p.team === myTeam) continue
    const key = p.summonerName || p.championName
    if (!key) continue
    const noted = state.enemyNotedItems[key] ?? new Set()
    const isFirstScan = !state.enemyNotedItems[key]
    state.enemyNotedItems[key] = noted

    for (const item of p.items ?? []) {
      const id = item.itemID
      const name = item.displayName || ''
      if (!id || noted.has(id)) continue
      noted.add(id)
      // Don't flood alerts on the very first tick if overlay connected mid-game
      if (isFirstScan && gameTime > 180) continue

      if (KEY_DEFENSIVE_ITEMS.test(name)) {
        pushAlert(`🛡 Enemy ${p.championName} bought ${name}`, 'power', 'warning')
      } else if ((item.price ?? 0) >= 2600) {
        pushAlert(`⚔ Enemy ${p.championName} completed ${name}`, 'power', 'normal')
      }
    }
  }
}

// ── Fed enemy threat & team AD/AP damage profile tracker ─────────────────────
const AP_ITEM_PATTERN = /rabadon|zhonya|ludens|luden|liandry|malignance|stormsurge|cryptbloom|void staff|shadowflame|lich bane|nashor|riftmaker|rod of ages|archangel|seraph|cosmic drive|horizon focus|morello|oblivion orb|blighting jewel|needlessly large rod|blasting wand|amplifying tome|sorcerer's shoes|fated ashes|haunting guise|lost chapter|fiendish codex|aether wisp|hextech alternator|dark seal|mejai|actualizer|diadem of songs/i
const AD_ITEM_PATTERN = /infinity edge|bloodthirster|lord dominik|mortal reminder|collector|yun tal|essence reaver|phantom dancer|rapid firecannon|runaan|statikk|kraken|blade of the ruined king|trinity force|sundered sky|black cleaver|spear of shojin|sterak|maw of malmortius|hexdrinker|death's dance|eclipse|hubris|youmuu|opportunity|edge of night|profane hydra|ravenous hydra|titanic hydra|stridebreaker|hullbreaker|Experimental hexplate|terminus|serpents fang|voltaic|axiom arc|umbral glaive|guardian angel|stormrazor|endless hunger|fiendhunter|hexoptics|b\.?f\.? sword|pickaxe|long sword|serrated dirk|caulfield|hearthbound|tiamat|noonquiver|last whisper|executioner|vampiric scepter|berserker's greaves/i

function checkFedThreats(allPlayers, myTeam, gameTime) {
  if (!myTeam) return
  let adScore = 0, apScore = 0, tpCount = 0

  for (const p of allPlayers) {
    if (p.team === myTeam) continue
    const kills   = p.scores?.kills   ?? 0
    const deaths  = p.scores?.deaths  ?? 0
    const assists = p.scores?.assists ?? 0
    const weight  = Math.max(1, kills * 2 + assists * 0.5)

    // Count enemy Teleport users
    const spells = fmtPlayerSpells(p).toLowerCase()
    if (spells.includes('teleport')) tpCount++

    // Classify enemy damage profile from purchased items
    let pAD = 0, pAP = 0
    for (const item of p.items ?? []) {
      const name = item.displayName || ''
      const price = Math.max(300, item.price ?? 400)
      if (AP_ITEM_PATTERN.test(name)) pAP += price
      else if (AD_ITEM_PATTERN.test(name)) pAD += price
    }
    if (pAP > 0 || pAD > 0) {
      apScore += (pAP / (pAP + pAD)) * weight
      adScore += (pAD / (pAP + pAD)) * weight
    }

    if (gameTime >= 180) {
      const key = `${p.championName}-fed`
      if (kills >= 4 && kills >= deaths * 2 && !state.fedEnemyAlerted.has(key)) {
        state.fedEnemyAlerted.add(key)
        pushAlert(`⚠ Fed threat: Enemy ${p.championName} is ${kills}/${deaths}`, 'macro', 'warning')
      }
    }
  }

  state.enemyTpCount = tpCount
  const totalDmg = adScore + apScore
  if (totalDmg > 0) {
    const adPct = Math.round((adScore / totalDmg) * 100)
    const apPct = 100 - adPct
    state.enemyDamageSplit = `${adPct}% AD / ${apPct}% AP`
  }
}

function fmtPlayerSpells(p) {
  if (!p?.summonerSpells) return ''
  const s1 = p.summonerSpells.summonerSpellOne?.displayName
  const s2 = p.summonerSpells.summonerSpellTwo?.displayName
  return [s1, s2].filter(Boolean).join('/')
}

function getEnemyCombatSpellTag(p) {
  const spells = fmtPlayerSpells(p).toLowerCase()
  if (spells.includes('ignite'))  return '🔥Ignite'
  if (spells.includes('exhaust')) return '⚠Exhaust'
  if (spells.includes('barrier')) return '🛡Barrier'
  if (spells.includes('cleanse')) return '✨Cleanse'
  if (spells.includes('teleport') || spells.includes('unleashed teleport')) return 'TP'
  return ''
}

// ── Objective countdown ───────────────────────────────────────────────────────
function updateObjectiveCountdown(gameTime) {
  const el = $('obj-countdown')
  if (!el) return
  const baronBuffLeft = state.baronBuffUntil - gameTime
  const elderBuffLeft = state.elderBuffUntil - gameTime
  const dragonLeft    = state.nextDragonSpawn - gameTime
  const baronLeft     = state.nextBaronSpawn  - gameTime

  let text = '', urgent = false
  if (elderBuffLeft > 0) {
    text = `${state.elderBuffAlly ? '🐉BUFF' : '⚠ELDER'} ${fmtCd(elderBuffLeft)}`
    urgent = !state.elderBuffAlly || elderBuffLeft <= 25
  } else if (baronBuffLeft > 0) {
    text = `${state.baronBuffAlly ? '🟣BUFF' : '⚠BARON'} ${fmtCd(baronBuffLeft)}`
    urgent = !state.baronBuffAlly || baronBuffLeft <= 25
  } else if (baronLeft > 0 && baronLeft <= 120) {
    text = `🟣${fmtCd(baronLeft)}`; urgent = baronLeft <= 30
  } else if (dragonLeft > 0 && dragonLeft <= 90) {
    text = fmtCd(dragonLeft); urgent = dragonLeft <= 20
  }
  el.textContent = text
  el.classList.toggle('urgent', urgent)
}

function fmtCd(s) {
  const m = Math.floor(s / 60), sec = Math.floor(s % 60)
  return m > 0 ? `${m}:${String(sec).padStart(2, '0')}` : `${sec}s`
}

// ── Sound system ─────────────────────────────────────────────────────────────
const audioCtx = new (window.AudioContext || window.webkitAudioContext)()

function playTone(freq, dur, vol = 0.18, type = 'sine', force = false) {
  if (ttsMuted && !force) return          // mute silences beeps and chimes too, not just the voice
  try {
    if (audioCtx.state === 'suspended') audioCtx.resume()
    const now = audioCtx.currentTime
    const osc = audioCtx.createOscillator(), gain = audioCtx.createGain()
    osc.connect(gain); gain.connect(audioCtx.destination)
    osc.type = type; osc.frequency.setValueAtTime(freq, now)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(vol, now + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur)
    osc.start(now); osc.stop(now + dur + 0.02)
  } catch {}
}

function playWarningSound() { playTone(880, 0.12); setTimeout(() => playTone(880, 0.12), 160) }
function playUrgentSound()  { playTone(660, 0.13, 0.25); setTimeout(() => playTone(990, 0.18, 0.25), 140) }
function playMinimapChime(force = false) { playTone(1046, 0.14, 0.22, 'triangle', force) }

document.addEventListener('mousemove', () => { if (audioCtx.state === 'suspended') audioCtx.resume() }, { once: true })

// ── Helpers ───────────────────────────────────────────────────────────────────
function findMe(allPlayers, activePlayerOrName) {
  if (!Array.isArray(allPlayers) || !allPlayers.length || !activePlayerOrName) return null
  const names = typeof activePlayerOrName === 'string'
    ? [activePlayerOrName]
    : [activePlayerOrName.summonerName, activePlayerOrName.riotId, activePlayerOrName.riotIdGameName].filter(Boolean)

  for (const name of names) {
    const found = findPlayerByName(allPlayers, name)
    if (found) return found
  }
  // Fallback: match by prefix if non-empty
  for (const name of names) {
    const found = allPlayers.find(p => {
      if (!p || typeof p.summonerName !== 'string' || !p.summonerName.trim()) return false
      return name.toLowerCase().startsWith(p.summonerName.toLowerCase())
    })
    if (found) return found
  }
  return null
}

function matchName(a, b) {
  if (!a || !b || typeof a !== 'string' || typeof b !== 'string') return false
  const clean = s => s.split('#')[0].toLowerCase().trim()
  const ca = clean(a), cb = clean(b)
  return ca.length > 0 && ca === cb
}

function isAllyName(name, myTeam, allPlayers) {
  if (!myTeam) return false
  const p = findPlayerByName(allPlayers, name)
  return p?.team === myTeam
}

function isAllyObjectiveEvent(ev, myTeam, allPlayers) {
  if (!myTeam || !ev) return false
  const killer = findPlayerByName(allPlayers, ev.KillerName)
  if (killer?.team) return killer.team === myTeam
  if (Array.isArray(ev.Assisters) && ev.Assisters.length > 0) {
    let allyCount = 0, enemyCount = 0
    for (const a of ev.Assisters) {
      const p = findPlayerByName(allPlayers, a)
      if (p?.team === myTeam) allyCount++
      else if (p?.team) enemyCount++
    }
    if (allyCount > 0 || enemyCount > 0) return allyCount >= enemyCount
  }
  return false
}

function autoTagDeaths(deathLog = [], allKills = [], isARAM = false) {
  const isLanePartner = (myPos, attackerPos) => {
    if (!myPos || !attackerPos) return true
    if (myPos === attackerPos) return true
    if ((myPos === 'BOTTOM' && attackerPos === 'UTILITY') || (myPos === 'UTILITY' && attackerPos === 'BOTTOM')) return true
    return false
  }

  for (const d of deathLog) {
    if (d.tag) continue
    const t = d.time ?? 0
    const gold = typeof d.pocketGold === 'number' ? d.pocketGold : 0
    const aCount = d.assisterCount ?? 0

    let allyDeathsNearby = 0
    let enemyDeathsNearby = 0
    for (const k of allKills) {
      if (k.id === d.id || k.isMyDeath) continue
      if (Math.abs((k.time ?? 0) - t) <= 12) {
        if (k.victimIsAlly) allyDeathsNearby++
        else enemyDeathsNearby++
      }
    }

    let tag = 'Caught'
    if (isARAM) {
      if (allyDeathsNearby >= 1 || enemyDeathsNearby >= 1 || aCount >= 2) tag = 'Bad Fight'
      else if (gold >= 1500) tag = 'Greedy'
      else if (aCount === 0) tag = 'Outplayed'
      else tag = 'Caught'
    } else {
      const attackerPositions = [d.killerPos, ...(d.assisterRoles ?? [])].filter(Boolean)
      const jgOrRoamer = attackerPositions.some(pos => pos === 'JUNGLE' || !isLanePartner(d.myPos, pos))

      if (allyDeathsNearby >= 2 || (allyDeathsNearby >= 1 && aCount >= 2 && t >= 600)) {
        tag = 'Bad Fight'
      } else if (gold >= 1350) {
        tag = 'Greedy'
      } else if (t < 840 && d.myPos !== 'JUNGLE' && jgOrRoamer) {
        tag = 'Gank'
      } else if (gold >= 1200 && allyDeathsNearby === 0) {
        tag = 'Greedy'
      } else if (aCount >= 1 && allyDeathsNearby === 0 && enemyDeathsNearby === 0) {
        tag = 'Caught'
      } else if (allyDeathsNearby >= 1 || enemyDeathsNearby >= 1) {
        tag = 'Bad Fight'
      } else if (aCount === 0) {
        tag = 'Outplayed'
      } else {
        tag = 'Caught'
      }
    }

    d.tag = tag
    d.autoTagged = true
  }
}

function fmtTime(s) {
  return `${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`
}
