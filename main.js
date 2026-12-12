const { app, BrowserWindow, ipcMain, screen, globalShortcut, shell, Tray, Menu, nativeImage, net, dialog, safeStorage } = require('electron')
const { uIOhook, UiohookKey } = require('uiohook-napi')

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.commandLine.appendSwitch('disable-gpu-sandbox')
app.commandLine.appendSwitch('disable-gpu-watchdog')
const https = require('https')
const path  = require('path')
const fs    = require('fs')
const {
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
} = require('./src/services/habitAnalytics')
const Intel = require('./src/services/championIntel')

let mainWindow
let notifWindow
let champSelectWindow
let controlPanelWindow = null
let infoWindow = null
let tray = null
let pollInterval
let lcuPollInterval
let ttsMuted = false   // synced from renderer
let anthropicApiKey = null
let geminiApiKey = null
let aiProvider = 'gemini'
// Gemini is the default (free tier). Existing users who only ever saved a Claude key stay on Claude.
function pickProvider(cfg) {
  if (cfg?.aiProvider) return cfg.aiProvider
  return (cfg?.apiKey && !cfg?.geminiApiKey) ? 'anthropic' : 'gemini'
}
let lastAICallTime  = 0
// Match Scout / opponent scan needs a Riot Production API key (dev keys expire daily).
// Switched off until one is approved; flip to true to bring the feature back.
const SCOUT_ENABLED = false
let riotApiKey = null
let riotRegion = 'americas'   // continent routing for match-v5: americas | europe | asia | sea

// ── Battle log ────────────────────────────────────────────────────────────────
const battleLogPath = path.join(app.getPath('userData'), 'battle-log.json')
const champRecsPath = path.join(app.getPath('userData'), 'champ-recommendations.json')
let battleLogWindow = null
// Session-only skipped recommended champions (resets on app restart, never written to disk)
const sessionDismissedRecs = new Map()   // normName -> displayName
const sessionRecsByRange   = {}          // rangeKey -> in-memory rec entry with session swaps applied

function loadBattleLog() {
  try { return JSON.parse(fs.readFileSync(battleLogPath, 'utf8')) } catch { return [] }
}

function loadChampRecs() {
  try {
    const raw = JSON.parse(fs.readFileSync(champRecsPath, 'utf8'))
    return raw && typeof raw === 'object' ? raw : { byRange: {} }
  } catch { return { byRange: {} } }
}

function saveChampRecs(store) {
  try { fs.writeFileSync(champRecsPath, JSON.stringify(store)) } catch {}
}

function hasActiveAiKey() {
  const cfg = loadConfig()
  const provider = pickProvider(cfg)
  return provider === 'gemini' ? !!cfg.geminiApiKey : !!cfg.apiKey
}

function lookupChampId(name) {
  if (!name) return null
  const direct = nameToId[String(name).toLowerCase()]
  if (direct) return direct
  const norm = String(name).toLowerCase().replace(/[^a-z]/g, '')
  for (const [k, id] of Object.entries(nameToId)) {
    if (k.replace(/[^a-z]/g, '') === norm) return id
  }
  return null
}

function pushBattleLogData() {
  if (!battleLogWindow || battleLogWindow.isDestroyed()) return
  const battleLog = loadBattleLog()
  const history   = loadHistory()
  const range     = trendsRange()
  const limit     = range === 'all' ? Infinity : range
  const trends    = computeHabitTrends(battleLog, history, limit)
  const fp        = trendsFingerprint(battleLog, history, limit)
  const recStore  = loadChampRecs()
  const rangeKey  = String(range)
  const champRecs = sessionRecsByRange[rangeKey] || recStore.byRange?.[rangeKey] || recStore.latest || null
  // Champion ids for the portraits in champion pool, tough matchups, and AI recommendations
  const champIds = {}
  for (const c of trends.champStats ?? [])   { const id = lookupChampId(c.champion); if (id) champIds[c.champion] = id }
  for (const m of trends.hardMatchups ?? []) { const id = lookupChampId(m.champion); if (id) champIds[m.champion] = id }
  for (const p of champRecs?.picks ?? [])    { const id = lookupChampId(p.champion); if (id) champIds[p.champion] = id }
  battleLogWindow.webContents.send('log-data', {
    battleLog, history, trends, range, champIds,
    hasAiKey: hasActiveAiKey(),
    trendsFingerprint: fp,
    champRecs,
    skippedCount: sessionDismissedRecs.size,
  })
}

// How many recent matches the Trends tab covers: 20, 50, 100 or 'all' (everything saved).
function trendsRange() {
  const r = loadConfig().trendsRange
  return [20, 50, 100, 'all'].includes(r) ? r : 20
}

function saveBattleLogEntry(entry) {
  const log = loadBattleLog()
  const existingIdx = entry?.matchId
    ? log.findIndex(e => e.matchId && e.matchId === entry.matchId)
    : -1

  if (existingIdx !== -1) {
    const prev = log[existingIdx]
    // Preserve any death tags the user already clicked while AI analysis was still loading
    const mergedDeathLog = (Array.isArray(prev.deathLog) && prev.deathLog.some(d => d.tag))
      ? prev.deathLog
      : (entry.deathLog ?? prev.deathLog ?? [])
    log[existingIdx] = {
      ...prev,
      ...entry,
      deathLog: mergedDeathLog,
      date: prev.date || entry.date || new Date().toISOString(),
    }
  } else {
    log.unshift({ ...entry, date: entry.date || new Date().toISOString() })
  }
  if (log.length > 100) log.length = 100
  try { fs.writeFileSync(battleLogPath, JSON.stringify(log)) } catch {}
  pushBattleLogData()
}

function createBattleLogWindow(tab) {
  if (battleLogWindow && !battleLogWindow.isDestroyed()) {
    battleLogWindow.focus(); return
  }
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize
  const w = Math.min(1040, Math.max(760, sw - 60))
  const h = Math.min(1040, Math.max(540, sh - 40))
  battleLogWindow = new BrowserWindow({
    width: w, height: h,
    minWidth: 660, minHeight: 480,
    x: Math.floor((sw - w) / 2),
    y: Math.floor((sh - h) / 2),
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: true,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'battle-log-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  battleLogWindow.loadFile(path.join(__dirname, 'src', 'battle-log.html'))
  battleLogWindow.setAlwaysOnTop(true, 'screen-saver')
  { const w = battleLogWindow; battleLogWindow.on('closed', () => { if (battleLogWindow === w) battleLogWindow = null }) }   // a replaced window must not clear its successor
  battleLogWindow.webContents.once('did-finish-load', () => {
    pushBattleLogData()
    if (tab === 'trends' || tab === 'matches') battleLogWindow.webContents.send('log-tab', tab)
  })
}

// ── Control panel window (Ctrl+Shift+Z) ──────────────────────────────────────
function toggleControlPanel() {
  if (controlPanelWindow && !controlPanelWindow.isDestroyed()) {
    controlPanelWindow.close()
    controlPanelWindow = null
    return
  }
  if (!mainWindow || mainWindow.isDestroyed()) return

  const [barX, barY] = mainWindow.getPosition()
  const [barW]       = mainWindow.getSize()
  const w = 460, h = 228
  controlPanelWindow = new BrowserWindow({
    width: w, height: h,
    x: barX + Math.floor((barW - w) / 2),
    y: barY + 80,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'control-panel-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  controlPanelWindow.loadFile(path.join(__dirname, 'src', 'control-panel.html'))
  // Use pop-up-menu level — highest always-on-top tier, appears above LoL
  controlPanelWindow.setAlwaysOnTop(true, 'pop-up-menu')
  controlPanelWindow.once('ready-to-show', () => {
    controlPanelWindow.show()
    controlPanelWindow.focus()
  })
  { const w = controlPanelWindow; controlPanelWindow.on('closed', () => { if (controlPanelWindow === w) controlPanelWindow = null }) }   // a replaced window must not clear its successor
}

ipcMain.on('close-control-panel', () => {
  if (controlPanelWindow && !controlPanelWindow.isDestroyed()) controlPanelWindow.close()
})

// ── System tray ───────────────────────────────────────────────────────────────
function buildTrayMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Open Controls (Ctrl+Shift+C)',
      click: () => toggleControlPanel(),
    },
    {
      label: ttsMuted ? '🔊 Unmute Sound' : '🔇 Mute Sound',
      click: () => {
        ttsMuted = !ttsMuted
        saveConfig({ soundMuted: ttsMuted })
        if (mainWindow && !mainWindow.isDestroyed())
          mainWindow.webContents.send('set-tts-muted', ttsMuted)
        broadcastOverlayPrefs()
        tray?.setContextMenu(buildTrayMenu())
      },
    },
    { type: 'separator' },
    {
      label: 'Quit Rift SensAI',
      click: () => {
        app.quit()
      },
    },
  ])
}

function createTray() {
  try {
    const iconPath = path.join(__dirname, 'assets', 'icon.ico')
    tray = new Tray(iconPath)
    tray.setToolTip('Rift SensAI')
    tray.setContextMenu(buildTrayMenu())
    tray.on('click', () => toggleControlPanel())
  } catch (e) {
    console.error('Tray creation failed:', e.message)
  }
}

function getOverlayPrefs() {
  const cfg = loadConfig()
  return {
    ttsMuted,
    minimapChime: cfg.minimapChime !== false,
    quietClimbMode: !!cfg.quietClimbMode,
    autoHideMenu: cfg.autoHideMenu !== false,
    clickThrough: cfg.clickThrough !== false,
    barParts: getBarParts(cfg),
    voice: getVoicePrefs(cfg),
    barPreset: cfg.barPreset || 'full',
    barOpacity: Number.isFinite(cfg.barOpacity) ? cfg.barOpacity : null,
    learningMode: learningModeSetting(cfg),
  }
}

function getVoicePrefs(cfg = loadConfig()) {
  const v = cfg.voice && typeof cfg.voice === 'object' ? cfg.voice : {}
  const num = (x, lo, hi, d) => (Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d)
  return { name: typeof v.name === 'string' ? v.name : '', rate: num(v.rate, 0.7, 1.6, 1.06), volume: num(v.volume, 0.2, 1, 0.95) }
}

const BAR_PRESETS = {
  full:    { jg: true,  cs: true,  drake: true,  coach: true  },
  minimal: { jg: true,  cs: true,  drake: false, coach: false },
  voice:   { jg: false, cs: false, drake: false, coach: false },
}

const BAR_PART_KEYS = ['jg', 'cs', 'drake', 'coach']
function getBarParts(cfg = loadConfig()) {
  const saved = cfg.barParts && typeof cfg.barParts === 'object' ? cfg.barParts : {}
  const out = {}
  for (const k of BAR_PART_KEYS) out[k] = saved[k] !== false
  return out
}

function broadcastOverlayPrefs() {
  const prefs = getOverlayPrefs()
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send('overlay-prefs', prefs)
  if (controlPanelWindow && !controlPanelWindow.isDestroyed())
    controlPanelWindow.webContents.send('overlay-state', prefs)
  if (infoWindow && !infoWindow.isDestroyed())
    infoWindow.webContents.send('overlay-prefs', prefs)
  return prefs
}

ipcMain.handle('get-overlay-state', () => getOverlayPrefs())

ipcMain.handle('tts-toggle', () => {
  ttsMuted = !ttsMuted
  saveConfig({ soundMuted: ttsMuted })
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send('set-tts-muted', ttsMuted)
  tray?.setContextMenu(buildTrayMenu())
  return broadcastOverlayPrefs()
})

ipcMain.handle('toggle-minimap-chime', () => {
  const cfg = loadConfig()
  const next = !(cfg.minimapChime !== false)
  saveConfig({ minimapChime: next })
  if (next && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('test-minimap-chime')
  }
  return broadcastOverlayPrefs()
})

ipcMain.on('test-minimap-chime', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('test-minimap-chime')
  }
})

ipcMain.handle('toggle-auto-hide-menu', () => {
  const cfg = loadConfig()
  saveConfig({ autoHideMenu: !(cfg.autoHideMenu !== false) })
  return broadcastOverlayPrefs()
})

ipcMain.handle('toggle-quiet-climb', () => {
  const cfg = loadConfig()
  saveConfig({ quietClimbMode: !cfg.quietClimbMode })
  return broadcastOverlayPrefs()
})

ipcMain.handle('toggle-click-through', () => {
  const cfg = loadConfig()
  saveConfig({ clickThrough: !(cfg.clickThrough !== false) })
  return broadcastOverlayPrefs()
})

ipcMain.handle('toggle-bar-part', (_, part) => {
  if (!BAR_PART_KEYS.includes(part)) return getOverlayPrefs()
  const parts = getBarParts()
  parts[part] = !parts[part]
  saveConfig({ barParts: parts, barPreset: 'custom' })
  return broadcastOverlayPrefs()
})

ipcMain.handle('set-bar-preset', (_, name) => {
  if (!BAR_PRESETS[name]) return getOverlayPrefs()
  saveConfig({ barParts: { ...BAR_PRESETS[name] }, barPreset: name })
  return broadcastOverlayPrefs()
})

