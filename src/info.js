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

// Load version
window.infoWindow.getVersion().then((v) => {
  $('version-text').textContent = `v${v}`
}).catch(() => {
  $('version-text').textContent = 'v3.1.5'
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
