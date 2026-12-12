const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('battleLog', {
  onData:      (cb)   => ipcRenderer.on('log-data', (_, data) => cb(data)),
  onTab:       (cb)   => ipcRenderer.on('log-tab', (_, tab) => cb(tab)),
  close:       ()     => ipcRenderer.send('close-battle-log'),
  deleteEntry: (date) => ipcRenderer.invoke('delete-log-entry', date),
  clearAll:    ()     => ipcRenderer.invoke('clear-all-logs'),
  setRange:    (r)    => ipcRenderer.invoke('set-trends-range', r),
})
