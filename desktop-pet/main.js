const { app, BrowserWindow, Tray, Menu, screen, ipcMain, nativeImage, dialog } = require('electron')
const fs = require('fs')
const http = require('http')
const os = require('os')
const path = require('path')

// Claude Code 훅이 소식을 보내는 주소 (내 컴퓨터 안에서만 받음)
const PORT = 41595
const HOOK_URL = `http://127.0.0.1:${PORT}/hook`
// curl.exe 는 Windows 10 이상에 기본으로 있음. "@-" 는 PowerShell 에서도 깨지지 않게 따옴표로.
const HOOK_COMMAND = `curl.exe -s -m 2 --data-binary "@-" ${HOOK_URL}`
const HOOK_EVENTS = ['UserPromptSubmit', 'PreToolUse', 'Notification', 'Stop']

const W = 340
const H = 400

let win = null
let tray = null
const statePath = () => path.join(app.getPath('userData'), 'state.json')
const settingsPath = () => path.join(os.homedir(), '.claude', 'settings.json')

function loadState() {
  try { return JSON.parse(fs.readFileSync(statePath(), 'utf8')) } catch { return {} }
}
function saveState(patch) {
  const next = { ...loadState(), ...patch }
  fs.mkdirSync(path.dirname(statePath()), { recursive: true })
  fs.writeFileSync(statePath(), JSON.stringify(next))
}

function createWindow() {
  const { workArea } = screen.getPrimaryDisplay()
  const saved = loadState().pos
  const onScreen = saved && screen.getAllDisplays().some(d =>
    saved.x > d.workArea.x - W / 2 && saved.x < d.workArea.x + d.workArea.width - W / 2 &&
    saved.y > d.workArea.y - H / 2 && saved.y < d.workArea.y + d.workArea.height - H / 2)
  const pos = onScreen ? saved : { x: workArea.x + workArea.width - W - 24, y: workArea.y + workArea.height - H - 8 }

  win = new BrowserWindow({
    ...pos, width: W, height: H,
    transparent: true, frame: false, resizable: false, hasShadow: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: true, show: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setIgnoreMouseEvents(true, { forward: true })
  win.loadFile('index.html')
  win.once('ready-to-show', () => { if (!loadState().hidden) win.showInactive() })
}

ipcMain.on('set-ignore', (_e, ignore) => win?.setIgnoreMouseEvents(ignore, { forward: true }))
ipcMain.on('move-by', (_e, dx, dy) => {
  if (!win) return
  const [x, y] = win.getPosition()
  win.setPosition(Math.round(x + dx), Math.round(y + dy))
})
ipcMain.on('save-pos', () => {
  if (!win) return
  const [x, y] = win.getPosition()
  saveState({ pos: { x, y } })
})
ipcMain.on('menu', () => buildMenu().popup({ window: win }))

// ---- Claude Code 훅에서 오는 소식 받기 ----
function toEvent(hook) {
  switch (hook.hook_event_name) {
    case 'UserPromptSubmit': return { type: 'prompt', text: hook.prompt || '' }
    case 'PreToolUse': return { type: 'tool', tool: hook.tool_name || '' }
    case 'Notification': return { type: 'wait' }
    case 'Stop': return { type: 'done' }
    default: return null
  }
}

function startServer() {
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/hook') { res.writeHead(404).end(); return }
    let body = ''
    req.on('data', c => { if (body.length < 1_000_000) body += c })
    req.on('end', () => {
      // 응답은 비워 둔다: UserPromptSubmit 훅의 출력은 Claude 에게 전달되므로
      res.writeHead(204).end()
      try {
        const ev = toEvent(JSON.parse(body))
        if (ev && win) win.webContents.send('claude-event', ev)
      } catch {}
    })
  })
  server.on('error', err => console.error('hook server:', err.message))
  server.listen(PORT, '127.0.0.1')
}

// ---- Claude Code 설정에 훅 넣기/빼기 (트레이 메뉴에서 직접 누를 때만) ----
function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) } catch (err) {
    if (err.code === 'ENOENT') return {}
    throw new Error('settings.json 을 읽을 수 없습니다: ' + err.message)
  }
}
const isOurs = group => (group.hooks || []).some(h => String(h.command || '').includes(HOOK_URL))
function isConnected() {
  try { return HOOK_EVENTS.every(ev => (readSettings().hooks?.[ev] || []).some(isOurs)) } catch { return false }
}

