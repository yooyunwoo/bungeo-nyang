const api = window.nyang
const $ = id => document.getElementById(id)

// 작은 DOM 도우미: 바깥에서 온 글자(세션 이름, 명령어 등)는 항상 textContent 로만 넣는다
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue
    if (k === 'class') el.className = v
    else if (k === 'style') Object.assign(el.style, v)
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k in el && typeof v !== 'string') el[k] = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid))
  return el
}

let data = null

const STATE_KO = { idle: '쉬는 중', sleep: '자는 중', thinking: '생각 중', tool: '도구 사용', wait: '승인 대기', error: '도구 실패',
  apiError: 'API 오류', done: '완료', compact: '압축 중' }

function ago(ts) {
  if (!ts) return '없음'
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 10) return '방금'
  if (s < 60) return `${s}초 전`
  if (s < 3600) return `${Math.floor(s / 60)}분 전`
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`
  return `${Math.floor(s / 86400)}일 전`
}
function dur(ms) {
  const m = Math.floor(ms / 60000)
  if (m < 1) return `${Math.round(ms / 1000)}초`
  if (m < 60) return `${m}분`
  return `${Math.floor(m / 60)}시간 ${m % 60}분`
}
function clock(ms) {
  const s = Math.floor(ms / 1000)
  const mm = String(Math.floor(s / 60) % 60).padStart(2, '0'), ss = String(s % 60).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${Math.floor(s / 60)}:${ss}`
}
const k = n => (n >= 1000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n))

// ---------------------------------------------------------------- 지금
function renderConn() {
  const c = data.connection
  let dot = 'bad', text = '', sub = '', btn = null
  if (!c.listening) { dot = 'bad'; text = '고양이 귀가 막혔습니다냥'; sub = `포트 ${c.port} 사용 중 (${c.serverError || '오류'}) · 자동 재시도 중` }
  else if (c.hooks === 'connected') {
    dot = Date.now() - c.lastEventAt < 3600_000 ? 'ok' : 'ok'
    text = 'Claude Code 연결됨'
    sub = `마지막 소식: ${ago(c.lastEventAt)}`
    btn = h('button', { class: 'btn small', onclick: () => api.dashAction('disconnect') }, '끊기')
  } else if (c.hooks === 'outdated') { dot = 'warn'; text = '연결 업데이트가 필요합니다냥'; sub = 'V1 연결이거나 일부 훅이 빠졌어요'; btn = h('button', { class: 'btn small', onclick: () => api.dashAction('connect') }, '업데이트') }
  else if (c.hooks === 'error') { dot = 'bad'; text = 'settings.json 을 읽지 못했습니다냥'; sub = c.error }
  else { dot = 'bad'; text = '아직 연결 안 됨'; sub = 'Claude Code 설정에 훅을 추가해야 반응해요'; btn = h('button', { class: 'btn small', onclick: () => api.dashAction('connect') }, '연결하기') }
  $('conn').replaceChildren(h('span', { class: `dot ${dot}` }), h('div', { class: 'grow' }, h('div', { class: 'title' }, text), h('div', { class: 'muted' }, sub)), btn)
}

function ctxBar(s) {
  if (s.ctxPct == null) return h('div', { class: 'muted' }, '컨텍스트: 다음 응답 후 표시')
  const cls = s.ctxPct >= 80 ? 'full' : s.ctxPct >= 60 ? 'warn' : ''
  return h('div', {},
    h('div', { class: 'row muted' }, h('span', { class: 'grow' }, '컨텍스트'), `${k(s.ctxTokens)} / ${k(s.ctxWindow)} (${s.ctxPct}%)`),
    h('div', { class: 'bar' }, h('i', { class: cls, style: { width: s.ctxPct + '%' } })))
}