const clampOpacity = (v) => Math.min(100, Math.max(20, Math.round(Number(v))))
ipcMain.handle('set-bar-opacity', (_, v) => {
  if (!Number.isFinite(Number(v))) return getOverlayPrefs()
  saveConfig({ barOpacity: clampOpacity(v) })
  return broadcastOverlayPrefs()
})
// Live preview while the Settings slider is dragged (saved on release via set-bar-opacity)
ipcMain.on('preview-bar-opacity', (_, v) => {
  if (!Number.isFinite(Number(v)) || !mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('preview-bar-opacity', clampOpacity(v))
})

ipcMain.handle('set-voice-prefs', (_, v) => {
  saveConfig({ voice: getVoicePrefs({ voice: v }) })
  return broadcastOverlayPrefs()
})



// Click-through: the bar window ignores the mouse (clicks reach the game) except
// where the renderer says an interactive control is under the cursor.
function fromMainBar(event) {
  return !!mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents
}
ipcMain.on('set-bar-mouse', (event, ignore) => {
  if (!fromMainBar(event)) return
  mainWindow.setIgnoreMouseEvents(!!ignore, { forward: true })
})

// While League has focus Windows stops forwarding mouse-move events to a click-through window,
// so the renderer can't see hovers. Poll the real cursor position here instead and hand the
// in-window coordinates to the renderer, which decides whether a control is under the cursor.
let barPollTick = 0
setInterval(() => {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return
  if (inMemoryConfig && inMemoryConfig.clickThrough === false) return
  // Keep the bar above a borderless game window that took focus (never steals focus)
  if (++barPollTick % 30 === 0 && !mainWindow.isFocused()) {
    try { mainWindow.setAlwaysOnTop(true, 'screen-saver'); mainWindow.moveTop() } catch {}
  }
  if (barDragOrigin) return
  const pt = screen.getCursorScreenPoint()
  const b = mainWindow.getBounds()
  const inside = pt.x >= b.x && pt.x < b.x + b.width && pt.y >= b.y && pt.y < b.y + b.height
  mainWindow.webContents.send('bar-cursor', inside ? { x: pt.x - b.x, y: pt.y - b.y } : null)
}, 33)

// Manual drag for the grip handle (the OS drag region can't be used while click-through)
let barDragOrigin = null
ipcMain.on('bar-drag-start', (event) => {
  if (!fromMainBar(event)) return
  const [x, y] = mainWindow.getPosition()
  barDragOrigin = { x, y }
})
ipcMain.on('bar-drag-move', (event, d) => {
  if (!fromMainBar(event) || !barDragOrigin) return
  if (!Number.isFinite(d?.dx) || !Number.isFinite(d?.dy)) return
  mainWindow.setPosition(Math.round(barDragOrigin.x + d.dx), Math.round(barDragOrigin.y + d.dy))
})
ipcMain.on('bar-drag-end', (event) => {
  if (!fromMainBar(event)) return
  barDragOrigin = null
  const [x, y] = mainWindow.getPosition()
  saveConfig({ barX: x, barY: y })
})

ipcMain.on('set-tts-state', (_, muted) => {
  ttsMuted = !!muted
  saveConfig({ soundMuted: ttsMuted })   // remember mute across restarts
  if (controlPanelWindow && !controlPanelWindow.isDestroyed())
    controlPanelWindow.webContents.send('overlay-state', getOverlayPrefs())
  tray?.setContextMenu(buildTrayMenu())
})

// ── AI setup window ───────────────────────────────────────────────────────────
let aiSetupWindow = null

function createAiSetupWindow() {
  if (aiSetupWindow && !aiSetupWindow.isDestroyed()) {
    aiSetupWindow.focus(); return
  }
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize
  const w = 580, h = 640
  aiSetupWindow = new BrowserWindow({
    width: w, height: h,
    x: Math.floor((sw - w) / 2),
    y: Math.floor((sh - h) / 2),
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: false,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'ai-setup-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  aiSetupWindow.loadFile(path.join(__dirname, 'src', 'ai-setup.html'))
  aiSetupWindow.setAlwaysOnTop(true, 'screen-saver')
  { const w = aiSetupWindow; aiSetupWindow.on('closed', () => { if (aiSetupWindow === w) aiSetupWindow = null }) }   // a replaced window must not clear its successor
}

ipcMain.on('open-ai-setup',   () => createAiSetupWindow())
ipcMain.on('toggle-ai-setup', () => {
  if (aiSetupWindow && !aiSetupWindow.isDestroyed()) aiSetupWindow.close()
  else createAiSetupWindow()
})
ipcMain.on('close-ai-setup', () => { if (aiSetupWindow && !aiSetupWindow.isDestroyed()) aiSetupWindow.close() })

// ── Info & Links window ────────────────────────────────────────────────────────
function createInfoWindow() {
  if (infoWindow && !infoWindow.isDestroyed()) {
    infoWindow.focus(); return
  }
  // Open on the monitor the bar is on (not always the primary one), centered in its work area
  let wa
  try { wa = screen.getDisplayMatching(mainWindow.getBounds()).workArea } catch { wa = screen.getPrimaryDisplay().workArea }
  const w = 430, h = Math.min(780, wa.height - 40)
  infoWindow = new BrowserWindow({
    width: w, height: h,
    x: wa.x + Math.floor((wa.width - w) / 2),
    y: wa.y + Math.floor((wa.height - h) / 2),
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: false,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'info-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  infoWindow.loadFile(path.join(__dirname, 'src', 'info.html'))
  infoWindow.setAlwaysOnTop(true, 'screen-saver')
  { const w = infoWindow; infoWindow.on('closed', () => { if (infoWindow === w) infoWindow = null }) }   // a replaced window must not clear its successor
}

ipcMain.on('open-info-window',   () => createInfoWindow())
ipcMain.on('toggle-info-window', () => {
  if (infoWindow && !infoWindow.isDestroyed()) infoWindow.close()
  else createInfoWindow()
})
// Size a popup window to its content (no scrollbar), centered vertically, capped at the screen
function fitWindowHeight(win, event, h) {
  if (!win || win.isDestroyed() || event.sender !== win.webContents) return
  if (!Number.isFinite(h)) return
  let wa
  try { wa = screen.getDisplayMatching(win.getBounds()).workArea } catch { wa = screen.getPrimaryDisplay().workArea }
  const nh = Math.max(300, Math.min(Math.ceil(h), wa.height - 40))
  const b = win.getBounds()
  if (Math.abs(b.height - nh) < 2) return
  win.setBounds({ x: b.x, y: wa.y + Math.floor((wa.height - nh) / 2), width: b.width, height: nh })
}
ipcMain.on('info-fit-height', (event, h) => fitWindowHeight(infoWindow, event, h))
ipcMain.on('ai-setup-fit-height', (event, h) => fitWindowHeight(aiSetupWindow, event, h))
ipcMain.on('close-info-window', () => { if (infoWindow && !infoWindow.isDestroyed()) infoWindow.close() })

ipcMain.handle('get-ai-status', () => {
  const cfg = loadConfig()
  const hasAnthropic = !!cfg.apiKey
  const hasGemini = !!cfg.geminiApiKey
  const activeProvider = pickProvider(cfg)
  const hasKey = activeProvider === 'gemini' ? hasGemini : hasAnthropic
  return {
    hasAnthropicKey: hasAnthropic,
    hasGeminiKey: hasGemini,
    aiProvider: activeProvider,
    hasKey: hasKey
  }
})

ipcMain.handle('get-riot-status', () => {
  const cfg = loadConfig()
  return { hasRiotKey: !!cfg.riotApiKey, riotRegion: cfg.riotRegion || 'americas' }
})

ipcMain.handle('save-riot-api-key', async (_, key, region) => {
  const trimmed = typeof key === 'string' ? key.trim() : ''
  const originalKey = riotApiKey
  const originalRegion = riotRegion
  riotApiKey = trimmed
  riotRegion = region || 'americas'
  try {
    // A bogus puuid still round-trips through auth — Riot rejects it with 400/404 if the key
    // is valid, or 401/403 if the key itself is bad. Either way we learn if the key works.
    await fetchRiotAPI('/lol/match/v5/matches/by-puuid/invalid-test-puuid/ids').catch((e) => {
      if (e.message.includes('401') || e.message.includes('403')) throw new Error('Invalid or expired Riot API key')
      if (!/HTTP (400|404)\b/.test(e.message)) throw new Error(`Could not reach Riot to check the key (${e.message})`)
    })
  } catch (err) {
    riotApiKey = originalKey
    riotRegion = originalRegion
    return { success: false, error: err.message }
  }
  saveConfig({ riotApiKey: trimmed, riotRegion })
  return { success: true }
})

ipcMain.handle('save-api-key-from-setup', async (_, provider, key) => {
  const trimmed = typeof key === 'string' ? key.trim() : ''
  if (provider === 'gemini') {
    const originalGeminiApiKey = geminiApiKey
    geminiApiKey = trimmed
    try {
      const res = await callGemini({
        systemText: 'System test key.',
        userText: 'Respond with OK',
        maxTokens: 5
      })
      if (!res) {
        throw new Error('Received empty response from Gemini API')
      }
    } catch (err) {
      geminiApiKey = originalGeminiApiKey // restore
      return { success: false, error: err.message }
    }
    saveConfig({ geminiApiKey: trimmed, aiProvider: 'gemini' })
    aiProvider = 'gemini'
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send('ai-key-saved')
    return { success: true }
  } else {
    const originalApiKey = anthropicApiKey
    anthropicApiKey = trimmed
    try {
      const res = await callAnthropic({
        systemText: 'System test key.',
        userText: 'Respond with OK',
        maxTokens: 5
      })
      if (!res) {
        throw new Error('Received empty response from Anthropic API')
      }
    } catch (err) {
      anthropicApiKey = originalApiKey // restore
      return { success: false, error: err.message }
    }
    saveConfig({ apiKey: trimmed, aiProvider: 'anthropic' })
    aiProvider = 'anthropic'
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send('ai-key-saved')
    return { success: true }
  }
})

ipcMain.handle('set-ai-provider', (_, provider) => {
  if (provider === 'anthropic' || provider === 'gemini') {
    saveConfig({ aiProvider: provider })
    aiProvider = provider
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send('ai-key-saved')
    return { success: true }
  }
  return { success: false, error: 'Invalid provider' }
})

// ── Recent games window ───────────────────────────────────────────────────────
let recentGamesWindow = null

function createRecentGamesWindow() {
  if (recentGamesWindow && !recentGamesWindow.isDestroyed()) {
    recentGamesWindow.focus(); return
  }
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize
  const w = 400, h = 280
  recentGamesWindow = new BrowserWindow({
    width: w, height: h,
    x: Math.floor((sw - w) / 2),
    y: Math.floor((sh - h) / 2),
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: false,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'recent-games-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  recentGamesWindow.loadFile(path.join(__dirname, 'src', 'recent-games.html'))
  recentGamesWindow.setAlwaysOnTop(true, 'screen-saver')
  { const w = recentGamesWindow; recentGamesWindow.on('closed', () => { if (recentGamesWindow === w) recentGamesWindow = null }) }   // a replaced window must not clear its successor
  recentGamesWindow.webContents.once('did-finish-load', () => {
    recentGamesWindow.webContents.send('recent-data', loadHistory().slice(0, 10))
  })
}

ipcMain.on('close-recent-games', () => {
  if (recentGamesWindow && !recentGamesWindow.isDestroyed()) recentGamesWindow.close()
})

// ── LCU state ────────────────────────────────────────────────────────────────
let lcuPort       = null
let lcuPass       = null
let lcuSummonerId = null   // cached from /lol-summoner/v1/current-summoner
let lcuTopMastery = []     // cached top mastery champion names from LCU
let lcuMasteryFetched = false
let champIdMap    = {}
let nameToId      = {}     // display name (lower) → numeric id
let nameToInternal= {}     // display name (lower) → internal name (e.g. "AurelionSol")
let lastCSKey     = null   // detect meaningful champ-select changes
let ddVersion     = null   // latest Data Dragon version (set when champ map loads)
let itemRecipesText = ''  // resolved "Name = Comp1 + Comp2 (Xg total)" lines, from Data Dragon


// ── Game scout state ──────────────────────────────────────────────────────────
let gameScoutShown  = false
let scoutPlayers    = []   // all 10 players from showGameScout
let scoutStats      = {}   // summonerName → { display, tier } as they resolve
let gameWasRunning  = false  // tracks whether a game was active this session
let currentChampKit = null   // fetched from Meraki at game start
let intelGame = null         // { me, role, allies, enemies } for the game in progress
let cachedGameResult = null  // 'Win' or 'Lose' — cached during polling so it survives API shutdown

function buildScoutContext() {
  if (!scoutPlayers.length) return null
  const POS = { JUNGLE:'JG', TOP:'Top', MIDDLE:'Mid', BOTTOM:'Bot', UTILITY:'Sup' }
  const fmt = p => {
    const pos   = POS[p.position] ?? p.position ?? ''
    const stats = scoutStats[p.summonerName]
    return `${p.champion}${pos ? `(${pos})` : ''}${stats?.display ? ' ' + stats.display : ''}`
  }
  const enemies = scoutPlayers.filter(p => !p.isAlly).map(fmt)
  const allies  = scoutPlayers.filter(p => p.isAlly && !p.isMe).map(fmt)
  const parts   = []
  if (enemies.length) parts.push(`Enemy players: ${enemies.join(', ')}`)
  if (allies.length)  parts.push(`Ally players: ${allies.join(', ')}`)
  return parts.join(' | ') || null
}

const LOCKFILE_PATHS = [
  'C:\\Riot Games\\League of Legends\\lockfile',
  'C:\\Program Files\\Riot Games\\League of Legends\\lockfile',
  'C:\\Program Files (x86)\\Riot Games\\League of Legends\\lockfile',
  'D:\\Riot Games\\League of Legends\\lockfile',
]

const configPath = path.join(app.getPath('userData'), 'config.json')

// Hardening: app windows never open new windows or navigate away from their local pages
app.on('web-contents-created', (_, wc) => {
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (e) => e.preventDefault())
})
const itemCachePath = path.join(app.getPath('userData'), 'item-recipes-cache.json')

let inMemoryConfig = null
// API keys are encrypted at rest with the OS keychain (Windows DPAPI) via Electron safeStorage.
const SECRET_KEYS = ['apiKey', 'geminiApiKey', 'riotApiKey']
const ENC_PREFIX = 'enc:'

function decryptSecrets(cfg) {
  const out = { ...cfg }
  for (const k of SECRET_KEYS) {
    const v = out[k]
    if (typeof v === 'string' && v.startsWith(ENC_PREFIX)) {
      try { out[k] = safeStorage.decryptString(Buffer.from(v.slice(ENC_PREFIX.length), 'base64')) }
      catch { delete out[k] }
    }
  }
  return out
}

function encryptSecrets(cfg) {
  if (!safeStorage.isEncryptionAvailable()) return cfg
  const out = { ...cfg }
  for (const k of SECRET_KEYS) {
    const v = out[k]
    if (typeof v === 'string' && v && !v.startsWith(ENC_PREFIX)) {
      try { out[k] = ENC_PREFIX + safeStorage.encryptString(v).toString('base64') } catch {}
    }
  }
  return out
}

function loadConfig() {
  try {
    const raw = fs.readFileSync(configPath, 'utf8')
    const parsed = JSON.parse(raw)
    inMemoryConfig = decryptSecrets(parsed)
    // One-time migration: re-save if any secret is still stored in plaintext
    if (safeStorage.isEncryptionAvailable() && SECRET_KEYS.some(k => typeof parsed[k] === 'string' && parsed[k] && !parsed[k].startsWith(ENC_PREFIX))) {
      try { fs.writeFileSync(configPath, JSON.stringify(encryptSecrets(inMemoryConfig), null, 2)) } catch {}
    }
    return inMemoryConfig
  } catch {
    return inMemoryConfig || {}
  }
}

function saveConfig(patch) {
  const cfg = { ...loadConfig(), ...patch }
  inMemoryConfig = cfg
  const toWrite = JSON.stringify(encryptSecrets(cfg), null, 2)
  try {
    const tmpPath = `${configPath}.tmp`
    fs.writeFileSync(tmpPath, toWrite)
    fs.renameSync(tmpPath, configPath)
  } catch {
    try { fs.writeFileSync(configPath, toWrite) } catch {}
  }
}

function initAI(cfg) {
  anthropicApiKey = cfg.apiKey?.trim() || null
  geminiApiKey = cfg.geminiApiKey?.trim() || null
  aiProvider = pickProvider(cfg)
  riotApiKey = SCOUT_ENABLED ? (cfg.riotApiKey?.trim() || null) : null
  ttsMuted = cfg.soundMuted === true
  riotRegion = cfg.riotRegion || 'americas'
}

let gameRulesCached = null
function getGameRulesText() {
  if (gameRulesCached !== null) return gameRulesCached
  try {
    const filePath = path.join(__dirname, 'src', 'data', 'game_rules.json')
    if (fs.existsSync(filePath)) {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'))
      const rules = []
      if (data.patch) rules.push(`Current Patch: ${data.patch}`)
      if (data.removed_items && data.removed_items.length > 0) {
        rules.push(`REMOVED ITEMS (DO NOT suggest or mention these): ${data.removed_items.join(', ')}`)
      }
      if (data.replaced_or_renamed && data.replaced_or_renamed.length > 0) {
        rules.push(`REPLACED OR RENAMED ITEMS: ${data.replaced_or_renamed.join(', ')}`)
      }
      if (data.new_items_introduced && data.new_items_introduced.length > 0) {
        rules.push(`NEW ITEMS IN CURRENT META: ${data.new_items_introduced.join(', ')}`)
      }
      if (data.objective_spawn_rules && data.objective_spawn_rules.length > 0) {
        rules.push(`OBJECTIVE TIMINGS: ${data.objective_spawn_rules.join(' | ')}`)
      }
      if (data.champion_reworks && data.champion_reworks.length > 0) {
        rules.push(`CHAMPION REWORKS INFO: ${data.champion_reworks.join(' | ')}`)
      }
      if (data.recent_balance_changes && data.recent_balance_changes.length > 0) {
        rules.push(`RECENT BALANCE CHANGES: ${data.recent_balance_changes.join(' | ')}`)
      }
      if (data.general_notes && data.general_notes.length > 0) {
        rules.push(`ADDITIONAL RULES & CONSTRAINTS: ${data.general_notes.join(' ')}`)
      }
      if (itemRecipesText) {
        rules.push(`VERIFIED ITEM RECIPES (use these exact component paths, do not guess others): ${itemRecipesText}`)
      }
      gameRulesCached = '\n\n' + rules.join('\n')
      return gameRulesCached
    }
  } catch (e) {
    console.error('Failed to load game rules:', e.message)
  }
  return ''
}

// Direct HTTPS call to Anthropic API — no SDK needed
function callAnthropic({ systemText, userText, maxTokens }) {
  return new Promise((resolve, reject) => {
    if (!anthropicApiKey) { resolve(null); return }
    const body = JSON.stringify({
      model: 'claude-haiku-5-5',
      thinking: { type: 'disabled' },   // short callouts: answer directly, no thinking tokens eating max_tokens
      max_tokens: maxTokens,
      system: [{ type: 'text', text: systemText, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: userText }],
    })
    const req = https.request({
      hostname: 'api.anthropic.com',
      path: '/v1/messages',
      method: 'POST',
      timeout: 15000,
      headers: {
        'content-type':      'application/json',
        'x-api-key':         anthropicApiKey,
        'anthropic-version': '2023-06-01',
        'content-length':    Buffer.byteLength(body),
      },
    }, (res) => {
      let data = ''
      res.on('data', c => data += c)
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data)
          if (res.statusCode !== 200) {
            const errMsg = parsed.error?.message || `HTTP ${res.statusCode}`
            reject(new Error(errMsg))
          } else {
            resolve(parsed.content?.find(b => b.type === 'text')?.text?.trim() ?? null)
          }
        }
        catch (err) { reject(new Error('Failed to parse API response: ' + err.message)) }
      })
    })
    req.on('timeout', () => { req.destroy(); reject(new Error('Request timed out after 15 seconds')) })
    req.on('error', (e) => {
      let msg = e.message
      if (msg.includes('CERT') || msg.includes('cert') || msg.includes('ssl')) {
        msg = 'SSL Certificate Verification Error. Usually caused by an antivirus, firewall, proxy, or VPN decrypting your network traffic.'
      }
      reject(new Error(msg))
    })
    req.write(body)
    req.end()
  })
}

// Same as callAnthropic but with the web_search tool enabled — used once at
// game start for a grounded matchup/itemization brief, since that call has
// slack time (early laning) unlike the fast in-game coaching calls, which
// must stay search-free to keep latency low.
function callAnthropicWithSearch({ systemText, userText, maxTokens, timeoutMs = 25000 }) {
  return new Promise((resolve, reject) => {
    if (!anthropicApiKey) { resolve(null); return }
    const body = JSON.stringify({
      model: 'claude-haiku-5-5',
      thinking: { type: 'disabled' },   // short callouts: answer directly, no thinking tokens eating max_tokens
      max_tokens: maxTokens,
      system: [{ type: 'text', text: systemText }],
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
      messages: [{ role: 'user', content: userText }],
    })
    const req = https.request({
      hostname: 'api.anthropic.com',
      path: '/v1/messages',
      method: 'POST',
      timeout: timeoutMs,
      headers: {
        'content-type':      'application/json',
        'x-api-key':         anthropicApiKey,
        'anthropic-version': '2023-06-01',
        'content-length':    Buffer.byteLength(body),
      },
    }, (res) => {
      let data = ''
      res.on('data', c => data += c)
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data)
          if (res.statusCode !== 200) {
            const errMsg = parsed.error?.message || `HTTP ${res.statusCode}`
            reject(new Error(errMsg))
          } else {
            // Response interleaves text blocks with server_tool_use / web_search_tool_result
            // blocks — concatenate just the text blocks for the final answer.
            const text = (parsed.content ?? [])
              .filter(b => b.type === 'text')
              .map(b => b.text)
              .join(' ')
              .trim()
            resolve(text || null)
          }
        }
        catch (err) { reject(new Error('Failed to parse API response: ' + err.message)) }
      })
    })
    req.on('timeout', () => { req.destroy(); reject(new Error(`Request timed out after ${Math.round(timeoutMs / 1000)} seconds`)) })
    req.on('error', (e) => reject(new Error(e.message)))
    req.write(body)
    req.end()
  })
}

