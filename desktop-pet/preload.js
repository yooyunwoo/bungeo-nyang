const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('nyang', {
  setIgnore: ignore => ipcRenderer.send('set-ignore', ignore),
  moveBy: (dx, dy) => ipcRenderer.send('move-by', dx, dy),
  savePos: () => ipcRenderer.send('save-pos'),
  menu: () => ipcRenderer.send('menu'),
  onEvent: fn => ipcRenderer.on('claude-event', (_e, ev) => fn(ev)),
})