function renderSessions() {
  const list = data.view.sessions
  if (!list.length) {
    $('sessions').replaceChildren(h('div', { class: 'empty' }, h('img', { src: 'cat.png', alt: '' }),
      data.connection.hooks === 'connected' ? '감지된 Claude Code 세션이 없습니다냥.\n세션을 새로 시작하면 여기에 나옵니다냥.' : '먼저 위에서 Claude Code 와 연결해 주세요냥.'))
    return
  }
  $('sessions').replaceChildren(...list.map(s => h('div', { class: 'card' },
    h('div', { class: 'row' },
      h('div', { class: 'grow' }, h('div', { class: 'title', title: s.cwd }, s.label)),
      h('span', { class: `pill ${s.state}` }, STATE_KO[s.state] || s.state)),
    h('div', { class: 'row muted', style: { margin: '3px 0 5px' } },
      h('span', { class: 'grow' }, `🤖 ${s.modelName || '모델 확인 중'}${s.permissionMode && s.permissionMode !== 'default' ? ' · ' + s.permissionMode : ''}`),
      s.turnStartAt != null ? h('span', { 'data-turn': s.turnStartAt }, '⏱ ' + clock(Date.now() - s.turnStartAt)) : h('span', {}, ago(s.lastEventAt))),
    ctxBar(s),
    s.subagents ? h('div', { class: 'muted', style: { marginTop: '4px' } }, `🐾 새끼냥 ${s.subagents}마리 심부름 중`) : null,
    s.state === 'wait' ? h('div', { class: 'waitbox' }, h('b', {}, '승인 대기: '), s.waitDetail || '확인 필요',
      h('div', { class: 'muted' }, 'Claude Code 화면에서 직접 확인하고 승인/거절해 주세요. (고양이는 대신 승인하지 않습니다냥)')) : null,
    s.stale ? h('div', { class: 'muted' }, '⚠ 한동안 소식이 없어 작업을 멈춘 것으로 봤습니다냥') : null,
  )))
}

// ---------------------------------------------------------------- 통계
function renderStats() {
  const st = data.stats, t = st.today
  const max = Math.max(1, ...st.week.map(d => d.workMs))
  const today = st.week[st.week.length - 1].day
  const days = ['일', '월', '화', '수', '목', '금', '토']
  $('tab-stats').replaceChildren(
    h('h3', {}, '오늘'),
    h('div', { class: 'grid' },
      stat(dur(t.workMs), '작업 시간'), stat(t.completions, '완료'), stat(t.prompts, '요청'),
      stat(t.tools, '도구 사용'), stat(t.toolErrors + t.apiErrors, '오류'), stat(t.permissions, '승인 요청')),
    h('h3', {}, '최근 7일 작업 시간'),
    h('div', { class: 'card' }, h('div', { class: 'chart' }, ...st.week.map(d => h('div', { class: 'col' + (d.day === today ? ' today' : ''), title: `${d.day}\n작업 ${dur(d.workMs)} · 완료 ${d.completions}회` },
      h('small', {}, d.completions ? `${d.completions}회` : ''),
      h('div', { class: 'b', style: { height: Math.round((d.workMs / max) * 80) + 'px' } }),
      h('small', {}, days[new Date(d.day + 'T12:00:00').getDay()]))))),
    h('h3', {}, '전체'),
    h('div', { class: 'grid' },
      stat(dur(st.totals.workMs), '총 작업'), stat(st.totals.completions, '총 완료'), stat(`${st.streak}일`, '연속 작업일'),
      stat(st.totals.subagents, '새끼냥 출동'), stat(st.totals.apiErrors, 'API 오류'), stat(st.totals.turns ? dur(st.totals.workMs / st.totals.turns) : '—', '평균 작업')),
    h('div', { class: 'row', style: { marginTop: '10px' } }, h('span', { class: 'grow muted' }, '작업 시간 = 요청부터 답이 끝날 때까지 (세션별 합계)'),
      h('button', { class: 'btn small', onclick: () => api.dashAction('reset-stats') }, '초기화')),
  )
}
const stat = (v, label) => h('div', { class: 'stat' }, h('b', {}, String(v)), h('span', {}, label))

