const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('infoWindow', {
  openUrl:            (url) => ipcRenderer.send('open-url', url),
  close:              () => ipcRenderer.send('close-info-window'),
  getVersion:         () => ipcRenderer.invoke('get-version'),
  getOverlayState:    () => ipcRenderer.invoke('get-overlay-state'),
  toggleMinimapChime: () => ipcRenderer.invoke('toggle-minimap-chime'),
  testMinimapChime:   () => ipcRenderer.send('test-minimap-chime'),
  toggleQuietClimb:   () => ipcRenderer.invoke('toggle-quiet-climb'),
  setBarPreset:       (n) => ipcRenderer.invoke('set-bar-preset', n),
  setVoicePrefs:      (v) => ipcRenderer.invoke('set-voice-prefs', v),
  toggleBarVisible:   () => ipcRenderer.invoke('toggle-bar-visible'),
  toggleClickThrough: () => ipcRenderer.invoke('toggle-click-through'),
  toggleBarPart:      (part) => ipcRenderer.invoke('toggle-bar-part', part),
  onOverlayPrefs:     (cb) => ipcRenderer.on('overlay-prefs', (_, p) => cb(p)),
})
