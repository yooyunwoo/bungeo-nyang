const { app, BrowserWindow, Tray, Menu, screen, ipcMain, nativeImage, dialog, Notification, shell } = require('electron')
const fs = require('fs')
const os = require('os')
const path = require('path')

const hooksConfig = require('./lib/hooks-config')
const { normalize } = require('./lib/events')
const { SessionTracker } = require('./lib/sessions')
const statsLib = require('./lib/stats')
const affection = require('./lib/affection')
const { JsonStore, deepMerge, readJson, writeAtomic } = require('./lib/store')
const { readUsage, prettyModel, contextWindow } = require('./lib/transcript')
const { createHookServer } = require('./lib/server')
const { createFullscreenWatcher } = require('./lib/fullscreen')

// 기본 창 크기 (크기 조절은 이 크기에 배율을 곱한다)
const W = 340
const H = 420
const SLEEP_AFTER_MS = 10 * 60_000

const DEFAULT_SETTINGS = {
  scale: 1,
  wander: false, // 한가할 때 화면 아래를 어슬렁어슬렁
  hideOnFullscreen: true,
  showHud: true, // 모델/컨텍스트 표시
  lowPower: false, // 가만히 있을 때 움직임 끄기 + GPU 끄기(다시 켤 때 적용)
  hookMode: 'http', // http | command(호환 모드: async curl)
  autoRepair: true, // 연결(훅)이 사라지면 다시 넣기
  contextWindow: 0, // 0 = 자동
  main: {
    bubbles: true, talk: 1, anim: true,
    notify: { permission: true, apiError: true, toolError: false, done: true, sound: true },
    customLines: { __open: true },
  },
  kitten: {
    show: true, bubbles: true, anim: true,
    notify: { subagentDone: false },
    customLines: { __open: true },
  },
}

// ---- 저장소 (모두 %APPDATA%\BungeoNyang 아래 로컬 파일) ----
const dataDir = () => app.getPath('userData')
let settingsStore, petStore, statsStore, stateStore
function initStores() {
  settingsStore = new JsonStore(path.join(dataDir(), 'settings.json'), { normalize: v => deepMerge(DEFAULT_SETTINGS, v), delayMs: 500 })
  petStore = new JsonStore(path.join(dataDir(), 'pet.json'), { normalize: v => affection.normalizePet(v) })
  statsStore = new JsonStore(path.join(dataDir(), 'stats.json'), { normalize: v => statsLib.prune(statsLib.normalizeStats(v)), delayMs: 5000 })
  stateStore = new JsonStore(path.join(dataDir(), 'state.json'), { normalize: v => (v && typeof v === 'object' ? v : {}), delayMs: 300 })
}
const settings = () => settingsStore.get()
const state = () => stateStore.get()
const saveState = patch => stateStore.update(s => ({ ...s, ...patch }))
function flushAll() { for (const s of [settingsStore, petStore, statsStore, stateStore]) s?.flush() }

// GPU 끄기는 앱이 준비되기 전에만 가능 → 저장된 설정을 미리 살짝 읽는다
try {
  const early = readJson(path.join(app.getPath('userData'), 'settings.json'), {})
  if (early && early.lowPower === true) app.disableHardwareAcceleration()
} catch {}

let win = null
let dash = null
let tray = null
let hookServer = null
let fsWatcher = null
let hiddenByFullscreen = false
let dragging = false
let lastActivityAt = Date.now()
const tracker = new SessionTracker()
const usageCache = new Map() // sessionId → { model, contextTokens, at, pending }
const ctxWarned = new Set()

// ---------------------------------------------------------------- 창
function scaled(s = settings().scale) { return { w: Math.round(W * s), h: Math.round(H * s) } }
function defaultPos() {
  const { workArea } = screen.getPrimaryDisplay()
  const { w, h } = scaled()
  return { x: workArea.x + workArea.width - w - 24, y: workArea.y + workArea.height - h - 8 }
}
function isOnScreen(p, w, h) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.y) && screen.getAllDisplays().some(d =>
    p.x > d.workArea.x - w / 2 && p.x < d.workArea.x + d.workArea.width - w / 2 &&
    p.y > d.workArea.y - h / 2 && p.y < d.workArea.y + d.workArea.height - h / 2)
}