// ---------------------------------------------------------------- 냥이 (친밀도)
function renderPet() {
  const p = data.pet
  const days = Math.max(1, Math.ceil((Date.now() - p.firstMetAt) / 86400_000))
  $('tab-pet').replaceChildren(
    h('div', { class: 'card petbig' },
      h('img', { src: 'cat.png', alt: '' }),
      h('div', { class: 'grow' },
        h('div', { class: 'title' }, `Lv.${p.level} ${p.title}`),
        h('div', { class: 'muted', style: { margin: '2px 0 5px' } }, p.max ? `친밀도 ${p.affection} · 최고 레벨!` : `친밀도 ${p.affection} · 다음 레벨까지 ${p.need - p.into}`),
        h('div', { class: 'bar' }, h('i', { class: 'love', style: { width: Math.round(p.progress * 100) + '%' } })),
        h('div', { class: 'fish', style: { marginTop: '7px' } }, '간식 ', p.snacks ? '🐟'.repeat(p.snacks) : '없음', h('span', { class: 'muted' }, ` (${p.snacks}/${p.rules.snackMax})`)))),
    h('div', { class: 'row', style: { gap: '8px', margin: '4px 0 10px' } },
      h('button', { class: 'btn grow', onclick: () => api.interact('pet') }, '🤚 쓰다듬기'),
      h('button', { class: 'btn grow', disabled: p.snacks <= 0, onclick: () => api.interact('snack') }, '🐟 간식 주기')),
    h('div', { class: 'card muted' },
      h('div', {}, `💛 쓰다듬기 +${p.rules.petGain} (고양이 위에서 마우스를 좌우로 문지르기, 하루 ${p.rules.petDailyCap}번까지)`),
      h('div', {}, `🐟 간식 +${p.rules.snackGain} (매일 ${p.rules.dailySnacks}개 충전, 작업 완료마다 1개 · 하루 ${p.rules.completionSnackDailyCap}개까지)`),
      h('div', {}, `✅ 작업 완료 +${p.rules.completionGain} (하루 ${p.rules.completionDailyCap}번까지)`),
      h('div', {}, '💢 연타로 폭발시키면 -1'),
      h('div', {}, 'Lv.4 부터는 가끔 다정한 말도 합니다냥… 가끔요.')),
    h('div', { class: 'grid' }, stat(`${days}일`, '함께한 날'), stat(p.totalPets, '쓰다듬은 횟수'), stat(p.totalSnacks, '준 간식')),
  )
}

// ---------------------------------------------------------------- 설정
const MAIN_MOODS = ['idle', 'working', 'tool', 'wait', 'done', 'error', 'poke', 'pet', 'snack', 'sleep', 'hello']
const KITTEN_MOODS = ['kittenStart', 'kittenTool', 'kittenDone']
let settingsBuilt = false

function get(obj, path) { return path.split('.').reduce((o, key) => o?.[key], obj) }
function patchOf(path, value) {
  const keys = path.split('.')
  const out = {}
  let o = out
  keys.slice(0, -1).forEach(key => { o = o[key] = {} })
  o[keys[keys.length - 1]] = value
  return out
}
function check(path, label, hint, opts = {}) {
  return h('label', { class: 'opt' },
    h('input', { type: 'checkbox', 'data-path': path, disabled: opts.disabled, onchange: e => api.setSettings(opts.patch ? opts.patch(e.target.checked) : patchOf(path, e.target.checked)) }),
    h('span', { class: 'grow' }, label, hint ? h('small', {}, hint) : null))
}

