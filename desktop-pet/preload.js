const { contextBridge, ipcRenderer } = require('electron')

// 화면 쪽(renderer)에 열어 주는 기능은 여기 적힌 것만. 채널 이름도 고정.
const on = channel => fn => ipcRenderer.on(channel, (_e, data) => fn(data))

contextBridge.exposeInMainWorld('nyang', {
  // 고양이 창
  setIgnore: ignore => ipcRenderer.send('set-ignore', !!ignore),
  moveBy: (dx, dy) => ipcRenderer.send('move-by', dx, dy),
  drag: isOn => ipcRenderer.send('drag', !!isOn),
  savePos: () => ipcRenderer.send('save-pos'),
  menu: () => ipcRenderer.send('menu'),
  openDashboard: () => ipcRenderer.send('open-dashboard'),
  scaleBy: d => ipcRenderer.send('scale-by', d),
  interact: action => ipcRenderer.send('interact', action),
  onState: on('pet-state'),
  onSpeak: on('speak'),
  onAffection: on('affection'),
  onWalk: on('walk'),
  // 대시보드 창
  dashData: () => ipcRenderer.invoke('dash-data'),
  onDash: on('dash-update'),
  setSettings: patch => ipcRenderer.send('set-settings', patch),
  dashAction: action => ipcRenderer.send('dash-action', action),
  dashPin: pin => ipcRenderer.send('dash-pin', !!pin),
  dashClose: () => ipcRenderer.send('dash-close'),
  dismissSession: id => ipcRenderer.send('dismiss-session', String(id)),
})