// Direct HTTPS call to Gemini API
function callGemini({ systemText, userText, maxTokens }) {
  return new Promise((resolve, reject) => {
    if (!geminiApiKey) { resolve(null); return }
    const body = JSON.stringify({
      contents: [{
        parts: [{ text: userText }]
      }],
      systemInstruction: {
        parts: [{ text: systemText }]
      },
      generationConfig: {
        // Gemini 3.x thinks by default and thought tokens count against this limit, so leave headroom.
        maxOutputTokens: maxTokens + 256
      }
    })
    
    const req = https.request({
      hostname: 'generativelanguage.googleapis.com',
      path: `/v1beta/models/gemini-3.5-flash-lite:generateContent`,
      method: 'POST',
      timeout: 15000,
      headers: {
        'x-goog-api-key': geminiApiKey,
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
      },
    }, (res) => {
      let data = ''
      res.on('data', c => data += c)
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data)
          if (res.statusCode !== 200) {
            const errMsg = parsed.error?.message || `HTTP ${res.statusCode}`
            reject(new Error(errMsg))
          } else {
            const text = parsed.candidates?.[0]?.content?.parts
              ?.filter(p => !p.thought).map(p => p.text).filter(Boolean).join(' ')
            resolve(text?.trim() || null)
          }
        }
        catch (err) { reject(new Error('Failed to parse API response: ' + err.message)) }
      })
    })
    req.on('timeout', () => { req.destroy(); reject(new Error('Request timed out after 15 seconds')) })
    req.on('error', (e) => {
      let msg = e.message
      if (msg.includes('CERT') || msg.includes('cert') || msg.includes('ssl')) {
        msg = 'SSL Certificate Verification Error. Usually caused by an antivirus, firewall, proxy, or VPN.'
      }
      reject(new Error(msg))
    })
    req.write(body)
    req.end()
  })
}

// Same as callGemini but with Google Search grounding enabled — used for the
// one-time, web-search-grounded matchup brief (see callAnthropicWithSearch).
function callGeminiWithSearch({ systemText, userText, maxTokens, timeoutMs = 25000 }) {
  return new Promise((resolve, reject) => {
    if (!geminiApiKey) { resolve(null); return }
    const body = JSON.stringify({
      contents: [{
        parts: [{ text: userText }]
      }],
      systemInstruction: {
        parts: [{ text: systemText }]
      },
      tools: [{ google_search: {} }],
      generationConfig: {
        // Gemini 3.x thinks by default and thought tokens count against this limit, so leave headroom.
        maxOutputTokens: maxTokens + 256
      }
    })

    const req = https.request({
      hostname: 'generativelanguage.googleapis.com',
      path: `/v1beta/models/gemini-3.5-flash-lite:generateContent`,
      method: 'POST',
      timeout: timeoutMs,
      headers: {
        'x-goog-api-key': geminiApiKey,
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
      },
    }, (res) => {
      let data = ''
      res.on('data', c => data += c)
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data)
          if (res.statusCode !== 200) {
            const errMsg = parsed.error?.message || `HTTP ${res.statusCode}`
            reject(new Error(errMsg))
          } else {
            const text = parsed.candidates?.[0]?.content?.parts
              ?.filter(p => !p.thought).map(p => p.text).filter(Boolean).join(' ')
            resolve(text?.trim() || null)
          }
        }
        catch (err) { reject(new Error('Failed to parse API response: ' + err.message)) }
      })
    })
    req.on('timeout', () => { req.destroy(); reject(new Error(`Request timed out after ${Math.round(timeoutMs / 1000)} seconds`)) })
    req.on('error', (e) => reject(new Error(e.message)))
    req.write(body)
    req.end()
  })
}

// Routing wrapper
function callAI({ systemText, userText, maxTokens }) {
  if (aiProvider === 'gemini') {
    return callGemini({ systemText, userText, maxTokens })
  } else {
    return callAnthropic({ systemText, userText, maxTokens })
  }
}

// ── Champion intel: playbooks and scouting cards (see src/services/championIntel.js) ──
// Learned on demand and saved on this PC, so the coach knows more champions the more you play.
const intelPath = path.join(app.getPath('userData'), 'champion-intel.json')
let intelStore = null
const intelInFlight = new Map()   // key (playbook key or card key) -> promise of that batch
let intelPending = []             // promises still running, for get-champ-intel's wait