function createWindow() {
  const { w, h } = scaled()
  const saved = state().pos
  const pos = isOnScreen(saved, w, h) ? saved : defaultPos()
  win = new BrowserWindow({
    ...pos, width: w, height: h,
    transparent: true, frame: false, resizable: false, hasShadow: false, maximizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: true, show: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false },
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setIgnoreMouseEvents(true, { forward: true })
  win.loadFile('index.html')
  win.webContents.on('did-finish-load', () => {
    win.webContents.setZoomFactor(settings().scale)
    pushPet(true)
  })
  win.once('ready-to-show', () => { if (!state().hidden) win.showInactive() })
  win.on('closed', () => { win = null })
}

function setScale(next) {
  const s = Math.round(Math.min(2, Math.max(0.5, Number(next) || 1)) * 20) / 20
  settingsStore.update(v => ({ ...v, scale: s }))
  if (!win) return
  const b = win.getBounds()
  const { w, h } = scaled(s)
  const cx = b.x + b.width / 2, bottom = b.y + b.height
  win.setResizable(true)
  win.setBounds({ x: Math.round(cx - w / 2), y: Math.round(bottom - h), width: w, height: h })
  win.setResizable(false)
  win.webContents.setZoomFactor(s)
  saveState({ pos: { x: Math.round(cx - w / 2), y: Math.round(bottom - h) } })
  tray?.setContextMenu(buildMenu())
}

function showPet(show) {
  if (!win) return
  if (show) { if (!win.isVisible()) win.showInactive() } else if (win.isVisible()) win.hide()
}

function toggle() {
  if (!win) return
  const hide = win.isVisible() || hiddenByFullscreen
  hiddenByFullscreen = false
  showPet(!hide)
  saveState({ hidden: hide })
  tray?.setContextMenu(buildMenu())
}

// ---------------------------------------------------------------- 대시보드 (더블클릭)
function openDashboard() {
  if (dash) { dash.show(); dash.focus(); return }
  const DW = 380, DH = 560
  const b = win ? win.getBounds() : { x: 100, y: 100, width: 0, height: 0 }
  const disp = screen.getDisplayMatching(b).workArea
  let x = b.x + b.width / 2 - DW / 2
  let y = b.y + b.height - DH - 30
  x = Math.round(Math.min(Math.max(disp.x + 8, x), disp.x + disp.width - DW - 8))
  y = Math.round(Math.min(Math.max(disp.y + 8, y), disp.y + disp.height - DH - 8))
  dash = new BrowserWindow({
    x, y, width: DW, height: DH, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#00000000', hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false },
  })
  dash.setAlwaysOnTop(true, 'pop-up-menu')
  dash.loadFile('dashboard.html')
  dash.once('ready-to-show', () => dash?.show())
  // 다른 곳을 누르면 닫힘 (메모리 아끼려고 숨기지 않고 없앤다)
  dash.on('blur', () => { if (dash && !dash.webContents.isDevToolsOpened() && !dashPinned) dash.close() })
  dash.on('closed', () => { dash = null; dashPinned = false })
}
let dashPinned = false

// ---------------------------------------------------------------- 상태 계산/전달
function sessionUsage(id) { return usageCache.get(id) || {} }

function decorate(view) {
  const set = settings()
  const sessions = view.sessions.map(s => {
    const u = sessionUsage(s.id)
    const model = u.model || s.model || ''
    const tokens = u.contextTokens !== undefined ? u.contextTokens : s.ctxTokens
    const size = contextWindow(model, tokens || 0, set.contextWindow)
    return { ...s, model, modelName: model ? prettyModel(model) : '', ctxTokens: tokens ?? null, ctxWindow: size,
      ctxPct: tokens == null ? null : Math.min(100, Math.round((tokens / size) * 100)) }
  })
  const focus = sessions.find(s => s.id === view.focusId) || sessions[0]
  let mood = view.mood
  if (mood === 'idle' && Date.now() - lastActivityAt > SLEEP_AFTER_MS) mood = 'sleep'
  return { ...view, mood, sessions, hud: focus ? { model: focus.modelName, ctxPct: focus.ctxPct, label: focus.label } : null }
}

let petPushTimer = null
let lastPetJson = ''
let expireTimer = null
function pushPet(force = false) {
  if (petPushTimer && !force) return
  const send = () => {
    petPushTimer = null
    if (!win || win.isDestroyed()) return
    const v = decorate(tracker.view(Date.now()))
    const set = settings()
    const lv = affection.levelOf(petStore.get().affection)
    const payload = {
      mood: v.mood, tool: v.tool, toolCat: v.toolCat, kittens: set.kitten.show ? v.kittens : [],
      hud: set.showHud ? v.hud : null, sessionCount: v.sessions.length, waiting: v.waiting,
      level: lv.level,
      prefs: { lowPower: set.lowPower, main: set.main, kitten: set.kitten },
    }
    const json = JSON.stringify(payload)
    if (json !== lastPetJson || force) { lastPetJson = json; win.webContents.send('pet-state', payload) }
    // 잠깐만 보여 주는 상태(오류 표시 8초)는 끝날 때 다시 계산해야 한다
    clearTimeout(expireTimer)
    if (v.mood === 'error' || v.mood === 'apiError') expireTimer = setTimeout(() => pushPet(), 1000)
    updateTray(v)
    pushDash()
  }
  if (force) { clearTimeout(petPushTimer); send() } else petPushTimer = setTimeout(send, 80)
}

let dashTimer = null
function pushDash() {
  if (!dash || dashTimer) return
  dashTimer = setTimeout(() => { dashTimer = null; dash?.webContents.send('dash-update', dashData()) }, 250)
}

function connectionInfo() {
  const { value: hooks, error } = hookStatus()
  const st = hookServer?.status || {}
  return { hooks, error, listening: !!st.listening, serverError: st.error || '', lastEventAt: st.lastEventAt || 0,
    received: st.received || 0, wanted: state().hooksWanted === true, port: hooksConfig.PORT }
}

function dashData() {
  const now = Date.now()
  const v = decorate(tracker.view(now))
  const st = statsStore.get()
  const pet = affection.rollDay(petStore.get(), now)
  return {
    now, view: v,
    stats: { today: st.days[statsLib.dayKey(now)] || statsLib.empty(), week: statsLib.lastDays(st, 7, now), totals: st.totals,
      streak: statsLib.streak(st, now), since: st.since },
    pet: { ...pet, ...affection.levelOf(pet.affection), rules: affection.RULES },
    settings: settings(),
    connection: connectionInfo(),
    fullscreenSupported: fsWatcher?.supported ?? false,
    fullscreenReason: fsWatcher?.reason || '',
    openAtLogin: loginItemSupported() ? app.getLoginItemSettings().openAtLogin : null,
    version: app.getVersion(),
    platform: process.platform,
  }
}

// ---------------------------------------------------------------- 훅 이벤트 처리
function onHook(body) {
  const ev = normalize(body)
  if (!ev) return
  lastActivityAt = ev.ts
  const fx = tracker.handle(ev)
  applyEffects(fx)
  pushPet()
}

function applyEffects(fx) {
  for (const f of fx) {
    switch (f.type) {
      case 'speak': speak(f); break
      case 'notify': notify(f); break
      case 'stat': statsStore.update(st => statsLib.add(st, f.key)); break
      case 'turn':
        statsStore.update(st => {
          statsLib.addWork(st, f.startAt, f.endAt)
          return statsLib.add(st, 'turns', 1, f.endAt)
        })
        if (f.ok) changeAffection('completion')
        break
      case 'usage': refreshUsage(f.sessionId); break
      case 'compacted': {
        const c = usageCache.get(f.sessionId) || {}
        c.staleTokens = c.contextTokens ?? c.staleTokens ?? null
        c.contextTokens = null
        usageCache.set(f.sessionId, c)
        ctxWarned.delete(f.sessionId)
        break
      }
      case 'stale': speak({ mood: 'lost', label: f.label, sessionId: f.sessionId }); break
      case 'gone': usageCache.delete(f.sessionId); ctxWarned.delete(f.sessionId); break
    }
  }
}

function speak(f) {
  if (!win) return
  const multi = tracker.sessions.size > 1
  win.webContents.send('speak', { mood: f.mood, tool: f.tool || '', toolCat: f.toolCat || '', label: multi ? f.label : '',
    kitten: f.kitten || null, agentType: f.agentType || '', level: affection.levelOf(petStore.get().affection).level })
}

// 같은 종류의 알림이 연달아 쏟아지지 않게
const lastNotify = new Map()
function notify(f) {
  const set = settings()
  const allowed = f.kind === 'system' ? true : f.kind === 'subagentDone' ? set.kitten.notify.subagentDone : set.main.notify[f.kind]
  if (!allowed || !Notification.isSupported()) return
  const key = f.kind + ':' + (f.sessionId || '')
  const now = Date.now()
  if (now - (lastNotify.get(key) || 0) < (f.kind === 'permission' ? 4000 : 15000)) return
  lastNotify.set(key, now)
  try {
    const n = new Notification({
      title: f.title, body: String(f.body || '').slice(0, 240), silent: !set.main.notify.sound,
      icon: path.join(__dirname, 'cat.png'),
    })
    n.on('click', () => openDashboard())
    n.show()
  } catch (err) { console.error('notify', err.message) }
}

// transcript 꼬리를 읽어 모델/컨텍스트 갱신 (세션당 3초에 한 번까지)
function refreshUsage(sessionId) {
  const s = tracker.sessions.get(sessionId)
  if (!s?.transcriptPath) return
  const c = usageCache.get(sessionId) || {}
  if (c.pending) { c.again = true; return }
  const wait = Math.max(0, 3000 - (Date.now() - (c.at || 0)))
  c.pending = true
  usageCache.set(sessionId, c)
  setTimeout(async () => {
    const u = await readUsage(s.transcriptPath)
    const cur = usageCache.get(sessionId) || c
    cur.pending = false; cur.at = Date.now()
    if (u) {
      cur.model = u.model || cur.model
      // compact 직후엔 기록에 옛 사용량이 남아 있다 → 새 응답이 올 때까지 "모름"
      if (cur.staleTokens != null && u.contextTokens === cur.staleTokens) cur.contextTokens = null
      else { cur.staleTokens = null; cur.contextTokens = u.contextTokens }
    }
    usageCache.set(sessionId, cur)
    checkContextWarn(sessionId)
    pushPet()
    if (cur.again) { cur.again = false; refreshUsage(sessionId) }
  }, wait).unref?.()
}

function checkContextWarn(sessionId) {
  const v = decorate(tracker.view(Date.now())).sessions.find(s => s.id === sessionId)
  if (!v || v.ctxPct == null) return
  if (v.ctxPct >= 80 && !ctxWarned.has(sessionId)) {
    ctxWarned.add(sessionId)
    speak({ mood: 'contextHigh', label: v.label })
  } else if (v.ctxPct < 60) ctxWarned.delete(sessionId)
}

// ---------------------------------------------------------------- 친밀도
function changeAffection(action) {
  const r = affection.apply(petStore.get(), action)
  petStore.set(r.pet)
  win?.webContents.send('affection', { action, gained: r.gained, levelUp: r.levelUp, reason: r.reason,
    level: affection.levelOf(r.pet.affection), snacks: r.pet.snacks })
  if (r.levelUp) tray?.setContextMenu(buildMenu())
  pushDash()
  return r
}

// ---------------------------------------------------------------- Claude Code 설정(훅) 넣기/빼기
const settingsPath = () => path.join(os.homedir(), '.claude', 'settings.json')
function readSettingsFile() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) } catch (err) {
    if (err.code === 'ENOENT') return {}
    throw new Error('settings.json 을 읽을 수 없습니다(형식 오류?): ' + err.message)
  }
}
// 상태 표시용: 파일이 바뀌었을 때만 다시 읽는다 (대시보드가 열려 있을 때 자주 불림)
let hookStatusCache = { key: '', value: 'none', error: '' }
function hookStatus() {
  let key = 'missing'
  try { const st = fs.statSync(settingsPath()); key = `${st.mtimeMs}:${st.size}` } catch {}
  key += ':' + settings().hookMode
  if (key !== hookStatusCache.key) {
    try { hookStatusCache = { key, value: hooksConfig.status(readSettingsFile(), { mode: settings().hookMode }), error: '' } } catch (err) { hookStatusCache = { key, value: 'error', error: err.message } }
  }
  return hookStatusCache
}
let selfWriteAt = 0
function writeSettingsFile(next) {
  const file = settingsPath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bungeo-backup')
  selfWriteAt = Date.now()
  writeAtomic(file, JSON.stringify(next, null, 2) + '\n')
}

