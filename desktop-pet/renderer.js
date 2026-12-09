const $ = id => document.getElementById(id)
const stage = $('stage')
const bubble = $('bubble')
const textEl = $('text')
const tagEl = $('tag')
const cat = $('cat')
const badge = $('badge')
const fxLayer = $('fx')
const kittensEl = $('kittens')
const api = window.nyang // preload.js 가 넘겨줌 (브라우저 미리보기에선 없음)

let view = { mood: 'idle', tool: '', toolCat: '', kittens: [], hud: null, sessionCount: 0, waiting: 0, level: 1,
  prefs: { lowPower: false, main: { bubbles: true, talk: 1, anim: true, customLines: {} }, kitten: { show: true, bubbles: true, anim: true, customLines: {} } } }
let backToIdle = 0
let lastBubbleAt = 0
let lastToolBubbleAt = 0
let pokes = 0
let lastPokeAt = 0

// ---------------------------------------------------------------- 대사 고르기
function linesFor(who, mood, extra = {}) {
  const prefs = view.prefs[who] || {}
  const custom = (prefs.customLines && Array.isArray(prefs.customLines[mood])) ? prefs.customLines[mood] : []
  let list = [...(LINES[mood] || [])]
  if (mood === 'tool' && extra.toolCat && LINES['tool_' + extra.toolCat] && Math.random() < 0.6) list = [...LINES['tool_' + extra.toolCat]]
  if (view.level >= 4 && WARM_LINES[mood]) list.push(...WARM_LINES[mood])
  list.push(...custom, ...custom) // 내 대사는 두 배로 자주
  return list.length ? list : LINES.idle
}

function pick(who, mood, extra = {}, current = '') {
  const list = linesFor(who, mood, extra)
  let line = ''
  for (let i = 0; i < 5; i++) {
    line = list[Math.floor(Math.random() * list.length)]
    if (line !== current) break
  }
  return line
    .replaceAll('__TOOL__', extra.tool || '도구')
    .replaceAll('__AGENT__', extra.agentType || '새끼')
    .replaceAll('__LEVEL__', String(extra.level || view.level))
}

// 말 수 설정: 0 조용 / 1 보통 / 2 수다
const IMPORTANT = new Set(['wait', 'apiError', 'angry', 'contextHigh', 'lost', 'levelUp', 'connected', 'reconnected', 'notConnected', 'done', 'hello'])
const USER_ACTION = new Set(['poke', 'pet', 'petTired', 'snack', 'noSnack', 'angry', 'levelUp'])
function allowed(mood, force) {
  const m = view.prefs.main
  if (force && m.bubbles) return true
  if (!m.bubbles && !USER_ACTION.has(mood)) return false
  if (USER_ACTION.has(mood) || IMPORTANT.has(mood)) return true
  if (m.talk === 0) return false
  if (mood === 'tool') {
    const gap = m.talk === 2 ? 2500 : 7000
    if (Date.now() - lastToolBubbleAt < gap) return false
    lastToolBubbleAt = Date.now()
  }
  return true
}

const BUBBLE_STYLE = { angry: 'angry', apiError: 'angry', wait: 'alert', contextHigh: 'alert', lost: 'alert', notConnected: 'alert', error: 'oops',
  pet: 'love', snack: 'love', levelUp: 'love' }

function say(mood, extra = {}) {
  if (!allowed(mood, extra.force)) return
  textEl.textContent = pick('main', mood, extra, textEl.textContent)
  tagEl.textContent = extra.label ? `[${extra.label}]` : ''
  bubble.classList.remove('hidden', 'angry', 'alert', 'oops', 'love')
  const style = BUBBLE_STYLE[mood]
  if (style) { void bubble.offsetWidth; bubble.classList.add(style) }
  lastBubbleAt = Date.now()
  clearTimeout(backToIdle)
  // 끝/폭발/찌르기 뒤엔 잠시 후 나른한 상태로 돌아간다 (V1 과 같음)
  if (['done', 'angry', 'poke', 'pet', 'snack', 'error', 'kittenDone'].includes(mood)) {
    backToIdle = setTimeout(() => { if (view.mood === 'idle') say('idle') }, mood === 'done' ? 90_000 : 20_000)
  }
}

