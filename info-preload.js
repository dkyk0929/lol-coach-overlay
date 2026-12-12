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
  setBarOpacity:      (v) => ipcRenderer.invoke('set-bar-opacity', v),
  previewBarOpacity:  (v) => ipcRenderer.send('preview-bar-opacity', v),
  fitHeight:          (h) => ipcRenderer.send('info-fit-height', h),
  toggleClickThrough: () => ipcRenderer.invoke('toggle-click-through'),
  toggleAutoHideMenu: () => ipcRenderer.invoke('toggle-auto-hide-menu'),
  toggleBarPart:      (part) => ipcRenderer.invoke('toggle-bar-part', part),
  onOverlayPrefs:     (cb) => ipcRenderer.on('overlay-prefs', (_, p) => cb(p)),
  getIntelStats:      () => ipcRenderer.invoke('get-intel-stats'),
  cycleLearningMode:  () => ipcRenderer.invoke('cycle-learning-mode'),
})