function writeSettings(settings) {
  const file = settingsPath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bungeo-backup')
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n')
}

async function connect() {
  const { response } = await dialog.showMessageBox({
    type: 'question', buttons: ['연결하기', '취소'], defaultId: 0, cancelId: 1,
    title: '붕어빵냥', message: 'Claude Code 와 연결할까요?',
    detail: `${settingsPath()} 에 훅 ${HOOK_EVENTS.length}개를 추가합니다.\n` +
      '(질문 보낼 때, 도구 쓸 때, 허락을 기다릴 때, 답이 끝날 때 고양이에게 알려 줍니다.)\n' +
      '원래 파일은 settings.json.bungeo-backup 으로 남겨 둡니다.\n\n' +
      '연결 후 새로 시작한 Claude Code 세션부터 적용됩니다.',
  })
  if (response !== 0) return
  try {
    const s = readSettings()
    s.hooks = s.hooks || {}
    for (const ev of HOOK_EVENTS) {
      const groups = (s.hooks[ev] || []).filter(g => !isOurs(g))
      const hook = { type: 'command', command: HOOK_COMMAND, timeout: 5 }
      groups.push(ev === 'PreToolUse' ? { matcher: '*', hooks: [hook] } : { hooks: [hook] })
      s.hooks[ev] = groups
    }
    writeSettings(s)
    win?.webContents.send('claude-event', { type: 'done' })
    dialog.showMessageBox({ title: '붕어빵냥', message: '연결했습니다냥. 딱히 기쁜 건 아닙니다냥.' })
  } catch (err) {
    dialog.showErrorBox('붕어빵냥', String(err.message || err))
  }
  tray?.setContextMenu(buildMenu())
}

function disconnect() {
  try {
    const s = readSettings()
    for (const ev of HOOK_EVENTS) {
      if (!s.hooks?.[ev]) continue
      s.hooks[ev] = s.hooks[ev].filter(g => !isOurs(g))
      if (s.hooks[ev].length === 0) delete s.hooks[ev]
    }
    if (s.hooks && Object.keys(s.hooks).length === 0) delete s.hooks
    writeSettings(s)
    dialog.showMessageBox({ title: '붕어빵냥', message: '연결을 끊었습니다냥… 흥.' })
  } catch (err) {
    dialog.showErrorBox('붕어빵냥', String(err.message || err))
  }
  tray?.setContextMenu(buildMenu())
}

// ---- 트레이 / 메뉴 ----
function toggle() {
  if (!win) return
  const hide = win.isVisible()
  if (hide) win.hide(); else win.showInactive()
  saveState({ hidden: hide })
  tray?.setContextMenu(buildMenu())
}

function buildMenu() {
  const connected = isConnected()
  return Menu.buildFromTemplate([
    { label: win?.isVisible() ? '숨기기' : '보이기', click: toggle },
    { label: '오른쪽 아래로 돌려놓기', click: () => {
      const { workArea } = screen.getPrimaryDisplay()
      win?.setPosition(workArea.x + workArea.width - W - 24, workArea.y + workArea.height - H - 8)
      saveState({ pos: undefined })
    } },
    { type: 'separator' },
    connected
      ? { label: 'Claude Code 연결 끊기', click: disconnect }
      : { label: 'Claude Code 와 연결하기…', click: connect },
    { label: '윈도우 시작할 때 같이 켜기', type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: item => app.setLoginItemSettings({ openAtLogin: item.checked }) },
    { type: 'separator' },
    { label: '종료', click: () => app.quit() },
  ])
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => { if (win && !win.isVisible()) toggle() })
  app.whenReady().then(() => {
    createWindow()
    startServer()
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')))
    tray.setToolTip('붕어빵냥')
    tray.setContextMenu(buildMenu())
    tray.on('click', toggle)
  })
  app.on('window-all-closed', e => e.preventDefault())
}