// ---------------------------------------------------------------- 상태 → 모습
const TOOL_BADGE = { shell: '⌨️', edit: '✏️', read: '📖', search: '🔍', web: '🌐', agent: '🐾', mcp: '🔌', todo: '📝', etc: '🔧' }
function badgeFor(v) {
  if (v.mood === 'wait') return { t: '❗', cls: 'bounce' }
  if (v.mood === 'tool') return { t: TOOL_BADGE[v.toolCat] || '🔧', cls: 'pop' }
  if (v.mood === 'error') return { t: '💦', cls: 'pop' }
  if (v.mood === 'apiError') return { t: '💢', cls: 'pop' }
  if (v.mood === 'compact') return { t: '🌀', cls: 'pop' }
  if (v.mood === 'done') return { t: '✨', cls: 'pop' }
  if (v.mood === 'thinking') return { t: '💭', cls: 'pop' }
  return { t: '', cls: '' }
}

function applyState(v) {
  const prev = view
  view = v
  const moodCls = 'm-' + v.mood
  for (const c of [...stage.classList]) if (c.startsWith('m-')) stage.classList.remove(c)
  stage.classList.add(moodCls)
  stage.classList.toggle('low', !!v.prefs.lowPower)
  stage.classList.toggle('still', !v.prefs.main.anim)
  const b = badgeFor(v)
  const key = b.t + b.cls
  if (badge.dataset.key !== key) {
    badge.dataset.key = key
    badge.textContent = b.t
    badge.className = ''
    if (b.cls) { void badge.offsetWidth; badge.classList.add(b.cls) }
  }
  // 잠들었다 깰 때 한마디
  if (v.mood === 'sleep' && prev.mood !== 'sleep' && v.prefs.main.talk > 0) say('sleep')
  // 승인 대기 중인 세션이 남아 있으면 말풍선을 숨기지 않음
  if (v.mood === 'wait') bubble.classList.remove('hidden')
  // 오류/대기가 풀렸는데 빨간·노란 말풍선이 남아 있으면 지금 상태에 맞는 말로 바꾼다
  const ALARM = ['wait', 'error', 'apiError']
  const RECOVER = { done: 'done', thinking: 'working', tool: 'tool', idle: 'idle', compact: 'compact' }
  if (ALARM.includes(prev.mood) && !ALARM.includes(v.mood) && RECOVER[v.mood] &&
      /alert|angry|oops/.test(bubble.className) && !bubble.classList.contains('hidden')) {
    say(RECOVER[v.mood], { tool: v.tool, toolCat: v.toolCat, force: true })
  }
  renderHud(v)
  renderKittens(v)
}

function renderHud(v) {
  const hud = $('hud')
  if (!v.hud) { hud.classList.add('hidden'); return }
  hud.classList.remove('hidden')
  $('hudModel').textContent = v.hud.model || 'Claude'
  const pct = v.hud.ctxPct
  $('hudPct').textContent = pct == null ? '—' : pct + '%'
  const fill = $('hudFill')
  fill.style.width = (pct || 0) + '%'
  fill.className = pct >= 80 ? 'full' : pct >= 60 ? 'warn' : ''
  $('hudMore').textContent = v.sessionCount > 1 ? `· ${v.sessionCount}세션` : ''
  hud.title = `${v.hud.label || ''} 컨텍스트 사용량 (대화 기록 기준 추정)`
}

// ---------------------------------------------------------------- 새끼냥
const SLOTS = [
  { side: 'L', left: 6, bottom: 0 }, { side: 'R', right: 6, bottom: 0 },
  { side: 'L', left: 0, bottom: 64 }, { side: 'R', right: 0, bottom: 64 },
]
const kittenEls = new Map() // id → el
function renderKittens(v) {
  const list = v.kittens.slice(0, SLOTS.length)
  const ids = new Set(list.map(k => k.id))
  for (const [id, el] of kittenEls) {
    if (!ids.has(id) && !el.classList.contains('leaving')) {
      el.classList.add('leaving')
      setTimeout(() => { el.remove(); kittenEls.delete(id) }, 950)
    }
  }
  const taken = new Set([...kittenEls.values()].filter(el => !el.classList.contains('leaving')).map(el => +el.dataset.slot))
  for (const k of list) {
    let el = kittenEls.get(k.id)
    if (!el || el.classList.contains('leaving')) {
      const slot = SLOTS.findIndex((_, i) => !taken.has(i))
      if (slot < 0) continue
      taken.add(slot)
      el = document.createElement('div')
      const s = SLOTS[slot]
      el.className = `kitten hit ${s.side}`
      el.dataset.slot = slot
      el.dataset.id = k.id
      Object.assign(el.style, { bottom: s.bottom + 'px', ...(s.left != null ? { left: s.left + 'px' } : { right: s.right + 'px' }) })
      el.innerHTML = '<div class="kb"></div><img src="cat.png" alt="" draggable="false"><span class="kname"></span>'
      el.addEventListener('click', () => {
        const mins = Math.max(1, Math.round((Date.now() - k.startAt) / 60000))
        kittenSay(k.id, `${el.dataset.type} · ${mins}분째 심부름 중이다냥`, true)
      })
      kittensEl.appendChild(el)
      kittenEls.set(k.id, el)
    }
    el.dataset.type = k.type
    el.querySelector('.kname').textContent = k.type
    el.title = `${k.type} (${k.label})${k.tool ? ' · ' + k.tool : ''}`
    el.classList.toggle('busy', !!k.tool)
    el.classList.toggle('idle', !k.tool)
    el.classList.toggle('still', !v.prefs.kitten.anim)
  }
  const more = $('more')
  const extra = v.kittens.length - list.length
  more.style.display = extra > 0 ? 'block' : 'none'
  more.textContent = `+${extra}냥`
}