function installHooks() {
  writeSettingsFile(hooksConfig.install(readSettingsFile(), { mode: settings().hookMode }))
  saveState({ hooksWanted: true })
}

async function connect() {
  const { response } = await dialog.showMessageBox({
    type: 'question', buttons: ['연결하기', '취소'], defaultId: 0, cancelId: 1,
    title: '붕어빵냥', message: 'Claude Code 와 연결할까요?',
    detail: `${settingsPath()} 에 붕어빵냥 훅 ${hooksConfig.HOOK_EVENTS.length}개를 "추가"합니다.\n` +
      '원래 있던 훅과 설정은 그대로 둡니다. (원본은 settings.json.bungeo-backup 으로 백업)\n' +
      '훅은 소식만 전하고, 권한 요청을 대신 승인하거나 Claude 의 동작을 바꾸지 않습니다.\n\n' +
      '연결 후 새로 시작한 Claude Code 세션부터 적용됩니다.',
  })
  if (response !== 0) return
  try {
    installHooks()
    speak({ mood: 'connected' })
    dialog.showMessageBox({ title: '붕어빵냥', message: '연결했습니다냥. 딱히 기쁜 건 아닙니다냥.' })
  } catch (err) {
    dialog.showErrorBox('붕어빵냥', String(err.message || err))
  }
  refreshConnection()
}