function loadIntelStore() {
  if (intelStore) return intelStore
  try { intelStore = Intel.sanitizeStore(JSON.parse(fs.readFileSync(intelPath, 'utf8'))) }
  catch { intelStore = Intel.emptyStore() }
  return intelStore
}
function saveIntelStore() {
  try {
    const tmp = `${intelPath}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(intelStore))
    fs.renameSync(tmp, intelPath)
  } catch (e) { console.error('Champion intel save failed:', e.message) }
}
const currentPatch = () => Intel.patchOf(ddVersion)

// Search-grounded call with a plain fallback (search can time out or be unavailable on a key).
async function callAIWithSearch({ systemText, userText, maxTokens, timeoutMs }) {
  try {
    const out = aiProvider === 'gemini'
      ? await callGeminiWithSearch({ systemText, userText, maxTokens, timeoutMs })
      : await callAnthropicWithSearch({ systemText, userText, maxTokens, timeoutMs })
    if (out) return out
  } catch (e) { console.log('Search call failed, retrying without search:', e.message) }
  return callAI({ systemText, userText, maxTokens })
}

/**
 * Make sure the playbook for `me` and a scouting card for every champion in `others` exist for this patch.
 * Missing ones are asked for in batches (one call per 5 champions, in parallel). Safe to call repeatedly:
 * anything already saved or already being fetched is skipped.
 */
function ensureIntel({ me, role, others }) {
  const hasKey = aiProvider === 'gemini' ? !!geminiApiKey : !!anthropicApiKey
  if (!hasKey || !me) return Promise.resolve(null)
  const store = loadIntelStore()
  const patch = currentPatch()
  const missing = Intel.findMissing(store, { me, role, others }, patch)
  if (missing.playbook && intelInFlight.has(Intel.playbookKey(me, role))) missing.playbook = null
  missing.cards = missing.cards.filter(n => !intelInFlight.has(Intel.norm(n)))
  const calls = Intel.planCalls(missing)
  if (!calls.length) return Promise.resolve(null)

  const run = async (call) => {
    const req = Intel.buildRequest(call, patch)
    const reply = await callAIWithSearch({ ...req, timeoutMs: 45000 })
    const { store: next, added } = Intel.mergeReply(loadIntelStore(), call, reply, patch || 'unknown')
    intelStore = next
    if (added.playbook || added.cards.length) saveIntelStore()
    return added
  }
  const batch = Promise.all(calls.map(c => run(c).catch(e => { console.error('Champion intel call failed:', e.message); return { playbook: false, cards: [] } })))
    .then(results => {
      const summary = {
        playbook: results.some(r => r.playbook) ? me : null,
        cards: results.flatMap(r => r.cards),
        known: Intel.knownCount(loadIntelStore()),
      }
      console.log(`Champion intel: playbook ${summary.playbook ? 'learned' : '-'}, ${summary.cards.length} cards learned, ${summary.known} champions known`)
      if ((summary.playbook || summary.cards.length) && mainWindow && !mainWindow.isDestroyed())
        mainWindow.webContents.send('champ-intel-updated', summary)
      return summary
    })
    .finally(() => {
      for (const k of keys) intelInFlight.delete(k)
      intelPending = intelPending.filter(p => p !== batch)
    })
  const keys = [
    ...(missing.playbook ? [Intel.playbookKey(me, role)] : []),
    ...missing.cards.map(n => Intel.norm(n)),
  ]
  for (const k of keys) intelInFlight.set(k, batch)
  intelPending.push(batch)
  return batch
}

/** Games on this champion (Battle Log + session history), for Learning mode's "auto" setting. */
function gamesOnChampion(champ) {
  const k = Intel.norm(champ)
  const ids = new Set()
  for (const g of [...loadBattleLog(), ...loadHistory()]) {
    if (Intel.norm(g.champion) === k) ids.add(g.matchId || g.date)
  }
  return ids.size
}
function learningModeSetting(cfg = loadConfig()) {
  return ['auto', 'on', 'off'].includes(cfg.learningMode) ? cfg.learningMode : 'auto'
}

// ── LCU helpers ───────────────────────────────────────────────────────────────
function findLockfile() {
  const cfg = loadConfig()
  const custom = cfg.lockfilePath
  if (custom && fs.existsSync(custom)) return custom
  for (const p of LOCKFILE_PATHS) {
    if (fs.existsSync(p)) return p
  }
  return null
}

function parseLockfile(content) {
  const parts = content.trim().split(':')
  return { port: parts[2], password: parts[3] }
}

function fetchLCU(lcuPath) {
  return new Promise((resolve, reject) => {
    const auth = Buffer.from(`riot:${lcuPass}`).toString('base64')
    const req  = https.request({
      hostname: '127.0.0.1',
      port: lcuPort,
      path: lcuPath,
      method: 'GET',
      rejectUnauthorized: false,
      timeout: 1500,
      headers: { 'Authorization': `Basic ${auth}` },
    }, (res) => {
      let data = ''
      res.on('data', c => data += c)
      res.on('end', () => {
        if (res.statusCode === 200) {
          try { resolve(JSON.parse(data)) } catch { reject(new Error('Invalid JSON')) }
        } else {
          reject(new Error(`HTTP ${res.statusCode}`))
        }
      })
    })
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')) })
    req.on('error', reject)
    req.end()
  })
}

function fetchJSON(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { rejectUnauthorized: true, timeout: 10000 }, (res) => {
      let data = ''
      res.on('data', c => data += c)
      res.on('end', () => { try { resolve(JSON.parse(data)) } catch { reject(new Error('parse')) } })
    })
    req.on('timeout', () => { req.destroy(); reject(new Error('Fetch timeout')) })
    req.on('error', reject)
  })
}

// ── Riot public API (match history scan) ───────────────────────────────────────
// Dev keys are rate-limited to 20 req/s — space calls out to stay well under that.
let riotQueueTail = Promise.resolve()
function fetchRiotAPI(urlPath) {
  const run = () => new Promise((resolve, reject) => {
    if (!riotApiKey) { reject(new Error('No Riot API key configured')); return }
    const req = https.get(`https://${riotRegion}.api.riotgames.com${urlPath}`, {
      timeout: 10000,
      headers: {
        'X-Riot-Token': riotApiKey,
        // Riot's edge/WAF blocks requests with no User-Agent (returns a bare 403) — send one.
        'User-Agent': 'RiftSensAI/1.0 (Electron)',
      },
    }, (res) => {
      let data = ''
      res.on('data', c => data += c)
      res.on('end', () => {
        if (res.statusCode === 200) {
          try { resolve(JSON.parse(data)) } catch { reject(new Error('Invalid JSON from Riot API')) }
        } else {
          console.log(`Riot API ${res.statusCode} on ${urlPath}:`, data.slice(0, 300))
          reject(new Error(`Riot API HTTP ${res.statusCode}`))
        }
      })
    })
    req.on('timeout', () => { req.destroy(); reject(new Error('Riot API timeout')) })
    req.on('error', reject)
  })
  const next = riotQueueTail.then(run, run)
  riotQueueTail = next.catch(() => {}).then(() => new Promise(r => setTimeout(r, 60)))
  return next
}

const matchDetailCache = {}   // matchId → parsed match json, cleared per app session
const riotPuuidCache = {}     // "gameName#tagLine" (lower) → puuid resolved via our own key

// LCU's puuid is issued under the League Client's own session, not our Riot API key —
// match-v5 rejects it with "Exception decrypting" (400) because encrypted puuids are
// tied to the key that issued them. Resolve a fresh one via account-v1 using Riot ID instead.
async function resolvePuuidForRiotAPI(gameName, tagLine) {
  if (!gameName || !tagLine) return null
  const cacheKey = `${gameName}#${tagLine}`.toLowerCase()
  if (riotPuuidCache[cacheKey]) return riotPuuidCache[cacheKey]
  try {
    const account = await fetchRiotAPI(`/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`)
    if (account?.puuid) riotPuuidCache[cacheKey] = account.puuid
    return account?.puuid ?? null
  } catch (e) {
    console.log(`resolvePuuidForRiotAPI failed for ${cacheKey}:`, e.message)
    return null
  }
}

// Returns { games, wins, losses, kda, csPerMin, champs: [{name,games,wins}], matches: [{champion,win,kills,deaths,assists}], display, currentChampRecord }
async function getMatchHistorySummary(puuid, currentChampionName) {
  const empty = { games: 0, wins: 0, losses: 0, kda: '', csPerMin: '', champs: [], matches: [], display: '', currentChampRecord: '', currentChampWins: 0, currentChampLosses: 0 }
  if (!riotApiKey) { console.log('getMatchHistorySummary skipped: no Riot API key loaded'); return empty }
  if (!puuid) { console.log('getMatchHistorySummary skipped: no puuid'); return empty }
  try {
    const ids = await fetchRiotAPI(`/lol/match/v5/matches/by-puuid/${puuid}/ids?start=0&count=8`)
    console.log(`getMatchHistorySummary: ${Array.isArray(ids) ? ids.length : 'invalid'} match ids for puuid ${puuid.slice(0, 8)}... region=${riotRegion}`)
    if (!Array.isArray(ids) || !ids.length) return empty

    let wins = 0, losses = 0
    let totalK = 0, totalD = 0, totalA = 0
    let totalCS = 0, totalMin = 0
    const champCounts = {}   // name → { games, wins }
    const matches = []       // per-game detail, most recent first (ids come back in that order)
    for (const id of ids) {
      let match = matchDetailCache[id]
      if (!match) {
        match = await fetchRiotAPI(`/lol/match/v5/matches/${id}`)
        matchDetailCache[id] = match
      }
      const p = match?.info?.participants?.find(pp => pp.puuid === puuid)
      if (!p) continue
      if (p.win) wins++; else losses++
      totalK += p.kills ?? 0
      totalD += p.deaths ?? 0
      totalA += p.assists ?? 0
      const cs = (p.totalMinionsKilled ?? 0) + (p.neutralMinionsKilled ?? 0)
      const minutes = (match.info.gameDuration ?? 0) / 60
      totalCS += cs
      totalMin += minutes
      matches.push({
        champion: p.championName,
        win: p.win,
        kills: p.kills ?? 0,
        deaths: p.deaths ?? 0,
        assists: p.assists ?? 0,
        csPerMin: minutes > 0 ? (cs / minutes).toFixed(1) : '0',
      })
      const entry = champCounts[p.championName] ?? { games: 0, wins: 0 }
      entry.games++
      if (p.win) entry.wins++
      champCounts[p.championName] = entry
    }
    const games = wins + losses
    if (games === 0) return empty

    const champs = Object.entries(champCounts)
      .map(([name, c]) => ({ name, games: c.games, wins: c.wins }))
      .sort((a, b) => b.games - a.games)

    const kda = `${(totalK / games).toFixed(1)} / ${(totalD / games).toFixed(1)} / ${(totalA / games).toFixed(1)}`
    const csPerMin = totalMin > 0 ? (totalCS / totalMin).toFixed(1) : ''

    const champsStr = champs
      .map(c => c.games > 1 ? `${c.name} ${c.wins}W-${c.games - c.wins}L` : c.name)
      .join(', ')
    const display = `Last ${games}: ${wins}W ${losses}L · ${champsStr}`

    let currentChampRecord = ''
    let currentChampWins = 0, currentChampLosses = 0
    if (currentChampionName) {
      const c = champCounts[currentChampionName]
      if (c) {
        currentChampWins = c.wins
        currentChampLosses = c.games - c.wins
        currentChampRecord = `${currentChampionName}: ${c.wins}W ${c.games - c.wins}L`
      } else {
        currentChampRecord = `No recent games on ${currentChampionName} (last ${games})`
      }
    }

    return { games, wins, losses, kda, csPerMin, champs, matches, display, currentChampRecord, currentChampWins, currentChampLosses }
  } catch (e) {
    console.log('getMatchHistorySummary error:', e.message)
    return empty
  }
}

async function loadChampionMap() {
  // Always load Data Dragon first so ddVersion and nameToInternal are populated for live patch kits/items
  try {
    const versions  = await fetchJSON('https://ddragon.leagueoflegends.com/api/versions.json')
    const version   = versions[0]
    ddVersion = version
    const champData = await fetchJSON(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`)
    champIdMap = {}; nameToId = {}; nameToInternal = {}
    for (const c of Object.values(champData.data)) {
      const id = parseInt(c.key)
      champIdMap[id] = c.name
      nameToId[c.name.toLowerCase()] = id
      nameToInternal[c.name.toLowerCase()] = c.id  // e.g. "AurelionSol", "Belveth"
    }
    console.log(`Champion map loaded from Data Dragon ${version}: ${Object.keys(champIdMap).length} champs`)
    return
  } catch (e) {
    console.log('Data Dragon champion map fetch failed, trying LCU fallback:', e.message)
  }

  // Fallback: LCU (works offline)
  try {
    const list = await fetchLCU('/lol-game-data/assets/v1/champions-summary.json')
    if (Array.isArray(list) && list.length > 10) {
      champIdMap = {}; nameToId = {}
      for (const c of list) {
        if (c.id > 0) {
          champIdMap[c.id] = c.name
          nameToId[c.name.toLowerCase()] = c.id
          if (c.alias) nameToInternal[c.name.toLowerCase()] = c.alias
        }
      }
      console.log(`Champion map loaded from LCU: ${Object.keys(champIdMap).length} champs`)
    }
  } catch (e) {
    console.error('Champion map failed entirely:', e.message)
  }
}

// ── Item recipe fetcher (Data Dragon) ─────────────────────────────────────────
// Builds "Name = Comp1 + Comp2 (Xg total)" lines for every purchasable Summoner's
// Rift item with a build path, so the AI never has to guess/hallucinate a recipe.
// Cached to disk keyed by Data Dragon version — only re-fetches on a patch change.
async function loadItemRecipes() {
  try {
    let version = ddVersion
    if (!version) {
      const versions = await fetchJSON('https://ddragon.leagueoflegends.com/api/versions.json')
      version = versions[0]
    }

    let cached = null
    try { cached = JSON.parse(fs.readFileSync(itemCachePath, 'utf8')) } catch {}
    if (cached && cached.version === version && cached.text) {
      itemRecipesText = cached.text
      gameRulesCached = null
      console.log(`Item recipes loaded from cache (Data Dragon ${version}): ${cached.count} items`)
      return
    }

    const itemData = await fetchJSON(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/item.json`)
    const idToName = {}
    for (const [id, item] of Object.entries(itemData.data)) idToName[id] = item.name

    const seen = new Set()
    const lines = []
    for (const item of Object.values(itemData.data)) {
      if (!item.maps?.['11'] || !item.gold?.purchasable) continue
      if ((item.depth ?? 1) < 2) continue           // skip basic components, not "recipes"
      if (!item.from || item.from.length === 0) continue
      if (seen.has(item.name)) continue             // dedup alt item-IDs for the same name
      seen.add(item.name)
      const comps = item.from.map(id => idToName[id] ?? '?').join(' + ')
      lines.push(`${item.name} = ${comps} (${item.gold.total}g total)`)
    }

    itemRecipesText = lines.join(' | ')
    gameRulesCached = null   // force getGameRulesText() to rebuild with fresh recipes
    try {
      fs.writeFileSync(itemCachePath, JSON.stringify({ version, text: itemRecipesText, count: lines.length }))
    } catch {}
    console.log(`Item recipes loaded from Data Dragon ${version}: ${lines.length} items`)
  } catch (e) {
    // Fail soft — fall back to whatever's cached on disk (even from an older version)
    // rather than leaving the AI with zero recipe grounding.
    try {
      const cached = JSON.parse(fs.readFileSync(itemCachePath, 'utf8'))
      if (cached?.text) { itemRecipesText = cached.text; gameRulesCached = null }
    } catch {}
    console.error('Item recipe fetch failed:', e.message)
  }
}

// ── Champion kit fetcher (Data Dragon primary, Meraki fallback) ───────────────
function toMerakiName(displayName) {
  // Use the accurate internal name from Data Dragon if available
  const internal = nameToInternal[displayName.toLowerCase()]
  if (internal) return internal
  // Fallback normalization: remove spaces, dots, apostrophes
  return displayName.replace(/['’\s.]/g, '')
}

function cleanAbilityDesc(text) {
  if (!text) return ''
  return text
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\{\{[^}]*\}\}/g, '#')
    .replace(/&nbsp;/g, ' ')
    .replace(/\b(?:a\s+)?refraction nova\b/gi, 'a protective wave')
    .replace(/\bThe nova\b/g, 'It')
    .replace(/\s+/g, ' ')
    .trim()
}