const kittenTimers = new Map()
function kittenSay(id, text, force = false) {
  const el = kittenEls.get(id)
  if (!el || (!force && !view.prefs.kitten.bubbles)) return
  const kb = el.querySelector('.kb')
  kb.textContent = text
  kb.classList.add('on')
  clearTimeout(kittenTimers.get(id))
  kittenTimers.set(id, setTimeout(() => kb.classList.remove('on'), 3500))
}

// ---------------------------------------------------------------- 효과 (하트, 생선 등)
function particle(t, { x = 95, y = 60, cls = '', delay = 0 } = {}) {
  if (!view.prefs.main.anim || fxLayer.childElementCount > 14) return
  const p = document.createElement('span')
  p.className = 'p ' + cls
  p.textContent = t
  p.style.left = x + 'px'; p.style.top = y + 'px'; p.style.animationDelay = delay + 'ms'
  p.addEventListener('animationend', () => p.remove())
  fxLayer.appendChild(p)
}
function hearts(n = 3) { for (let i = 0; i < n; i++) particle(i % 2 ? '💛' : '💗', { x: 60 + Math.random() * 70, y: 40 + Math.random() * 30, delay: i * 120 }) }
function flash(cls, ms) { stage.classList.remove(cls); void stage.offsetWidth; stage.classList.add(cls); setTimeout(() => stage.classList.remove(cls), ms) }
function hop() { cat.classList.remove('hop'); void cat.offsetWidth; cat.classList.add('hop') }

// ---------------------------------------------------------------- 메인 프로세스 소식
api?.onState(applyState)

api?.onSpeak(msg => {
  if (msg.level) view.level = msg.level
  if (msg.kitten) {
    // 새끼냥 대사는 새끼냥 말풍선에. 첫 등장/귀환은 본냥도 한마디.
    const line = pick('kitten', msg.mood, msg)
    setTimeout(() => kittenSay(msg.kitten, line), msg.mood === 'kittenStart' ? 450 : 0)
    if (msg.mood === 'kittenStart' && view.prefs.main.talk > 0 && Date.now() - lastBubbleAt > 4000) say('tool', { tool: msg.agentType, toolCat: 'agent', label: msg.label })
    return
  }
  if (msg.mood === 'done') hop()
  say(msg.mood, msg)
})

let lastPetLineAt = 0
api?.onAffection(a => {
  if (a.level) view.level = a.level.level
  if (a.action === 'pet') {
    hearts(a.gained > 0 ? 3 : 1)
    flash('purr', 1100)
    if (a.gained > 0) particle('+1', { x: 120, y: 30, cls: 'small' })
    if (Date.now() - lastPetLineAt > 5000) { lastPetLineAt = Date.now(); say(a.reason === 'petCap' ? 'petTired' : 'pet') }
  } else if (a.action === 'snack') {
    if (a.reason === 'noSnack') say('noSnack')
    else {
      particle('🐟', { x: 85, y: 70, cls: 'drop' })
      setTimeout(() => { flash('chomp', 800); hearts(2); particle('+' + a.gained, { x: 120, y: 30, cls: 'small' }) }, 600)
      setTimeout(() => say('snack'), 650)
    }
  } else if (a.action === 'completion' && a.gained > 0) {
    particle('+' + a.gained + '💛', { x: 125, y: 20, cls: 'small' })
  }
  if (a.levelUp) {
    setTimeout(() => {
      for (let i = 0; i < 5; i++) particle('✨', { x: 30 + i * 30, y: 30 + (i % 2) * 20, delay: i * 90 })
      hop()
      say('levelUp', { level: a.levelUp })
    }, 1300)
  }
})

api?.onWalk(w => {
  stage.classList.toggle('walking', w.dir !== 0)
  // 원본 그림은 왼쪽을 보고 있음 → 오른쪽으로 갈 때만 뒤집기
  $('catWrap').classList.toggle('flip', w.dir > 0)
})