function disconnect() {
  try {
    writeSettingsFile(hooksConfig.uninstall(readSettingsFile()))
    saveState({ hooksWanted: false })
    dialog.showMessageBox({ title: '붕어빵냥', message: '연결을 끊었습니다냥… 흥.' })
  } catch (err) {
    dialog.showErrorBox('붕어빵냥', String(err.message || err))
  }
  refreshConnection()
}

// 연결 끊김 감지 + 자동 재연결: settings.json 이 바뀌어 우리 훅이 사라지면 다시 넣는다(사용자가 원했던 경우에만)
const repairs = []
function refreshConnection(fromWatch = false) {
  const info = connectionInfo()
  if (fromWatch && info.wanted && settings().autoRepair && (info.hooks === 'none' || info.hooks === 'outdated') && Date.now() - selfWriteAt > 3000) {
    const hourAgo = Date.now() - 3600_000
    while (repairs.length && repairs[0] < hourAgo) repairs.shift()
    if (repairs.length < 3) {
      repairs.push(Date.now())
      try {
        installHooks()
        notify({ kind: 'system', title: '붕어빵냥 연결 복구', body: 'Claude Code 설정에서 연결이 빠져 있어서 다시 넣었습니다냥. (원래 훅은 그대로)' })
        speak({ mood: 'reconnected' })
      } catch (err) { console.error('repair failed', err.message) }
    }
  }
  tray?.setContextMenu(buildMenu())
  pushDash()
}