async function fetchChampionKit(displayName) {
  const internalName = toMerakiName(displayName)

  // 1. Primary: Riot official Data Dragon CDN (always on current live patch)
  try {
    let version = ddVersion
    if (!version) {
      const versions = await fetchJSON('https://ddragon.leagueoflegends.com/api/versions.json')
      version = versions[0]
      ddVersion = version
    }
    const ddData = await fetchJSON(
      `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion/${internalName}.json`
    )
    const champ = ddData?.data?.[internalName] || Object.values(ddData?.data ?? {})[0]
    if (champ && Array.isArray(champ.spells)) {
      const fmtDesc = (name, rawDesc, label) => {
        if (!name) return null
        const desc = cleanAbilityDesc(rawDesc)
        const short = desc.length > 140 ? desc.slice(0, 140) + '...' : desc
        return short ? `${label}(${name}: ${short})` : `${label}(${name})`
      }
      const labels = ['Q', 'W', 'E', 'R']
      const parts = [
        fmtDesc(champ.passive?.name, champ.passive?.description, 'Passive'),
        ...champ.spells.slice(0, 4).map((s, idx) => fmtDesc(s.name, s.description, labels[idx])),
      ].filter(Boolean)
      if (parts.length) return parts.join(' | ')
    }
  } catch (e) {
    console.log(`Data Dragon kit fetch failed for ${internalName}, trying Meraki fallback:`, e.message)
  }

  // 2. Fallback: Meraki Analytics
  try {
    const data = await fetchJSON(
      `https://cdn.merakianalytics.com/riot/lol/resources/latest/en-US/champions/${internalName}.json`
    )
    const abilities = data.abilities
    if (!abilities) return null

    const parseSlot = (key, label) => {
      const ab = abilities[key]?.[0]
      if (!ab?.name) return null
      const raw  = ab.effects?.[0]?.description ?? ''
      const desc = cleanAbilityDesc(raw)
      const dot  = desc.indexOf('. ')
      const short = dot > 0 && dot < 110 ? desc.slice(0, dot + 1) : desc.slice(0, 110)
      return short ? `${label}(${ab.name}: ${short})` : `${label}(${ab.name})`
    }

    const parts = [
      parseSlot('P', 'Passive'),
      parseSlot('Q', 'Q'),
      parseSlot('W', 'W'),
      parseSlot('E', 'E'),
      parseSlot('R', 'R'),
    ].filter(Boolean)

    return parts.length ? parts.join(' | ') : null
  } catch (e) {
    console.log(`Meraki fetch failed for ${internalName}:`, e.message)
    return null
  }
}

// ── Champ select window ───────────────────────────────────────────────────────
function createChampSelectWindow() {
  if (champSelectWindow && !champSelectWindow.isDestroyed()) return
  const cfg = loadConfig()
  const { width: sw } = screen.getPrimaryDisplay().workAreaSize
  const w = 760, h = 415
  champSelectWindow = new BrowserWindow({
    width: w, height: h,
    x: cfg.csBarX ?? Math.floor((sw - w) / 2),
    y: cfg.csBarY ?? 90,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'champ-select-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  champSelectWindow.loadFile(path.join(__dirname, 'src', 'champ-select.html'))
  champSelectWindow.setAlwaysOnTop(true, 'screen-saver')
  { const w = champSelectWindow; champSelectWindow.on('closed', () => { if (champSelectWindow === w) champSelectWindow = null }) }   // a replaced window must not clear its successor
  champSelectWindow.on('moved', () => {
    if (champSelectWindow && !champSelectWindow.isDestroyed()) {
      const [x, y] = champSelectWindow.getPosition()
      saveConfig({ csBarX: x, csBarY: y })
    }
  })
}

function closeChampSelectWindow() {
  if (champSelectWindow && !champSelectWindow.isDestroyed()) {
    champSelectWindow.close()
    champSelectWindow = null
  }
  lastCSKey = null
}

// ── Game scout window (F10 toggle, in-game opponent scan) ──────────────────────
let gameScoutWindow = null

function createGameScoutWindow() {
  if (gameScoutWindow && !gameScoutWindow.isDestroyed()) { gameScoutWindow.focus(); return }
  const cfg = loadConfig()
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize
  const w = 920, h = 620
  gameScoutWindow = new BrowserWindow({
    width: w, height: h,
    x: cfg.scoutX ?? Math.floor((sw - w) / 2),
    y: cfg.scoutY ?? Math.floor((sh - h) / 2),
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'game-scout-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  gameScoutWindow.loadFile(path.join(__dirname, 'src', 'game-scout.html'))
  gameScoutWindow.setAlwaysOnTop(true, 'screen-saver')
  gameScoutWindow.on('moved', () => {
    if (gameScoutWindow && !gameScoutWindow.isDestroyed()) {
      const [x, y] = gameScoutWindow.getPosition()
      saveConfig({ scoutX: x, scoutY: y })
    }
  })
  { const w = gameScoutWindow; gameScoutWindow.on('closed', () => { if (gameScoutWindow === w) gameScoutWindow = null }) }   // a replaced window must not clear its successor
  gameScoutWindow.webContents.once('did-finish-load', () => {
    if (scoutPlayers.length) sendScoutData()
  })
}

function toggleGameScoutWindow() {
  if (!SCOUT_ENABLED) return
  if (gameScoutWindow && !gameScoutWindow.isDestroyed()) { gameScoutWindow.close(); return }
  createGameScoutWindow()
}

const LANE_ORDER = { TOP: 0, JUNGLE: 1, MIDDLE: 2, BOTTOM: 3, UTILITY: 4 }
const byLane = (a, b) => (LANE_ORDER[a.position] ?? 5) - (LANE_ORDER[b.position] ?? 5)

function sendScoutData() {
  if (!gameScoutWindow || gameScoutWindow.isDestroyed()) return
  const allies  = scoutPlayers.filter(p => p.isAlly).sort(byLane)
  const enemies = scoutPlayers.filter(p => !p.isAlly).sort(byLane)
  gameScoutWindow.webContents.send('scout-data', { allies, enemies })
}

ipcMain.on('close-scout', () => { if (gameScoutWindow && !gameScoutWindow.isDestroyed()) gameScoutWindow.close() })

// ── Dashboard window ─────────────────────────────────────────────────────────
// A plain resizable/movable window, not gated behind second-monitor detection —
// drag it to a second display if you have one, or just resize/place it on your
// primary screen. Content reflows responsively (see dashboard.css) rather than
// assuming a fixed size.
let dashboardWindow = null
let lastDashboardPayload = null

function createDashboardWindow() {
  if (dashboardWindow && !dashboardWindow.isDestroyed()) { dashboardWindow.focus(); return }
  const cfg = loadConfig()
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize
  const w = cfg.dashboardW ?? 420, h = cfg.dashboardH ?? 560
  dashboardWindow = new BrowserWindow({
    width: w, height: h,
    minWidth: 280, minHeight: 320,
    x: cfg.dashboardX ?? Math.floor((sw - w) / 2),
    y: cfg.dashboardY ?? Math.floor((sh - h) / 2),
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: true,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'dashboard-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  dashboardWindow.loadFile(path.join(__dirname, 'src', 'dashboard.html'))
  dashboardWindow.setAlwaysOnTop(true, 'screen-saver')

  const savePosition = () => {
    if (!dashboardWindow || dashboardWindow.isDestroyed()) return
    const [x, y] = dashboardWindow.getPosition()
    saveConfig({ dashboardX: x, dashboardY: y })
  }
  const saveSize = () => {
    if (!dashboardWindow || dashboardWindow.isDestroyed()) return
    const [width, height] = dashboardWindow.getSize()
    saveConfig({ dashboardW: width, dashboardH: height })
  }
  dashboardWindow.on('moved', savePosition)
  dashboardWindow.on('resized', saveSize)   // once per resize, not every step
  { const w = dashboardWindow; dashboardWindow.on('closed', () => { if (dashboardWindow === w) dashboardWindow = null }) }   // a replaced window must not clear its successor
  dashboardWindow.webContents.once('did-finish-load', () => {
    if (lastDashboardPayload) dashboardWindow.webContents.send('dashboard-data', lastDashboardPayload)
  })
}

function toggleDashboardWindow() {
  if (dashboardWindow && !dashboardWindow.isDestroyed()) { dashboardWindow.close(); return }
  createDashboardWindow()
}

ipcMain.on('close-dashboard', () => { if (dashboardWindow && !dashboardWindow.isDestroyed()) dashboardWindow.close() })
ipcMain.on('toggle-dashboard', () => toggleDashboardWindow())
ipcMain.on('dashboard-update', (_, payload) => {
  lastDashboardPayload = payload
  if (dashboardWindow && !dashboardWindow.isDestroyed()) dashboardWindow.webContents.send('dashboard-data', payload)
})

// ── Post-game window ──────────────────────────────────────────────────────────
let postGameWindow = null

function createPostGameWindow(data) {
  if (postGameWindow && !postGameWindow.isDestroyed()) postGameWindow.close()
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize
  const deathCount = Array.isArray(data?.deathLog) ? data.deathLog.length : 0
  const targetH = deathCount > 0 ? (415 + Math.min(deathCount, 12) * 37) : 370
  const w = 880, h = Math.min(targetH, Math.max(480, sh - 60))
  postGameWindow = new BrowserWindow({
    width: w, height: h,
    minWidth: 740, minHeight: 360,
    x: Math.floor((sw - w) / 2),
    y: Math.floor((sh - h) / 2),
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    hasShadow: false,
    focusable: true,   // needs to be clickable so user can close it
    webPreferences: {
      preload: path.join(__dirname, 'post-game-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  postGameWindow.loadFile(path.join(__dirname, 'src', 'post-game.html'))
  postGameWindow.setAlwaysOnTop(true, 'screen-saver')
  { const w = postGameWindow; postGameWindow.on('closed', () => { if (postGameWindow === w) postGameWindow = null }) }   // a replaced window must not clear its successor
  const drillToGrade = data?.activeDrill || selectActiveHabitDrill(loadBattleLog(), loadHistory())
  const drillResult  = evaluateHabitDrill(drillToGrade, data)
  const enrichedData = { ...data, drillResult }
  const win = postGameWindow
  win.webContents.once('did-finish-load', () => {
    if (!win.isDestroyed()) win.webContents.send('post-game-data', enrichedData)
  })
}

// ── LCU polling ───────────────────────────────────────────────────────────────
function processChampSelect(session) {
  const myCell = session.localPlayerCellId
  const me     = (session.myTeam ?? []).find(p => p.cellId === myCell)
  if (!me) return

  const pos      = (me.assignedPosition || 'unknown').toUpperCase()
  const resolve  = id => (id > 0 ? (champIdMap[id] || `#${id}`) : null)

  const myTeam = (session.myTeam ?? []).map(p => ({
    position:   (p.assignedPosition || '').toUpperCase(),
    champion:   resolve(p.championId),
    championId: p.championId,
    summonerId: p.summonerId,
    spell1:     p.spell1Id ?? 0,
    spell2:     p.spell2Id ?? 0,
    isMe:       p.cellId === myCell,
  }))

  const theirTeam = (session.theirTeam ?? []).map(p => ({
    position:   (p.assignedPosition || '').toUpperCase(),
    champion:   resolve(p.championId),
    championId: p.championId,
    summonerId: p.summonerId,
    spell1:     p.spell1Id ?? 0,
    spell2:     p.spell2Id ?? 0,
  }))

  // Roles from this champ select only (fresh each draft), used for our own team in Swiftplay
  lcuAssignedByChamp = {}
  for (const m of myTeam) {
    if (m.champion && m.position) lcuAssignedByChamp[m.champion] = m.position
  }

  const bans = []
  for (const group of (session.actions ?? [])) {
    for (const act of group) {
      if (act.type === 'ban' && act.completed && act.championId > 0) {
        const n = resolve(act.championId)
        if (n) bans.push(n)
      }
    }
  }

  const myLocked     = resolve(me.championId)
  let hoveredId      = me.championPickIntent ?? 0
  if (!hoveredId && !me.championId) {
    for (const group of (session.actions ?? [])) {
      for (const act of group) {
        if (act.type === 'pick' && act.actorCellId === myCell && !act.completed && act.championId > 0) {
          hoveredId = act.championId
        }
      }
    }
  }
  const myHovered    = resolve(hoveredId)
  const myChampionId = me.championId ?? 0
  const mySummonerId = me.summonerId  ?? 0
  const state        = { position: pos, myTeam, theirTeam, bans, myLocked, myHovered, myChampionId, mySummonerId }
  const key      = JSON.stringify(state)
  if (key === lastCSKey) return
  lastCSKey = key

  // Everyone has locked in: start learning any champion we don't know yet, so it's ready by the loading screen.
  if (session.timer?.phase === 'FINALIZATION' && myLocked && !myLocked.startsWith('#')) {
    const others = [...myTeam, ...theirTeam].map(p => p.champion).filter(n => n && !n.startsWith('#') && n !== myLocked)
    ensureIntel({ me: myLocked, role: pos, others })
  }

  createChampSelectWindow()
  if (champSelectWindow && !champSelectWindow.isDestroyed())
    champSelectWindow.webContents.send('cs-update', state)
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send('champ-select-active')
}

async function fetchLCUMastery() {
  let list = null
  try {
    list = await fetchLCU('/lol-champion-mastery/v1/local-player/champion-mastery')
  } catch {
    if (lcuSummonerId) {
      try {
        list = await fetchLCU(`/lol-champion-mastery/v1/champion-mastery/by-summoner/${lcuSummonerId}`)
      } catch {}
    }
  }
  if (!Array.isArray(list) || !list.length) return
  const sorted = [...list].sort((a, b) => (b.championPoints ?? 0) - (a.championPoints ?? 0))
  const names = []
  for (const item of sorted) {
    const name = champIdMap[item.championId]
    if (name && !names.includes(name)) names.push(name)
    if (names.length >= 10) break
  }
  if (names.length) {
    lcuTopMastery = names
    console.log(`LCU top mastery loaded: ${names.slice(0, 5).join(', ')}`)
  }
}

function startLCUPolling() {
  lcuPollInterval = setInterval(async () => {
    const lockPath = findLockfile()
    if (!lockPath) {
      if (champSelectWindow) closeChampSelectWindow()
      return
    }
    try {
      const { port, password } = parseLockfile(fs.readFileSync(lockPath, 'utf8'))
      if (port !== lcuPort || password !== lcuPass) {
        lcuPort = port; lcuPass = password
        lcuSummonerId = null   // reset so we re-fetch on next tick
        lcuMasteryFetched = false
      }
      if (!lcuSummonerId) {
        try {
          const me = await fetchLCU('/lol-summoner/v1/current-summoner')
          if (me?.summonerId) lcuSummonerId = me.summonerId
        } catch { /* not ready yet */ }
      }
      if (lcuSummonerId && !lcuMasteryFetched && Object.keys(champIdMap).length > 10) {
        lcuMasteryFetched = true
        fetchLCUMastery().catch(() => {})
      }
      const session = await fetchLCU('/lol-champ-select/v1/session')
      processChampSelect(session)
    } catch {
      // Not in champ select — close window if open
      if (champSelectWindow) {
        closeChampSelectWindow()
        if (mainWindow && !mainWindow.isDestroyed())
          mainWindow.webContents.send('champ-select-ended')
      }
    }
  }, 2000)
}

// ── Main window ───────────────────────────────────────────────────────────────
function createWindow() {
  const cfg = loadConfig()
  const { width: screenWidth } = screen.getPrimaryDisplay().workAreaSize

  initAI(cfg)

  mainWindow = new BrowserWindow({
    width: 960,
    height: 72,
    x: cfg.barX ?? Math.floor((screenWidth - 960) / 2),
    y: cfg.barY ?? 8,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: false,
    hasShadow: false,
    title: 'Rift SensAI',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'))
  mainWindow.setAlwaysOnTop(true, 'screen-saver')

  createNotifWindow()

  mainWindow.on('moved', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const [x, y] = mainWindow.getPosition()
      saveConfig({ barX: x, barY: y })
    }
  })
  { const w = mainWindow; mainWindow.on('closed', () => { if (mainWindow === w) mainWindow = null }) }   // a replaced window must not clear its successor

  startPolling()
}

function createNotifWindow() {
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize
  const w = 680, h = 130
  notifWindow = new BrowserWindow({
    width: w, height: h,
    x: Math.floor((sw - w) / 2),
    y: Math.floor(sh * 0.28),
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'notif-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  notifWindow.loadFile(path.join(__dirname, 'src', 'notif.html'))
  notifWindow.setAlwaysOnTop(true, 'screen-saver')
  notifWindow.setIgnoreMouseEvents(true, { forward: true })
  { const w = notifWindow; notifWindow.on('closed', () => { if (notifWindow === w) notifWindow = null }) }   // a replaced window must not clear its successor
}


// ── Update checker ────────────────────────────────────────────────────────────
function fetchLatestRelease() {
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'api.github.com',
      path: '/repos/dkyk0929/lol-coach-overlay/releases/latest',
      method: 'GET',
      headers: { 'User-Agent': 'lol-coach-overlay' },
      timeout: 5000,
    }, (res) => {
      let data = ''
      res.on('data', chunk => data += chunk)
      res.on('end', () => {
        try { resolve(JSON.parse(data)) } catch { reject(new Error('Invalid JSON')) }
      })
    })
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')) })
    req.on('error', reject)
    req.end()
  })
}

// Returns true if `a` (e.g. "1.8.2" or "2.1.1-beta.1") is newer than `b`
function isNewerVersion(a, b) {
  if (!a || !b) return false
  const parseParts = (v) => String(v).replace(/^v/, '').split('.').map(part => {
    const num = parseInt(String(part).replace(/\D.*$/, ''), 10)
    return isNaN(num) ? 0 : num
  })
  const pa = parseParts(a)
  const pb = parseParts(b)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] ?? 0, nb = pb[i] ?? 0
    if (na !== nb) return na > nb
  }
  return false
}

async function checkForUpdate() {
  try {
    const release = await fetchLatestRelease()
    const latestTag = (release?.tag_name ?? '').replace(/^v/, '')
    if (!latestTag) return
    const current = app.getVersion()
    if (isNewerVersion(latestTag, current)) {
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'Update available',
        message: `A new version is available: v${latestTag} (you have v${current})`,
        detail: release.name || '',
        buttons: ['Download Update', 'Later'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      })
      if (response === 0) {
        shell.openExternal(release.html_url || 'https://github.com/dkyk0929/lol-coach-overlay/releases/latest')
      }
    }
  } catch (e) {
    console.error('Update check failed:', e.message)
  }
}

function fetchGameData() {
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: '127.0.0.1',
      port: 2999,
      path: '/liveclientdata/allgamedata',
      method: 'GET',
      rejectUnauthorized: false,
      timeout: 1500,
    }, (res) => {
      let data = ''
      res.on('data', chunk => data += chunk)
      res.on('end', () => {
        try { resolve(JSON.parse(data)) } catch { reject(new Error('Invalid JSON')) }
      })
    })
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')) })
    req.on('error', reject)
    req.end()
  })
}

function fetchEventsOnly() {
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: '127.0.0.1',
      port: 2999,
      path: '/liveclientdata/eventdata',
      method: 'GET',
      rejectUnauthorized: false,
      timeout: 800,
    }, (res) => {
      let data = ''
      res.on('data', chunk => data += chunk)
      res.on('end', () => {
        try { resolve(JSON.parse(data)) } catch { reject(new Error('Invalid JSON')) }
      })
    })
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')) })
    req.on('error', reject)
    req.end()
  })
}