function linesEditor(who, moods) {
  const sel = h('select', {}, ...moods.map(m => h('option', { value: m }, MOOD_NAMES[m] || m)))
  const ta = h('textarea', { placeholder: '한 줄에 대사 하나씩. 기본 대사와 섞여서 나와요.\n__TOOL__ = 도구 이름' })
  const load = () => { ta.value = (get(data.settings, `${who}.customLines`)?.[sel.value] || []).join('\n') }
  sel.addEventListener('change', load)
  const save = h('button', { class: 'btn small', onclick: () => {
    const lines = ta.value.split('\n').map(x => x.trim()).filter(Boolean)
    api.setSettings({ [who]: { customLines: { [sel.value]: lines } } })
    save.textContent = '저장됨 ✓'; setTimeout(() => { save.textContent = '저장' }, 1200)
  } }, '저장')
  setTimeout(load)
  return h('div', {}, h('div', { class: 'row', style: { margin: '4px 0' } }, h('span', { class: 'grow muted' }, '내 대사 추가'), sel, save), ta)
}

function buildSettings() {
  const s = data.settings
  const scale = h('input', { type: 'range', min: '0.5', max: '2', step: '0.1', 'data-path': 'scale', class: 'grow',
    onchange: e => api.setSettings({ scale: Number(e.target.value) }), oninput: e => { scaleLabel.textContent = Math.round(e.target.value * 100) + '%' } })
  const scaleLabel = h('span', { class: 'muted' }, Math.round(s.scale * 100) + '%')
  const ctxSel = h('select', { 'data-path': 'contextWindow', onchange: e => api.setSettings({ contextWindow: Number(e.target.value) }) },
    h('option', { value: '0' }, '자동'), h('option', { value: '200000' }, '200K'), h('option', { value: '1000000' }, '1M'))
  const talkSel = h('select', { 'data-path': 'main.talk', onchange: e => api.setSettings({ main: { talk: Number(e.target.value) } }) },
    h('option', { value: '0' }, '조용 (중요한 것만)'), h('option', { value: '1' }, '보통'), h('option', { value: '2' }, '수다쟁이'))
  const modeSel = h('select', { 'data-path': 'hookMode', onchange: e => api.setSettings({ hookMode: e.target.value }) },
    h('option', { value: 'http' }, 'HTTP 훅 (권장, 가벼움)'), h('option', { value: 'command' }, '호환 모드 (curl)'))

  $('tab-settings').replaceChildren(
    h('h3', {}, '일반'),
    h('div', { class: 'card' },
      h('div', { class: 'row', style: { padding: '4px 0' } }, h('span', {}, '크기'), scale, scaleLabel),
      h('div', { class: 'muted' }, '고양이 위에서 Ctrl + 마우스 휠로도 조절돼요'),
      check('wander', '산책 모드', '한가할 때 화면 아래를 어슬렁어슬렁 돌아다녀요'),
      check('hideOnFullscreen', '전체 화면 프로그램 쓸 때 숨기기', data.fullscreenSupported ? '게임, 동영상, 발표 화면에서 자동으로 숨어요' : (data.fullscreenReason || 'Windows 에서만 지원'), { disabled: data.platform !== 'win32' }),
      check('showHud', '모델 / 컨텍스트 사용량 표시', '고양이 아래 작은 표시줄'),
      h('div', { class: 'row', style: { padding: '4px 0' } }, h('span', { class: 'grow' }, '컨텍스트 창 크기'), ctxSel),
      check('lowPower', '저전력 모드', '가만히 있을 때 움직임과 GPU 사용을 끕니다 (GPU 는 다시 켤 때 적용)'),
      data.openAtLogin != null ? check('openAtLogin', '윈도우 시작할 때 같이 켜기', null, { patch: v => ({ openAtLogin: v }) }) : null),
    h('h3', {}, '🐟 붕어빵냥 (본냥)'),
    h('div', { class: 'card' },
      check('main.bubbles', '말풍선 보이기'),
      h('div', { class: 'row', style: { padding: '4px 0' } }, h('span', { class: 'grow' }, '말 수'), talkSel),
      check('main.anim', '애니메이션'),
      h('div', { class: 'muted', style: { marginTop: '6px' } }, '알림 (Windows 알림 센터)'),
      check('main.notify.permission', '승인 요청', '권한 확인이 필요할 때 (승인은 Claude Code 에서 직접)'),
      check('main.notify.apiError', 'API 오류', '사용량 한도, 인증, 서버 오류 등'),
      check('main.notify.toolError', '도구 실패', '테스트 실패 같은 흔한 실패도 포함돼서 기본은 꺼져 있어요'),
      check('main.notify.done', '오래 걸린 작업 완료', '1분 넘게 걸린 작업이 끝났을 때'),
      check('main.notify.sound', '알림 소리'),
      linesEditor('main', MAIN_MOODS)),
    h('h3', {}, '🐾 새끼냥 (서브 에이전트)'),
    h('div', { class: 'card' },
      check('kitten.show', '서브 에이전트가 일하면 새끼냥 보이기'),
      check('kitten.bubbles', '새끼냥 말풍선'),
      check('kitten.anim', '새끼냥 애니메이션'),
      check('kitten.notify.subagentDone', '새끼냥 귀환 알림'),
      linesEditor('kitten', KITTEN_MOODS)),
    h('h3', {}, '연결'),
    h('div', { class: 'card' },
      h('div', { class: 'row', style: { padding: '4px 0' } }, h('span', { class: 'grow' }, '연결 방식'), modeSel),
      check('autoRepair', '연결이 빠지면 자동으로 다시 연결', '다른 프로그램이 settings.json 을 바꿔 붕어빵냥 훅만 사라졌을 때'),
      h('div', { class: 'row', style: { gap: '6px', marginTop: '6px', flexWrap: 'wrap' } },
        h('button', { class: 'btn small', onclick: () => api.dashAction('reset-pos') }, '위치 초기화'),
        h('button', { class: 'btn small', onclick: () => api.dashAction('open-data') }, '데이터 폴더 열기')),
      h('div', { class: 'muted', style: { marginTop: '6px' } }, `설정·친밀도·통계는 이 컴퓨터에만 저장됩니다. v${data.version}`)),
  )
  settingsBuilt = true
}