function watchSettingsFile() {
  // 10초마다 파일 시각만 확인(아주 가벼움). 폴더가 없어도 동작.
  fs.watchFile(settingsPath(), { interval: 10_000, persistent: false }, () => refreshConnection(true))
}

// V1(curl 4개) 연결을 쓰던 사람은 한 번 물어보고 V2 연결로 바꿔 준다
async function migrateV1() {
  const info = connectionInfo()
  if (info.hooks !== 'outdated' || state().migratedV2) return
  saveState({ migratedV2: true })
  const { response } = await dialog.showMessageBox({
    type: 'question', buttons: ['업데이트', '나중에'], defaultId: 0, cancelId: 1, title: '붕어빵냥 V2',
    message: 'Claude Code 연결을 V2 방식으로 업데이트할까요?',
    detail: '승인 요청, 오류, 서브 에이전트, 컨텍스트 사용량 등을 알 수 있게 붕어빵냥 훅만 새로 바꿉니다.\n원래 있던 다른 훅과 설정은 그대로 둡니다.',
  })
  if (response === 0) {
    try { installHooks() } catch (err) { dialog.showErrorBox('붕어빵냥', String(err.message || err)) }
    refreshConnection()
  }
}

// ---------------------------------------------------------------- 산책 모드
let walk = null
function wanderTick() {
  if (!settings().wander || !win || !win.isVisible() || dragging || walk) return
  const mood = decorate(tracker.view(Date.now())).mood
  if (mood !== 'idle' || Math.random() > 0.4) return
  const b = win.getBounds()
  const wa = screen.getDisplayMatching(b).workArea
  const minX = wa.x - Math.round(b.width * 0.2), maxX = wa.x + wa.width - Math.round(b.width * 0.8)
  let target = b.x + Math.round((Math.random() * 2 - 1) * 380)
  target = Math.min(maxX, Math.max(minX, target))
  if (Math.abs(target - b.x) < 40) return
  startWalk(target)
}
function startWalk(targetX) {
  const dir = targetX > win.getBounds().x ? 1 : -1
  win.webContents.send('walk', { dir })
  const speed = 70 * settings().scale // px/s
  let last = Date.now()
  walk = setInterval(() => {
    if (!win || dragging) return stopWalk()
    const now = Date.now()
    const [x, y] = win.getPosition()
    const step = Math.max(1, Math.round((speed * (now - last)) / 1000))
    last = now
    const nx = dir > 0 ? Math.min(targetX, x + step) : Math.max(targetX, x - step)
    win.setPosition(nx, y)
    if (nx === targetX) stopWalk(true)
  }, 33)
}
function stopWalk(save = false) {
  if (!walk) return
  clearInterval(walk); walk = null
  win?.webContents.send('walk', { dir: 0 })
  if (save && win) { const [x, y] = win.getPosition(); saveState({ pos: { x, y } }) }
}