// ── Game scout window ─────────────────────────────────────────────────────────
function showGameScout(gameData) {
  if (gameScoutShown) return

  const allPlayers = gameData.allPlayers ?? []
  // Wait until the game actually has player data — first polls during loading
  // screen sometimes return an empty allPlayers array
  if (allPlayers.length === 0) return

  gameScoutShown = true

  const activePlayer = gameData.activePlayer ?? {}
  const myNames = [activePlayer.summonerName, activePlayer.riotId, activePlayer.riotIdGameName]
    .filter(s => typeof s === 'string' && s.trim())
  const cleanName = s => typeof s === 'string' ? s.split('#')[0].toLowerCase().trim() : ''
  const isMePlayer = p => {
    if (!p || !myNames.length) return false
    const pNames = [p.summonerName, p.riotId, p.riotIdGameName].filter(s => typeof s === 'string' && s.trim())
    return myNames.some(mn => {
      const cmn = cleanName(mn)
      return cmn && pNames.some(pn => cleanName(pn) === cmn)
    })
  }

  // Find which team the local player is on
  const me     = allPlayers.find(isMePlayer)
  const myTeam = me?.team ?? (allPlayers[0]?.team ?? 'ORDER')

  const mapPlayer = p => ({
    summonerName: p.summonerName || p.riotId || p.riotIdGameName || '',
    champion:     p.championName
                  ?? (p.rawChampionName?.replace(/^game_character_displayname_/i, '') ?? '?'),
    championId:   nameToId[(p.championName ?? '').toLowerCase()] ?? 0,
    position:     (p.position || '').toUpperCase(),
    isMe:         isMePlayer(p),
  })

  const allies  = allPlayers.filter(p => p.team === myTeam).map(p => ({ ...mapPlayer(p), isAlly: true }))
  const enemies = allPlayers.filter(p => p.team !== myTeam).map(p => ({ ...mapPlayer(p), isAlly: false }))

  // Cache for AI coaching context
  scoutPlayers = [...allies, ...enemies]
  scoutStats   = {}
  sendScoutData()

  console.log(`Scout: ${allies.length} allies, ${enemies.length} enemies (myTeam=${myTeam})`)

  // Playbook + scouting cards for anything not learned in champ select (blind pick, a late swap, a new patch)
  const meP = allies.find(p => p.isMe)
  if (meP?.champion) {
    const isAram = gameData.gameData?.mapNumber === 12
    intelGame = { me: meP.champion, role: isAram ? 'ARAM' : (meP.position || 'ANY'), allies: allies.filter(p => !p.isMe).map(p => p.champion), enemies: enemies.map(p => p.champion) }
    ensureIntel({ me: intelGame.me, role: intelGame.role, others: [...intelGame.allies, ...intelGame.enemies] })
  }

  // Fetch current champion kit from Meraki (live patch data)
  const myChamp = allies.find(p => p.isMe)
  if (myChamp?.champion) {
    currentChampKit = null
    fetchChampionKit(myChamp.champion).then(kit => {
      currentChampKit = kit
      console.log(`Meraki kit loaded for ${myChamp.champion}:`, kit ? 'OK' : 'failed')
    })
  }
}

// ── Role assignment for modes where the Live Client API leaves `position` blank (e.g. Swiftplay) ──
// Roles are known to the game at loading screen but may not be exposed. Fill gaps from:
//  1. LCU champ-select assignedPosition (own team), 2. Smite => JUNGLE, 3. roster order
let lcuAssignedByChamp = {}
const ROLE_ORDER = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']
const hasRole = (p) => ROLE_ORDER.includes(String(p?.position || '').toUpperCase())
const hasSmite = (p) => [p?.summonerSpells?.summonerSpellOne, p?.summonerSpells?.summonerSpellTwo]
  .some(sp => /smite/i.test(`${sp?.displayName || ''} ${sp?.rawDisplayName || ''}`))

function fillMissingPositions(data) {
  const players = data?.allPlayers
  if (!Array.isArray(players) || players.length < 2) return
  // Our team = the side with the most champions from our draft (blind modes can mirror a champion)
  const votes = {}
  for (const p of players) if (lcuAssignedByChamp[p.championName]) votes[p.team] = (votes[p.team] || 0) + 1
  const myTeamId = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0]
  for (const team of [...new Set(players.map(p => p.team))]) {
    const roster = players.filter(p => p.team === team)
    if (roster.every(hasRole)) continue
    const taken = new Set(roster.filter(hasRole).map(p => p.position.toUpperCase()))
    const open = roster.filter(p => !hasRole(p))
    const assign = (p, role) => { p.position = role; p.positionInferred = true; taken.add(role); open.splice(open.indexOf(p), 1) }
    for (const p of [...open]) {                       // 1. LCU assignment
      const r = team === myTeamId ? lcuAssignedByChamp[p.championName] : null   // never guess enemy roles from our draft
      if (r && !taken.has(r)) assign(p, r)
    }
    for (const p of [...open]) {                       // 2. Smite carrier is the jungler
      if (!taken.has('JUNGLE') && hasSmite(p)) assign(p, 'JUNGLE')
    }
    if (roster.length === 5) {                         // 3. roster order for what's left
      const free = ROLE_ORDER.filter(r => !taken.has(r))
      for (const p of [...open]) { if (free.length) assign(p, free.shift()) }
    }
  }
}

// The Live Client's gameMode may not name Swiftplay, so ask the League client which queue this is
let currentQueueIsSwiftplay = false
let queueInfoKnown = false
let queueInfoLastTry = 0
function refreshQueueInfo() {
  if (queueInfoKnown || !lcuPort || !lcuPass) return
  const now = Date.now()
  if (now - queueInfoLastTry < 5000) return
  queueInfoLastTry = now
  fetchLCU('/lol-gameflow/v1/session').then((s) => {
    // Only trust the queue while a match is actually running (a lobby can show a different queue)
    if (!['InProgress', 'Reconnect'].includes(s?.phase)) return
    const q = s?.gameData?.queue
    if (!q) return
    queueInfoKnown = true
    currentQueueIsSwiftplay = q.id === 480 || /swift/i.test(`${q.gameMode || ''} ${q.name || ''} ${q.description || ''}`)
  }).catch(() => {})
}
function resetQueueInfo() { queueInfoKnown = false; currentQueueIsSwiftplay = false; queueInfoLastTry = 0 }

function startPolling() {
  let pollInFlight = false
  const scheduleNext = () => {
    clearTimeout(pollInterval)
    pollInterval = setTimeout(poll, gameWasRunning ? 500 : 1500)
  }
  const poll = async () => {
    if (pollInFlight) { scheduleNext(); return }
    pollInFlight = true
    try {
      const data = await fetchGameData()
      gameWasRunning = true
      // Cache Win/Lose result during normal polling so it survives API shutdown
      const events = data?.events?.Events ?? []
      for (const ev of events) {
        if (ev.EventName === 'GameEnd' && ev.Result) {
          cachedGameResult = ev.Result
        }
      }
      fillMissingPositions(data)
      refreshQueueInfo()
      if (data) data.swiftplay = currentQueueIsSwiftplay
      showGameScout(data)
      if (mainWindow && !mainWindow.isDestroyed())
        mainWindow.webContents.send('game-data', data)
    } catch {
      if (gameWasRunning) {
        resetQueueInfo()
        // Game just ended — try one final events fetch to capture GameEnd result.
        // Even if the API is already down we still send cachedGameResult if we have it.
        gameWasRunning = false
        try {
          const evData = await fetchEventsOnly()
          // Merge cached result into event list in case this fetch missed it
          if (cachedGameResult && !evData?.Events?.some(e => e.EventName === 'GameEnd')) {
            evData.Events = [...(evData.Events ?? []), { EventName: 'GameEnd', Result: cachedGameResult }]
          }
          if (mainWindow && !mainWindow.isDestroyed())
            mainWindow.webContents.send('final-events', evData)
        } catch {
          // API fully down — synthesize the event from cached result if available
          if (cachedGameResult && mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('final-events', {
              Events: [{ EventName: 'GameEnd', Result: cachedGameResult }]
            })
          }
        }
        cachedGameResult = null  // reset for next game
      }
      if (mainWindow && !mainWindow.isDestroyed())
        mainWindow.webContents.send('game-not-running')
      // Reset so scout data is fresh next game
      gameScoutShown  = false
      scoutPlayers    = []
      scoutStats      = {}
      currentChampKit = null
      intelGame       = null
    } finally {
      pollInFlight = false
      scheduleNext()
    }
  }
  poll()
}

// ── IPC ───────────────────────────────────────────────────────────────────────
ipcMain.on('close-window',    () => app.quit())
ipcMain.on('minimize-window', () => mainWindow?.minimize())

