const bubble = document.getElementById('bubble')
const cat = document.getElementById('cat')
const api = window.nyang // preload.js 가 넘겨줌 (브라우저 미리보기에선 없음)

let mood = 'idle'
let backToIdle = 0
let pokes = 0
let lastPokeAt = 0

function pick(m, tool = '') {
  const list = LINES[m] || LINES.idle
  let line = ''
  for (let i = 0; i < 5; i++) {
    line = list[Math.floor(Math.random() * list.length)].replace('__TOOL__', tool)
    if (line !== bubble.textContent) break
  }
  return line
}

function say(m, tool) {
  mood = m
  bubble.textContent = pick(m, tool)
  bubble.classList.remove('hidden')
  for (const el of [bubble, cat]) el.classList.remove('angry')
  cat.classList.toggle('working', m === 'working' || m === 'tool')
  if (m === 'angry') {
    void bubble.offsetWidth // 애니메이션 다시 시작
    bubble.classList.add('angry')
    cat.classList.add('angry')
  }
  clearTimeout(backToIdle)
  // 끝/폭발/찌르기 뒤엔 잠시 후 나른한 상태로 돌아간다
  if (m === 'done' || m === 'angry' || m === 'poke') {
    backToIdle = setTimeout(() => say('idle'), m === 'done' ? 90_000 : 20_000)
  }
}

// 가만히 있으면 가끔 혼잣말
setInterval(() => { if (mood === 'idle') say('idle') }, 45_000)

// Claude Code 훅에서 온 소식
api?.onEvent(ev => {
  if (ev.type === 'prompt') say(ANGRY_WORDS.test(ev.text || '') ? 'angry' : 'working')
  else if (ev.type === 'tool') say('tool', ev.tool || '도구')
  else if (ev.type === 'wait') say('wait')
  else if (ev.type === 'done') say('done')
})

// 누르면 대사 변경, 연달아 5번이면 폭발. 끌면 이동.
function poke() {
  const t = Date.now()
  pokes = t - lastPokeAt < 3000 ? pokes + 1 : 1
  lastPokeAt = t
  cat.classList.remove('hop'); void cat.offsetWidth; cat.classList.add('hop')
  if (pokes >= 5) { pokes = 0; say('angry') } else say('poke')
}

let drag = null
cat.addEventListener('mousedown', e => {
  if (e.button !== 0) return
  drag = { x: e.screenX, y: e.screenY, moved: 0 }
  cat.style.cursor = 'grabbing'
})
window.addEventListener('mousemove', e => {
  if (drag) {
    const dx = e.screenX - drag.x, dy = e.screenY - drag.y
    if (dx || dy) {
      drag.moved += Math.abs(dx) + Math.abs(dy)
      drag.x = e.screenX; drag.y = e.screenY
      api?.moveBy(dx, dy)
    }
    return
  }
  // 고양이와 말풍선 위에서만 마우스를 받고, 나머지 투명한 곳은 클릭이 뒤로 통과
  const over = e.target === cat || bubble.contains(e.target)
  api?.setIgnore(!over)
})
window.addEventListener('mouseup', () => {
  if (!drag) return
  const wasClick = drag.moved < 5
  drag = null
  cat.style.cursor = 'grab'
  if (wasClick) poke(); else api?.savePos()
})
window.addEventListener('mouseleave', () => { if (!drag) api?.setIgnore(true) })
cat.addEventListener('contextmenu', e => { e.preventDefault(); api?.menu() })
bubble.addEventListener('click', () => bubble.classList.add('hidden'))

say('idle')