// ---------------------------------------------------------------- IPC
const fromPet = e => win && e.sender === win.webContents
const fromDash = e => dash && e.sender === dash.webContents
const fromAny = e => fromPet(e) || fromDash(e)

ipcMain.on('set-ignore', (e, ignore) => { if (fromPet(e)) win.setIgnoreMouseEvents(!!ignore, { forward: true }) })
ipcMain.on('move-by', (e, dx, dy) => {
  if (!fromPet(e) || !Number.isFinite(dx) || !Number.isFinite(dy)) return
  const [x, y] = win.getPosition()
  win.setPosition(Math.round(x + dx), Math.round(y + dy))
})
ipcMain.on('drag', (e, on) => { if (!fromPet(e)) return; dragging = !!on; if (on) stopWalk(); lastActivityAt = Date.now() })
ipcMain.on('save-pos', e => {
  if (!fromPet(e)) return
  const [x, y] = win.getPosition()
  saveState({ pos: { x, y } })
})
ipcMain.on('menu', e => { if (fromPet(e)) buildMenu().popup({ window: win }) })
ipcMain.on('open-dashboard', e => { if (fromPet(e)) openDashboard() })
ipcMain.on('scale-by', (e, d) => { if (fromPet(e) && Number.isFinite(d)) setScale(settings().scale + d) })
ipcMain.on('interact', (e, action) => {
  if (!fromAny(e)) return
  lastActivityAt = Date.now()
  if (action === 'pet' || action === 'snack' || action === 'angry') {
    changeAffection(action)
  }
  if (action === 'wake') pushPet()
})
ipcMain.handle('dash-data', e => (fromDash(e) ? dashData() : null))
ipcMain.on('dash-pin', (e, pin) => { if (fromDash(e)) dashPinned = !!pin })
ipcMain.on('dash-close', e => { if (fromDash(e)) dash.close() })
ipcMain.on('dash-action', async (e, action) => {
  if (!fromDash(e)) return
  const wasPinned = dashPinned
  dashPinned = true // 대화 상자가 떠도 대시보드가 닫히지 않게
  try {
    if (action === 'connect') await connect()
    else if (action === 'disconnect') disconnect()
    else if (action === 'reset-pos') resetPos()
    else if (action === 'open-data') shell.openPath(dataDir())
    else if (action === 'reset-stats') {
      const { response } = await dialog.showMessageBox(dash, { type: 'warning', buttons: ['초기화', '취소'], cancelId: 1, defaultId: 1,
        title: '붕어빵냥', message: '작업 통계를 모두 지울까요?', detail: '친밀도와 설정은 지우지 않습니다.' })
      if (response === 0) statsStore.set(statsLib.normalizeStats(null))
    }
  } finally {
    dashPinned = wasPinned
    pushDash()
  }
})
ipcMain.on('set-settings', (e, patch) => {
  if (!fromDash(e) || !patch || typeof patch !== 'object') return
  const prev = settings()
  const next = deepMerge(DEFAULT_SETTINGS, mergePatch(prev, patch))
  next.scale = Math.min(2, Math.max(0.5, next.scale))
  next.main.talk = Math.min(2, Math.max(0, Math.round(next.main.talk)))
  if (!['http', 'command'].includes(next.hookMode)) next.hookMode = 'http'
  for (const who of ['main', 'kitten']) {
    const cl = {}
    for (const [k, v] of Object.entries(next[who].customLines || {})) {
      if (k === '__open') continue
      if (Array.isArray(v)) cl[k] = v.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0, 120)).slice(0, 50)
    }
    next[who].customLines = { __open: true, ...cl }
  }
  settingsStore.set(next)
  if (next.scale !== prev.scale) setScale(next.scale)
  if (!next.wander) stopWalk()
  if (next.hideOnFullscreen !== prev.hideOnFullscreen) setupFullscreen()
  // 연결 방식이 바뀌면 이미 연결된 경우에만 다시 넣는다
  if (next.hookMode !== prev.hookMode && state().hooksWanted) { try { installHooks() } catch (err) { dialog.showErrorBox('붕어빵냥', err.message) } }
  if ('openAtLogin' in patch && loginItemSupported()) app.setLoginItemSettings({ openAtLogin: !!patch.openAtLogin })
  tray?.setContextMenu(buildMenu())
  pushPet(true)
})
function mergePatch(base, patch) {
  const out = { ...base }
  for (const [k, v] of Object.entries(patch)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' ? mergePatch(base[k], v) : v
  }
  return out
}