ipcMain.on('open-battle-log',   () => createBattleLogWindow())
ipcMain.on('toggle-battle-log', (_, tab) => {
  if (battleLogWindow && !battleLogWindow.isDestroyed()) battleLogWindow.close()
  else createBattleLogWindow(tab)
})
ipcMain.on('close-battle-log', () => { if (battleLogWindow && !battleLogWindow.isDestroyed()) battleLogWindow.close() })
ipcMain.on('fit-battle-log-height', (_, desiredH) => {
  if (!battleLogWindow || battleLogWindow.isDestroyed()) return
  const want = Math.ceil(Number(desiredH) || 0)
  if (want < 400) return
  const bounds = battleLogWindow.getBounds()
  const wa = screen.getDisplayMatching(bounds).workArea
  const maxH = Math.max(480, wa.height - 32)
  const targetH = Math.min(maxH, Math.max(520, want))
  if (Math.abs(bounds.height - targetH) <= 2) return
  let nextY = bounds.y
  if (nextY + targetH > wa.y + wa.height - 12) {
    nextY = Math.max(wa.y + 12, wa.y + Math.floor((wa.height - targetH) / 2))
  }
  battleLogWindow.setBounds({ x: bounds.x, y: nextY, width: bounds.width, height: targetH })
})
ipcMain.on('save-battle-log',  (_, entry) => saveBattleLogEntry(entry))
ipcMain.handle('get-battle-log', () => loadBattleLog())
ipcMain.handle('set-trends-range', (_, r) => {
  const range = r === 'all' ? 'all' : [20, 50, 100].includes(Number(r)) ? Number(r) : 20
  saveConfig({ trendsRange: range })
  pushBattleLogData()
  return range
})

function buildValidChampCatalog() {
  const validByNorm = {}
  for (const name of Object.values(champIdMap)) {
    const k = String(name || '').toLowerCase().replace(/[^a-z]/g, '')
    if (k) validByNorm[k] = name
  }
  return validByNorm
}

ipcMain.handle('ai-trends-recommend', async (_, forceRefresh = false) => {
  if (!hasActiveAiKey()) return { ok: false, error: 'no-key' }

  const battleLog = loadBattleLog()
  const history   = loadHistory()
  const range     = trendsRange()
  const limit     = range === 'all' ? Infinity : range
  const extraExclude = [...sessionDismissedRecs.values()]
  const req       = buildChampionFitRequest(battleLog, history, limit, lcuTopMastery, { count: 3, extraExclude })
  if (!req) return { ok: false, error: 'too-few-games' }

  const rangeKey = String(range)
  const store    = loadChampRecs()
  const cached   = sessionRecsByRange[rangeKey] || store.byRange?.[rangeKey]
  if (!forceRefresh && cached && cached.fingerprint === req.meta.fingerprint && Array.isArray(cached.picks) && cached.picks.length) {
    const champIds = {}
    for (const p of cached.picks) { const id = lookupChampId(p.champion); if (id) champIds[p.champion] = id }
    return { ok: true, data: cached, champIds, fromCache: true, skippedCount: sessionDismissedRecs.size }
  }

  try {
    const raw = await callAI({
      systemText: req.systemText + getGameRulesText(),
      userText: req.userText,
      maxTokens: req.maxTokens,
    })
    const parsed = parseChampionFitReply(raw, buildValidChampCatalog(), req.meta.excludedChamps, 3)
    if (!parsed) return { ok: false, error: 'parse-failed' }

    const entry = {
      ...parsed,
      range,
      sampleSize: req.meta.sampleSize,
      primaryRole: req.meta.primaryRole,
      fingerprint: req.meta.fingerprint,
      generatedAt: new Date().toISOString(),
    }
    if (sessionDismissedRecs.size === 0) {
      saveChampRecs({ byRange: { ...(store.byRange || {}), [rangeKey]: entry }, latest: entry })
      delete sessionRecsByRange[rangeKey]
    } else {
      sessionRecsByRange[rangeKey] = entry
    }
    pushBattleLogData()
    const champIds = {}
    for (const p of entry.picks) { const id = lookupChampId(p.champion); if (id) champIds[p.champion] = id }
    return { ok: true, data: entry, champIds, fromCache: false, skippedCount: sessionDismissedRecs.size }
  } catch (e) {
    console.error('AI trends recommend error:', e.message)
    return { ok: false, error: e.message || 'request-failed' }
  }
})

ipcMain.handle('ai-trends-swap', async (_, { champion, index } = {}) => {
  if (!hasActiveAiKey()) return { ok: false, error: 'no-key' }
  if (!champion || typeof index !== 'number') return { ok: false, error: 'invalid-swap' }

  const norm = String(champion).toLowerCase().replace(/[^a-z]/g, '')
  if (norm) sessionDismissedRecs.set(norm, String(champion))

  const battleLog = loadBattleLog()
  const history   = loadHistory()
  const range     = trendsRange()
  const limit     = range === 'all' ? Infinity : range
  const rangeKey  = String(range)
  const store     = loadChampRecs()
  const current   = sessionRecsByRange[rangeKey] || store.byRange?.[rangeKey] || store.latest
  const curPicks  = Array.isArray(current?.picks) ? [...current.picks] : []
  const stillShown = curPicks.filter((_, i) => i !== index).map(p => p?.champion).filter(Boolean)
  const extraExclude = [...sessionDismissedRecs.values(), ...stillShown]

  const req = buildChampionFitRequest(battleLog, history, limit, lcuTopMastery, { count: 1, extraExclude })
  if (!req) return { ok: false, error: 'too-few-games' }

  try {
    const raw = await callAI({
      systemText: req.systemText + getGameRulesText(),
      userText: req.userText,
      maxTokens: req.maxTokens,
    })
    const parsed = parseChampionFitReply(raw, buildValidChampCatalog(), req.meta.excludedChamps, 1)
    const replacement = parsed?.picks?.[0]
    if (!replacement) return { ok: false, error: 'parse-failed', skippedCount: sessionDismissedRecs.size }

    const nextPicks = [...curPicks]
    if (index >= 0 && index < nextPicks.length) nextPicks[index] = replacement
    else nextPicks.push(replacement)

    const updated = {
      ...(current || {}),
      picks: nextPicks,
    }
    sessionRecsByRange[rangeKey] = updated
    pushBattleLogData()
    const champIds = {}
    for (const p of nextPicks) { const id = lookupChampId(p.champion); if (id) champIds[p.champion] = id }
    return { ok: true, data: updated, champIds, skippedCount: sessionDismissedRecs.size }
  } catch (e) {
    console.error('AI trends swap error:', e.message)
    return { ok: false, error: e.message || 'request-failed', skippedCount: sessionDismissedRecs.size }
  }
})

ipcMain.handle('ai-trends-reset-skipped', () => {
  sessionDismissedRecs.clear()
  for (const k of Object.keys(sessionRecsByRange)) delete sessionRecsByRange[k]
  pushBattleLogData()
  return { ok: true }
})

ipcMain.handle('update-death-tags', (_, { matchId, deathLog }) => {
  if (!matchId || !Array.isArray(deathLog)) return false
  try {
    const bl = loadBattleLog()
    const idx = bl.findIndex(e => e.matchId === matchId)
    if (idx !== -1) {
      bl[idx].deathLog = deathLog
      fs.writeFileSync(battleLogPath, JSON.stringify(bl))
    }
  } catch {}
  try {
    const h = loadHistory()
    const idx = h.findIndex(e => e.matchId === matchId)
    if (idx !== -1) {
      h[idx].deathLog = deathLog
      fs.writeFileSync(sessionPath, JSON.stringify(h))
    }
  } catch {}
  pushBattleLogData()
  return true
})

ipcMain.handle('delete-log-entry', (_, date) => {
  if (!date) return
  // Remove from battle log by exact ISO date string
  try {
    const bl = loadBattleLog().filter(e => e.date !== date)
    fs.writeFileSync(battleLogPath, JSON.stringify(bl))
  } catch {}
  // Remove from session history
  try {
    const h = loadHistory().filter(e => e.date !== date)
    fs.writeFileSync(sessionPath, JSON.stringify(h))
  } catch {}
  pushBattleLogData()
})

ipcMain.handle('clear-all-logs', () => {
  try { fs.writeFileSync(battleLogPath, JSON.stringify([])) } catch {}
  try { fs.writeFileSync(sessionPath,   JSON.stringify([])) } catch {}
  try { saveChampRecs({ byRange: {} }) } catch {}
  pushBattleLogData()
})

ipcMain.on('show-center-notif', (event, data) => {
  if (notifWindow && !notifWindow.isDestroyed())
    notifWindow.webContents.send('notif', data)
})

ipcMain.on('dismiss-center-notif', () => {
  if (notifWindow && !notifWindow.isDestroyed())
    notifWindow.webContents.send('notif-dismiss')
})

ipcMain.on('show-post-game',   (_, data) => createPostGameWindow(data))
ipcMain.on('close-post-game',  () => { if (postGameWindow && !postGameWindow.isDestroyed()) postGameWindow.close() })
ipcMain.on('open-coffee',      () => shell.openExternal('https://buymeacoffee.com/bdannykimt'))
ipcMain.on('open-recent-games', () => createRecentGamesWindow())
ipcMain.on('open-url',          (_, rawUrl) => {
  if (typeof rawUrl !== 'string') return
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      shell.openExternal(rawUrl)
    }
  } catch {}
})

ipcMain.handle('scout-stats', async (_, { summonerName }) => {
  if (!lcuPort || !lcuPass || !summonerName) return null
  try {
    const encoded  = encodeURIComponent(summonerName)
    const result   = await fetchLCU(`/lol-summoner/v1/summoners?name=${encoded}`)
    // LCU may return array or single object
    const summoner = Array.isArray(result) ? result[0] : result
    if (!summoner?.puuid) return null

    let rankDisplay = 'Unranked'
    let tier = 'unranked'
    try {
      const ranked = await fetchLCU(`/lol-ranked/v1/ranked-stats/${summoner.puuid}`)
      const soloQ  = ranked?.queueMap?.RANKED_SOLO_5x5
      if (soloQ && soloQ.tier && soloQ.tier !== 'NONE' && soloQ.tier !== '') {
        const wins  = soloQ.wins ?? 0
        const total = wins + (soloQ.losses ?? 0)
        const wr    = total > 0 ? Math.round((wins / total) * 100) : 0
        const tName = soloQ.tier.charAt(0) + soloQ.tier.slice(1).toLowerCase()
        const div   = (soloQ.division && soloQ.division !== 'NA') ? ` ${soloQ.division}` : ''
        rankDisplay = `${tName}${div} · ${wr}% (${wins}W ${soloQ.losses ?? 0}L, ${total} games)`
        tier = soloQ.tier.toLowerCase()
      }
    } catch {}

    const champDisplayName = scoutPlayers.find(p => p.summonerName === summonerName)?.champion
    const champInternalName = champDisplayName ? nameToInternal[champDisplayName.toLowerCase()] : null
    const riotApiPuuid = await resolvePuuidForRiotAPI(summoner.gameName, summoner.tagLine)
    const history = await getMatchHistorySummary(riotApiPuuid, champInternalName)
    const stats = { display: rankDisplay, tier, history }
    scoutStats[summonerName] = stats   // cache for AI coaching
    return stats
  } catch (e) {
    console.log('scout-stats error:', e.message)
    return null
  }
})

ipcMain.handle('get-scout-context', () => buildScoutContext())
ipcMain.handle('get-champ-kit',    () => currentChampKit)

// Intel for the game in progress. waitMs: how long to wait for batches still being fetched (game-start plan).
ipcMain.handle('get-champ-intel', async (_, opts = {}) => {
  const waitMs = Math.min(Math.max(Number(opts?.waitMs) || 0, 0), 15000)
  if (waitMs && intelPending.length) {
    await Promise.race([Promise.allSettled(intelPending), new Promise(r => setTimeout(r, waitMs))])
  }
  if (!intelGame) return null
  const store = loadIntelStore()
  const { me, role, allies, enemies } = intelGame
  const playbook = Intel.getPlaybook(store, me, role)
  const cards = {}
  for (const n of [...allies, ...enemies]) { const c = Intel.getCard(store, n); if (c) cards[Intel.norm(n)] = c }
  const setting = learningModeSetting()
  const games = gamesOnChampion(me)
  const lastWithLesson = loadBattleLog().filter(g => Intel.norm(g.champion) === Intel.norm(me) && typeof g.analysis === 'string' && g.analysis.trim())
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))[0]
  return {
    me, role,
    // Just the parts this game needs, in store shape, so the bar can run ChampionIntel.detectMoments on it.
    store: { version: store.version, playbooks: playbook ? { [Intel.playbookKey(me, role)]: playbook } : {}, cards },
    promptFull:    Intel.formatForPrompt(store, { me, role, allies, enemies }, { full: true }),
    promptCompact: Intel.formatForPrompt(store, { me, role, allies, enemies }),
    complete: !!playbook && [...allies, ...enemies].every(n => cards[Intel.norm(n)]),
    learning: setting === 'on' || (setting === 'auto' && games < 3),
    learningSetting: setting,
    gamesOnChampion: games,
    lastLesson: lastWithLesson ? lastWithLesson.analysis.split(/(?<=[.!?])\s/).slice(0, 2).join(' ').slice(0, 300) : null,
    known: Intel.knownCount(store),
  }
})
ipcMain.handle('get-intel-stats', () => ({ known: Intel.knownCount(loadIntelStore()), learningMode: learningModeSetting() }))
ipcMain.handle('cycle-learning-mode', () => {
  const order = ['auto', 'on', 'off']
  const next = order[(order.indexOf(learningModeSetting()) + 1) % order.length]
  saveConfig({ learningMode: next })
  broadcastOverlayPrefs()
  return { known: Intel.knownCount(loadIntelStore()), learningMode: next }
})