function syncSettings() {
  const s = { ...data.settings, openAtLogin: data.openAtLogin }
  for (const el of document.querySelectorAll('#tab-settings [data-path]')) {
    if (el === document.activeElement) continue
    const v = get(s, el.dataset.path)
    if (el.type === 'checkbox') el.checked = !!v
    else el.value = String(v)
  }
}

// ---------------------------------------------------------------- 공통
let tab = 'now'
function render() {
  if (!data) return
  renderConn(); renderSessions(); renderStats(); renderPet()
  if (!settingsBuilt) buildSettings()
  syncSettings()
}

for (const b of document.querySelectorAll('nav button')) {
  b.addEventListener('click', () => {
    tab = b.dataset.tab
    for (const x of document.querySelectorAll('nav button')) x.classList.toggle('on', x === b)
    for (const s of document.querySelectorAll('main section')) s.classList.toggle('on', s.id === 'tab-' + tab)
  })
}
let pinned = false
$('pin').addEventListener('click', () => { pinned = !pinned; $('pin').classList.toggle('on', pinned); api.dashPin(pinned) })
$('close').addEventListener('click', () => api.dashClose())
window.addEventListener('keydown', e => { if (e.key === 'Escape') api.dashClose() })

api.onDash(d => { data = d; render() })
api.dashData().then(d => { data = d; render() })
// 진행 중인 작업 시계만 1초마다 갱신 (전체를 다시 그리지 않음)
setInterval(() => {
  for (const el of document.querySelectorAll('[data-turn]')) el.textContent = '⏱ ' + clock(Date.now() - Number(el.dataset.turn))
}, 1000)