function resetPos() {
  stopWalk()
  const p = defaultPos()
  win?.setPosition(p.x, p.y)
  saveState({ pos: undefined })
}

// ---------------------------------------------------------------- 전체 화면 자동 숨김
function setupFullscreen() {
  fsWatcher?.stop()
  fsWatcher = null
  if (hiddenByFullscreen) { hiddenByFullscreen = false; if (!state().hidden) showPet(true) }
  if (!settings().hideOnFullscreen) { fsWatcher = { supported: process.platform === 'win32', reason: '', stop() {} }; return }
  fsWatcher = createFullscreenWatcher({
    isOwnWindow: addr => [win, dash].some(w => w && !w.isDestroyed() && w.getNativeWindowHandle().readBigUInt64LE?.(0) === BigInt(addr)),
    onChange: full => {
      if (full) {
        if (win?.isVisible()) { hiddenByFullscreen = true; showPet(false) }
      } else if (hiddenByFullscreen) {
        hiddenByFullscreen = false
        if (!state().hidden) showPet(true)
      }
    },
  })
}

// ---------------------------------------------------------------- 트레이
let trayIcons = null
function trayIcon(alert) {
  if (!trayIcons) {
    trayIcons = { normal: nativeImage.createFromPath(path.join(__dirname, 'tray.png')),
      alert: nativeImage.createFromPath(path.join(__dirname, 'tray-alert.png')) }
    if (trayIcons.alert.isEmpty()) trayIcons.alert = trayIcons.normal
  }
  return alert ? trayIcons.alert : trayIcons.normal
}
let lastTrayKey = ''
function updateTray(v) {
  if (!tray) return
  const conn = hookServer?.status || {}
  const parts = ['붕어빵냥']
  if (!conn.listening) parts.push('⚠ 연결 대기 중')
  if (v.sessions.length) parts.push(`세션 ${v.sessions.length}개`)
  if (v.waiting) parts.push(`승인 대기 ${v.waiting}`)
  const key = parts.join(' · ') + v.waiting
  if (key === lastTrayKey) return
  lastTrayKey = key
  tray.setToolTip(parts.join(' · '))
  tray.setImage(trayIcon(v.waiting > 0))
}

function loginItemSupported() { return process.platform === 'win32' || process.platform === 'darwin' }