ipcMain.handle('ai-postgame', async (event, prompt) => {
  const cfg = loadConfig()
  const provider = pickProvider(cfg)
  const hasKey = provider === 'gemini' ? !!cfg.geminiApiKey : !!cfg.apiKey
  if (!hasKey) return null

  const champMatch = typeof prompt === 'string' ? prompt.match(/My champion:\s*([^\(\n]+)/i) : null
  const champName  = champMatch ? champMatch[1].trim() : null
  const habitCtx   = buildPersonalHabitPrompt(loadBattleLog(), loadHistory(), champName)
  const fullPrompt = habitCtx ? `${prompt}\n${habitCtx}` : prompt

  try {
    return await callAI({
      systemText: 'You are a League of Legends post-game coach. Analyze why the player won or lost based on their stats, death breakdown, and key events. If a Player Habit Profile from recent games is provided, explicitly connect this game\'s numbers or deaths to their recurring multi-game pattern when relevant. Give 3-4 specific sentences. Identify the single most important factor and one concrete thing to improve next game. Reference their champion, role, and actual numbers. If a Champion playbook goal is given, say whether they reached it and connect it to the result in one of your sentences. No fluff. No markdown, no asterisks, no bold formatting — plain text only.' + getGameRulesText(),
      userText: fullPrompt, maxTokens: 220,
    })
  } catch (e) {
    console.error('AI post-game error:', e.message)
    throw e
  }
})

ipcMain.handle('get-version',  () => app.getVersion())
ipcMain.handle('has-api-key',  () => {
  const cfg = loadConfig()
  const provider = pickProvider(cfg)
  return provider === 'gemini' ? !!cfg.geminiApiKey : !!cfg.apiKey
})

ipcMain.handle('lcu-stats', async (_, { summonerId, championId }) => {
  if (!lcuPort || !lcuPass || !summonerId) return null
  try {
    // 1. Summoner → puuid
    const summoner = await fetchLCU(`/lol-summoner/v1/summoners/${summonerId}`)
    const puuid = summoner?.puuid
    if (!puuid) return null

    // 2. Ranked stats
    let rankDisplay = 'Unranked'
    let tier = 'unranked'
    try {
      const ranked = await fetchLCU(`/lol-ranked/v1/ranked-stats/${puuid}`)
      const soloQ  = ranked?.queueMap?.RANKED_SOLO_5x5
      if (soloQ && soloQ.tier && soloQ.tier !== 'NONE' && soloQ.tier !== '') {
        const wins  = soloQ.wins ?? 0
        const total = wins + (soloQ.losses ?? 0)
        const wr    = total > 0 ? Math.round((wins / total) * 100) : 0
        const tName = soloQ.tier.charAt(0) + soloQ.tier.slice(1).toLowerCase()
        const div   = (soloQ.division && soloQ.division !== 'NA') ? ` ${soloQ.division}` : ''
        rankDisplay = `${tName}${div} · ${wr}% (${wins}W ${soloQ.losses ?? 0}L, ${total} games)`
        tier = soloQ.tier.toLowerCase()
      }
    } catch {}

    // 3. Champion mastery
    let masteryStr = ''
    if (championId > 0) {
      try {
        const m = await fetchLCU(`/lol-champion-mastery/v1/champion-mastery/by-summoner/${summonerId}/by-champion/${championId}`)
        const lvl = m?.championLevel ?? 0
        if (lvl >= 5) masteryStr = ` · M${lvl}${lvl >= 7 ? '⭐' : ''}`
      } catch {}
    }

    // Riot match-v5 uses internal codenames (e.g. "MonkeyKing"), not display names —
    // resolve via the display-name map since we only have the numeric championId here.
    const displayName = championId > 0 ? champIdMap[championId] : null
    const internalName = displayName ? nameToInternal[displayName.toLowerCase()] : null

    const riotApiPuuid = await resolvePuuidForRiotAPI(summoner.gameName, summoner.tagLine)
    const history = await getMatchHistorySummary(riotApiPuuid, internalName)
    return { display: rankDisplay + masteryStr, tier, history }
  } catch (e) {
    console.log('lcu-stats error:', e.message)
    return null
  }
})

ipcMain.handle('save-api-key', (event, key) => {
  const trimmed = typeof key === 'string' ? key.trim() : ''
  saveConfig({ apiKey: trimmed, aiProvider: 'anthropic' })
  initAI(loadConfig())
  return true
})

function trimToSentence(text) {
  if (!text) return text
  const m = text.match(/^[\s\S]*[.!?]/)
  return m ? m[0].trim() : text
}

ipcMain.handle('ai-coaching', async (event, prompt) => {
  const hasKey = aiProvider === 'gemini' ? !!geminiApiKey : !!anthropicApiKey
  if (!hasKey) return null
  const now = Date.now()
  const isDeathTrigger = typeof prompt === 'string' && prompt.includes('TRIGGER: player just died')
  if (!isDeathTrigger && now - lastAICallTime < 5000) return null
  lastAICallTime = now
  try {
    const isARAM = prompt.includes('ARAM')
    const isLearning = prompt.includes('LEARNING MODE: on')
    const teach = ' LEARNING MODE: the player is still learning this champion. Use the MY CHAMPION PLAYBOOK when given: teach one idea at a time, and say WHY it works (the ability, timing or matchup behind it). Up to 2 sentences, max 65 words.'
    const systemText = (isARAM
      ? 'You are a League of Legends coach for an ARAM game on Howling Abyss. Give 1-2 sentences of situational analysis focused on 5v5 teamfighting, skill-shot positioning, target prioritization, and item counter-builds — describe what matters about the current situation and why, and let the player decide what to do with it, rather than issuing a direct command. DO NOT mention Void Grubs, Scuttle Crab, Dragon, Baron, junglers, or roaming. NEVER recommend buying or building an item that is already listed in the player\'s inventory (\'My items\'). Name champions. No fluff, no markdown. Max 50 words.'
      : 'You are a League of Legends in-game coach. Give 1-2 sentences of situational analysis tailored to the player\'s champion, role, and current state — describe what matters about the current situation and why (macro play, win conditions, positioning, build adjustments, objective control) and let the player decide what to do with it, rather than issuing a direct command. Analyze the enemy team composition/items to suggest counter items (e.g. Magic Resist, Anti-heal, Pen) when appropriate. NEVER recommend buying or building an item that is already listed in the player\'s inventory (\'My items\'). Be aware of game momentum (recent events). On death, analyze the killer\'s details to explain the risk for next time. Never suggest objectives or events that have already passed. Use the MY CHAMPION PLAYBOOK, ENEMY SCOUTING and ALLY NOTES when given: name the specific ability or power spike that matters right now. Name champions. No fluff, no markdown. Max 50 words.' + getGameRulesText())
      + (isLearning ? teach : '')

    return trimToSentence(await callAI({
      systemText,
      userText: prompt, maxTokens: isLearning ? 170 : 120,
    }))
  } catch (e) { console.error('AI coaching error:', e.message); return null }
})

ipcMain.handle('ai-game-start', async (event, prompt) => {
  const cfg = loadConfig()
  const provider = pickProvider(cfg)
  const hasKey = provider === 'gemini' ? !!cfg.geminiApiKey : !!cfg.apiKey
  if (!hasKey) return null

  try {
    const isARAM = prompt.includes('ARAM')
    const champMatch = typeof prompt === 'string' ? prompt.match(/My champion:\s*([^\(\n]+)/i) : null
    const champName  = champMatch ? champMatch[1].trim() : null
    const habitCtx   = !isARAM ? buildPersonalHabitPrompt(loadBattleLog(), loadHistory(), champName) : ''
    const fullPrompt = habitCtx ? `${prompt}\n${habitCtx}` : prompt

    const baseSystem = isARAM
      ? 'You are a League of Legends coach giving an ARAM game plan on Howling Abyss at match start. Analyze the 5v5 teamfight matchup and return a JSON object with exactly two keys:\n1. "advice": A string of exactly 2 sentences: one teamfight & positioning strategy based on the champion\'s playstyle, one 5v5 win condition. DO NOT mention junglers, Scuttle Crab, Void Grubs, Dragon, Baron, or roaming under any circumstances.\n2. "targetCS": Return 0.0 for ARAM.\nReturn ONLY the JSON object. Do not include markdown formatting or wrapper text.'
      : 'You are a League of Legends in-game coach giving a game plan at match start. Analyze the matchup and return a JSON object with exactly two keys:\n1. "advice": A string of exactly 2 sentences: one laning strategy based on the champion\'s playstyle and specific lane opponent (use natural ability keys like Q, W shield, or E root when helpful — never parrot awkward tooltip flavor words like "refraction nova" or "refund mechanics", and only mention projectile-blocking mechanics if the lane opponent actually uses projectiles), plus one macro win condition. If a Player Habit Profile from recent games is included, weave a brief personalized reminder of their top recurring leak into the plan when relevant. If player intel with ranks is included, call out high-elo threats by name.\n2. "targetCS": A number representing the recommended target CS per minute for this matchup (e.g., between 5.0 and 9.5). Default to 7.0 if unsure.\nReturn ONLY the JSON object. Do not include markdown formatting or wrapper text.' + getGameRulesText()

    const responseText = await callAI({
      systemText: baseSystem,
      userText: fullPrompt, maxTokens: 210,
    })
    if (!responseText) return null
    const cleaned = responseText.replace(/```json|```/g, '').trim()
    try {
      const parsed = JSON.parse(cleaned)
      return {
        advice: trimToSentence(parsed.advice),
        targetCS: typeof parsed.targetCS === 'number' ? parsed.targetCS : 7.0
      }
    } catch (parseErr) {
      console.error('JSON parse failed for game-start, falling back:', parseErr.message)
      let targetCS = 7.0
      const csMatch = cleaned.match(/"targetCS"\s*:\s*([0-9.]+)/)
      if (csMatch && csMatch[1]) {
        const val = parseFloat(csMatch[1])
        if (!isNaN(val)) targetCS = val
      }
      return {
        advice: trimToSentence(cleaned),
        targetCS
      }
    }
  } catch (e) {
    console.error('AI game-start error:', e.message)
    throw e
  }
})

// One-time, web-search-grounded matchup + itemization brief fired at game
// start (has slack time unlike the fast in-game coaching calls). Cached by
// the renderer and appended as context to every ai-coaching call afterward.
ipcMain.handle('ai-matchup-brief', async (event, prompt) => {
  const cfg = loadConfig()
  const provider = pickProvider(cfg)
  const hasKey = provider === 'gemini' ? !!cfg.geminiApiKey : !!cfg.apiKey
  if (!hasKey) return null

  const systemText = 'You are a League of Legends coach with live web search access. Research the specific champion matchup and role given, using current patch information. Give a concise answer in under 120 words covering: (1) how to play the matchup — key things to do and avoid, (2) the win condition, (3) recommended item build for this specific matchup. No markdown, no asterisks, plain text only.' + getGameRulesText()

  try {
    return provider === 'gemini'
      ? await callGeminiWithSearch({ systemText, userText: prompt, maxTokens: 300 })
      : await callAnthropicWithSearch({ systemText, userText: prompt, maxTokens: 300 })
  } catch (e) {
    console.error('AI matchup brief error:', e.message)
    return null
  }
})

ipcMain.handle('ai-champ-select', async (event, prompt) => {
  const cfg = loadConfig()
  const provider = pickProvider(cfg)
  const hasKey = provider === 'gemini' ? !!cfg.geminiApiKey : !!cfg.apiKey
  if (!hasKey) return null

  try {
    return await callAI({
      systemText: 'You are a League of Legends champion select coach. Recommend the number of champions the user asks for (3 if unspecified) for the given role. Format your response as exactly that many lines: "1. ChampName — reason" where reason is under 10 words. Consider enemy comp and ally synergy. Never recommend a champion that is banned, already picked by either team, or listed under "Do not recommend". Be specific.' + getGameRulesText(),
      userText: prompt, maxTokens: 160,
    })
  } catch (e) {
    console.error('AI champ-select error:', e.message)
    throw e
  }
})

// ── Session history ───────────────────────────────────────────────────────────
const sessionPath = path.join(app.getPath('userData'), 'session-history.json')
function loadHistory() {
  try { return JSON.parse(fs.readFileSync(sessionPath, 'utf8')) } catch { return [] }
}
ipcMain.handle('save-game-result', (_, result) => {
  const h = loadHistory()
  h.unshift({ ...result, date: result.date || new Date().toISOString() })
  if (h.length > 40) h.length = 40
  try { fs.writeFileSync(sessionPath, JSON.stringify(h)) } catch {}
  pushBattleLogData()
  return computeSessionGuard(h, Date.now(), loadBattleLog())
})
ipcMain.handle('load-session-history', () => loadHistory().slice(0, 5))
ipcMain.handle('get-session-guard', () => computeSessionGuard(loadHistory(), Date.now(), loadBattleLog()))

ipcMain.handle('get-champ-pool', () => {
  const cfg = loadConfig()
  const bl  = loadBattleLog()
  const h   = loadHistory()
  const trends = computeHabitTrends(bl, h, 20)
  const excludedPools = cfg.excludedAutoPools ?? {}
  const autoPools = computeAutoChampPools(bl, h, lcuTopMastery, excludedPools)
  const personalBans = computePersonalBans(bl, h, 30)
  const allChampions = Object.values(champIdMap).sort((a, b) => a.localeCompare(b))
  return {
    autoPools,
    pools: cfg.champPools ?? {},
    excludedPools,
    prioritizePool: cfg.prioritizePool !== false,
    champStats: trends.champStats,
    personalBans,
    allChampions,
  }
})

ipcMain.handle('save-champ-pool', (_, { pools, excludedPools, prioritizePool }) => {
  saveConfig({
    champPools: pools && typeof pools === 'object' ? pools : {},
    excludedAutoPools: excludedPools && typeof excludedPools === 'object' ? excludedPools : {},
    prioritizePool: prioritizePool !== false,
  })
  return true
})

// ── Alert settings ────────────────────────────────────────────────────────────
ipcMain.handle('load-alert-settings', () => {
  return loadConfig().alertMutes ?? { jg: false, objectives: false, missing: false, push: false, power: false }
})
ipcMain.handle('save-alert-settings', (_, mutes) => saveConfig({ alertMutes: mutes }))

// ── App lifecycle ─────────────────────────────────────────────────────────────
app.whenReady().then(() => {
  createWindow()
  createTray()
  loadChampionMap().then(loadItemRecipes)   // item recipes reuse ddVersion set by the champ map load
  startLCUPolling()
  checkForUpdate()

  // globalShortcut uses RegisterHotKey which LoL's DirectInput bypasses.
  // uiohook-napi uses a low-level OS hook (WH_KEYBOARD_LL) that fires first.
  // setImmediate ensures the callback runs on the Node.js event loop thread.
  uIOhook.on('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && e.keycode === UiohookKey.C) {
      setImmediate(() => toggleControlPanel())
    }
    if (e.keycode === UiohookKey.F10) {
      console.log('F10 pressed (uiohook) — toggling scout window')
      setImmediate(() => toggleGameScoutWindow())
    }
  })
  uIOhook.start()
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  uIOhook.stop()
  if (tray) { tray.destroy(); tray = null }
})

app.on('window-all-closed', () => {
  clearTimeout(pollInterval)
  clearInterval(lcuPollInterval)
  // Don't quit here — the "Quit" tray menu item calls app.quit() explicitly.
  // This lets the tray keep the app alive even if all windows are closed.
})