// 한가할 때 가끔 한 번 숨쉬기 (계속 움직이면 CPU 를 먹어서 12초에 한 번만)
setInterval(() => {
  if (document.hidden || view.prefs.lowPower || !view.prefs.main.anim) return
  if (view.mood === 'idle' || view.mood === 'sleep') flash('breath', view.mood === 'sleep' ? 6100 : 4100)
}, 12_000)

// 가만히 있으면 가끔 혼잣말
let chatterTick = 0
setInterval(() => {
  if (document.hidden) return
  const talk = view.prefs.main.talk
  chatterTick++
  if (view.mood === 'idle' && talk > 0) say('idle') // V1 과 같은 45초 간격
  else if (view.mood === 'sleep' && talk > 0 && chatterTick % 4 === 0) say('sleep')
}, 45_000)

// ---------------------------------------------------------------- 손으로 만지기
// 누르면 대사 변경, 3초 안에 5번이면 폭발, 두 번 누르면 미니 대시보드, 끌면 이동, 문지르면 쓰다듬기
let clickTimes = []
let dashTimer = 0
function onClick() {
  const t = Date.now()
  api?.interact('wake')
  pokes = t - lastPokeAt < 3000 ? pokes + 1 : 1
  lastPokeAt = t
  hop()
  if (pokes >= 5) { pokes = 0; say('angry'); api?.interact('angry') } else say('poke')
  clickTimes = clickTimes.filter(x => t - x < 400)
  clickTimes.push(t)
  clearTimeout(dashTimer)
  // 정확히 두 번이면 대시보드 (연타 폭발과 겹치지 않게 잠깐 기다림)
  if (clickTimes.length === 2) dashTimer = setTimeout(() => { if (clickTimes.length === 2) api?.openDashboard(); clickTimes = [] }, 280)
}

let drag = null
cat.addEventListener('mousedown', e => {
  if (e.button !== 0) return
  drag = { x: e.screenX, y: e.screenY, moved: 0, started: false }
  cat.style.cursor = 'grabbing'
})

// 쓰다듬기: 버튼 안 누르고 고양이 위에서 좌우로 문지르기
const rub = { lastX: null, dir: 0, flips: [], dist: 0 }
function trackRub(e) {
  if (rub.lastX == null) { rub.lastX = e.screenX; return }
  const dx = e.screenX - rub.lastX
  rub.lastX = e.screenX
  if (Math.abs(dx) < 2) return
  rub.dist += Math.abs(dx)
  const d = Math.sign(dx)
  const now = Date.now()
  if (rub.dir && d !== rub.dir) rub.flips.push(now)
  rub.dir = d
  rub.flips = rub.flips.filter(t => now - t < 1400)
  if (rub.flips.length >= 4 && rub.dist > 60) {
    rub.flips = []; rub.dist = 0
    api?.interact('pet')
  }
}

window.addEventListener('mousemove', e => {
  if (drag) {
    const dx = e.screenX - drag.x, dy = e.screenY - drag.y
    if (dx || dy) {
      drag.moved += Math.abs(dx) + Math.abs(dy)
      drag.x = e.screenX; drag.y = e.screenY
      if (!drag.started && drag.moved >= 5) { drag.started = true; api?.drag(true) }
      api?.moveBy(dx, dy)
    }
    return
  }
  // 고양이/말풍선/새끼냥 위에서만 마우스를 받고, 나머지 투명한 곳은 클릭이 뒤로 통과
  const over = !!e.target.closest?.('.hit')
  api?.setIgnore(!over)
  if (e.target === cat && e.buttons === 0) trackRub(e)
  else { rub.lastX = null; rub.dir = 0 }
})
window.addEventListener('mouseup', () => {
  if (!drag) return
  const wasClick = drag.moved < 5
  const started = drag.started
  drag = null
  cat.style.cursor = 'grab'
  if (started) api?.drag(false)
  if (wasClick) onClick(); else api?.savePos()
})
window.addEventListener('mouseleave', () => { if (!drag) api?.setIgnore(true) })
cat.addEventListener('contextmenu', e => { e.preventDefault(); api?.menu() })
bubble.addEventListener('click', () => bubble.classList.add('hidden'))
// Ctrl + 휠: 크기 조절
window.addEventListener('wheel', e => {
  if (!e.ctrlKey || !e.target.closest?.('.hit')) return
  e.preventDefault()
  api?.scaleBy(e.deltaY < 0 ? 0.1 : -0.1)
}, { passive: false })
$('hud').addEventListener('click', () => api?.openDashboard())
$('more').addEventListener('click', () => api?.openDashboard())

applyState(view)
say('idle')