function buildMenu() {
  const conn = connectionInfo()
  const set = settings()
  const pet = petStore.get()
  const lv = affection.levelOf(pet.affection)
  const connLabel = !conn.listening ? '⚠ 고양이 귀가 막힘 (포트 사용 중, 재시도 중)'
    : conn.hooks === 'connected' ? '✅ Claude Code 연결됨'
    : conn.hooks === 'outdated' ? '🔧 연결 업데이트 필요' : conn.hooks === 'error' ? '⚠ settings.json 읽기 실패' : '❌ Claude Code 미연결'
  const sizes = [['작게', 0.7], ['보통', 1], ['크게', 1.3], ['아주 크게', 1.6]]
  return Menu.buildFromTemplate([
    { label: win?.isVisible() ? '숨기기' : '보이기', click: toggle },
    { label: '미니 대시보드 열기', click: openDashboard },
    { label: `간식 주기 🐟 (${affection.rollDay(pet).snacks}개 남음)`, click: () => changeAffection('snack') },
    { label: `Lv.${lv.level} ${lv.title} (친밀도 ${pet.affection})`, enabled: false },
    { type: 'separator' },
    { label: '크기', submenu: sizes.map(([label, s]) => ({ label, type: 'radio', checked: Math.abs(set.scale - s) < 0.01, click: () => setScale(s) })) },
    { label: '산책 모드 (한가할 때 돌아다니기)', type: 'checkbox', checked: set.wander,
      click: item => { settingsStore.update(v => ({ ...v, wander: item.checked })); if (!item.checked) stopWalk() } },
    { label: '전체 화면 프로그램 쓸 때 숨기기', type: 'checkbox', checked: set.hideOnFullscreen, enabled: process.platform === 'win32',
      click: item => { settingsStore.update(v => ({ ...v, hideOnFullscreen: item.checked })); setupFullscreen() } },
    { label: '오른쪽 아래로 돌려놓기', click: resetPos },
    { type: 'separator' },
    { label: connLabel, enabled: false },
    conn.hooks === 'connected'
      ? { label: 'Claude Code 연결 끊기', click: disconnect }
      : { label: conn.hooks === 'outdated' ? 'Claude Code 연결 업데이트…' : 'Claude Code 와 연결하기…', click: connect },
    { label: '윈도우 시작할 때 같이 켜기', type: 'checkbox', enabled: loginItemSupported(),
      checked: loginItemSupported() && app.getLoginItemSettings().openAtLogin,
      click: item => app.setLoginItemSettings({ openAtLogin: item.checked }) },
    { type: 'separator' },
    { label: '종료', click: () => app.quit() },
  ])
}

// ---------------------------------------------------------------- 시작
function tick() {
  const fx = tracker.tick(Date.now())
  applyEffects(fx)
  pushPet()
  // 하루가 바뀌면 간식 충전/통계 정리
  const today = statsLib.dayKey()
  if (petStore.get().day !== today) petStore.set(affection.rollDay(petStore.get()))
}

// 통합 테스트(e2e/run.js)에서만 쓰는 손잡이
if (process.env.BUNGEO_TEST === '1') global.__bungeo = { startWalk: x => startWalk(x), stopWalk: () => stopWalk(true), tracker }

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => { if (win && !win.isVisible()) toggle(); else openDashboard() })
  app.whenReady().then(() => {
    initStores()
    if (!state().firstRunAt) saveState({ firstRunAt: Date.now() })
    createWindow()
    hookServer = createHookServer({
      port: hooksConfig.PORT,
      onHook,
      onStatus: () => { pushPet(); tray?.setContextMenu(buildMenu()) },
    })
    tray = new Tray(trayIcon(false))
    tray.setToolTip('붕어빵냥')
    tray.setContextMenu(buildMenu())
    tray.on('click', toggle)
    tray.on('double-click', openDashboard)
    setupFullscreen()
    watchSettingsFile()
    setInterval(tick, 30_000).unref?.()
    setInterval(wanderTick, 15_000).unref?.()
    setTimeout(migrateV1, 1500)
    // 아직 연결 전이면 한 번 알려 준다
    setTimeout(() => { if (connectionInfo().hooks === 'none') speak({ mood: 'notConnected' }) }, 2500)
  })
  app.on('window-all-closed', e => e.preventDefault())
  app.on('before-quit', () => { stopWalk(); fsWatcher?.stop(); hookServer?.close(); fs.unwatchFile(settingsPath()); flushAll() })
}
