const $ = (id) => document.getElementById(id)

// Close window
$('close-btn').addEventListener('click', () => {
  window.infoWindow.close()
})

// Links
$('btn-yt').addEventListener('click', () => {
  window.infoWindow.openUrl('https://www.youtube.com/@DK_hobby')
})

$('btn-gh').addEventListener('click', () => {
  window.infoWindow.openUrl('https://github.com/dkyk0929/lol-coach-overlay')
})

$('btn-fym').addEventListener('click', () => {
  window.infoWindow.openUrl('https://dkhobby.com/games/lol-champion-selector/')
})

// Load version
window.infoWindow.getVersion().then((v) => {
  $('version-text').textContent = `v${v}`
}).catch(() => {
  $('version-text').textContent = 'v3.5'
})

// Climb mode toggles
function applyPrefs(prefs) {
  if (!prefs) return
  const chimeBtn = $('toggle-chime')
  const quietBtn = $('toggle-quiet')
  if (chimeBtn) {
    chimeBtn.textContent = prefs.minimapChime ? 'ON' : 'OFF'
    chimeBtn.classList.toggle('active', !!prefs.minimapChime)
  }
  if (quietBtn) {
    quietBtn.textContent = prefs.quietClimbMode ? 'ON' : 'OFF'
    quietBtn.classList.toggle('active', !!prefs.quietClimbMode)
  }
}

const setToggle = (id, on) => {
  const el = $(id); if (!el) return
  el.textContent = on ? 'ON' : 'OFF'
  el.classList.toggle('active', !!on)
}
const applyPrefsBase = applyPrefs
applyPrefs = function (prefs) {
  applyPrefsBase(prefs)
  if (!prefs) return
  setToggle('toggle-clickthrough', prefs.clickThrough !== false)
  setToggle('toggle-autohide', prefs.autoHideMenu !== false)
  for (const n of ['full', 'minimal', 'voice']) $('preset-' + n)?.classList.toggle('active', prefs.barPreset === n)
  if (prefs.voice) syncVoiceUI(prefs.voice)
  if (Number.isFinite(prefs.barOpacity) && !opacityDragging) syncOpacityUI(prefs.barOpacity)
  for (const k of ['jg', 'cs', 'drake', 'coach']) setToggle('part-' + k, prefs.barParts?.[k] !== false)
}
// ── Presets + voice ──
for (const n of ['full', 'minimal', 'voice']) {
  $('preset-' + n)?.addEventListener('click', async () => applyPrefs(await window.infoWindow.setBarPreset(n)))
}
let curVoice = { name: '', rate: 1.06, volume: 0.95 }
function fillVoices() {
  const sel = $('voice-select'); if (!sel) return
  const voices = speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('en'))
  sel.innerHTML = '<option value="">Auto (default English)</option>' +
    voices.map(v => `<option value="${v.name.replace(/"/g, '&quot;')}">${v.name}</option>`).join('')
  sel.value = curVoice.name
}
function syncVoiceUI(v) {
  curVoice = { ...curVoice, ...v }
  if ($('voice-select')) $('voice-select').value = curVoice.name
  if ($('voice-rate')) $('voice-rate').value = curVoice.rate
  if ($('voice-vol')) $('voice-vol').value = curVoice.volume
  if ($('voice-rate-v')) $('voice-rate-v').textContent = curVoice.rate.toFixed(2) + 'x'
  if ($('voice-vol-v')) $('voice-vol-v').textContent = Math.round(curVoice.volume * 100) + '%'
}
speechSynthesis.onvoiceschanged = fillVoices
fillVoices()
const saveVoice = () => window.infoWindow.setVoicePrefs(curVoice)
$('voice-select')?.addEventListener('change', (e) => { curVoice.name = e.target.value; saveVoice() })
$('voice-rate')?.addEventListener('input', (e) => { syncVoiceUI({ rate: parseFloat(e.target.value) }) })
$('voice-rate')?.addEventListener('change', saveVoice)
$('voice-vol')?.addEventListener('input', (e) => { syncVoiceUI({ volume: parseFloat(e.target.value) }) })
$('voice-vol')?.addEventListener('change', saveVoice)
$('voice-test')?.addEventListener('click', () => {
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance('Enemy jungler last seen top side. Dragon spawns in 30 seconds.')
  const v = speechSynthesis.getVoices().find(x => x.name === curVoice.name)
  if (v) u.voice = v
  u.rate = curVoice.rate; u.volume = curVoice.volume
  speechSynthesis.speak(u)
})

// ── Bar opacity (live preview while dragging, saved on release) ──
let opacityDragging = false
function syncOpacityUI(v) {
  if ($('bar-opacity')) $('bar-opacity').value = v
  if ($('bar-opacity-v')) $('bar-opacity-v').textContent = v + '%'
}
$('bar-opacity')?.addEventListener('input', (e) => {
  opacityDragging = true
  const v = parseInt(e.target.value)
  syncOpacityUI(v)
  window.infoWindow.previewBarOpacity?.(v)
})
$('bar-opacity')?.addEventListener('change', async (e) => {
  opacityDragging = false
  applyPrefs(await window.infoWindow.setBarOpacity(parseInt(e.target.value)))
})

$('toggle-autohide')?.addEventListener('click', async () => applyPrefs(await window.infoWindow.toggleAutoHideMenu()))

// Learning mode (Auto / On / Off) and how many champions the coach has learned so far
function applyIntelStats(st) {
  if (!st) return
  const btn = $('toggle-learning')
  if (btn) {
    btn.textContent = String(st.learningMode || 'auto').toUpperCase()
    btn.classList.toggle('active', st.learningMode !== 'off')
  }
  const desc = $('learning-desc')
  if (desc && Number.isFinite(st.known)) {
    desc.textContent = `Tips that explain why, plus a goal per game. Auto = champions you've played under 3 times · knows ${st.known} champion${st.known === 1 ? '' : 's'} so far`
  }
}
$('toggle-learning')?.addEventListener('click', async () => applyIntelStats(await window.infoWindow.cycleLearningMode()))
window.infoWindow.getIntelStats?.().then(applyIntelStats).catch(() => {})
$('toggle-clickthrough')?.addEventListener('click', async () => applyPrefs(await window.infoWindow.toggleClickThrough()))
for (const k of ['jg', 'cs', 'drake', 'coach']) {
  $('part-' + k)?.addEventListener('click', async () => applyPrefs(await window.infoWindow.toggleBarPart(k)))
}

window.infoWindow.getOverlayState?.().then(applyPrefs).catch(() => {})
window.infoWindow.onOverlayPrefs?.(applyPrefs)

$('test-chime')?.addEventListener('click', () => {
  window.infoWindow.testMinimapChime?.()
})

$('toggle-chime')?.addEventListener('click', async () => {
  const prefs = await window.infoWindow.toggleMinimapChime()
  applyPrefs(prefs)
})

$('toggle-quiet')?.addEventListener('click', async () => {
  const prefs = await window.infoWindow.toggleQuietClimb()
  applyPrefs(prefs)
})

// Fit the window to its content so Settings is a single page without a scrollbar
function fitToContent() {
  const header = document.getElementById('header')
  const content = document.getElementById('content')
  if (!header || !content) return
  const h = header.offsetHeight + content.scrollHeight + 6   // + top/bottom borders
  window.infoWindow?.fitHeight?.(h)
}
window.addEventListener('load', () => { fitToContent(); setTimeout(fitToContent, 300) })
document.fonts?.ready?.then(fitToContent)
