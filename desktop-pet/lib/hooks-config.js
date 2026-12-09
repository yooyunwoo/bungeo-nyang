// Claude Code 의 ~/.claude/settings.json 에 붕어빵냥 훅을 "추가/제거"만 한다.
// 사용자가 원래 갖고 있던 훅이나 다른 설정은 절대 건드리지 않는다.
// (같은 그룹 안에 남의 훅이 섞여 있어도 우리 핸들러만 골라서 뺀다)

const PORT = 41595
const HOST = `127.0.0.1:${PORT}`
const HOOK_URL = `http://${HOST}/hook`

// 고양이가 듣는 이벤트. SessionStart 는 공식 문서상 http 훅을 지원하지 않아 command(async) 로 넣는다.
const HOOK_EVENTS = [
  'SessionStart', 'SessionEnd', 'UserPromptSubmit',
  'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest',
  'Notification', 'Stop', 'StopFailure',
  'SubagentStart', 'SubagentStop', 'PreCompact', 'PostCompact',
]
const COMMAND_ONLY = new Set(['SessionStart'])
const MATCHER_EVENTS = new Set(['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest'])

// 응답을 기다리지 않는 async 훅. 출력은 비어 있어야 한다(UserPromptSubmit/SessionStart 의 stdout 은 Claude 에게 들어가므로).
function curlCommand(platform = process.platform) {
  const curl = platform === 'win32' ? 'curl.exe' : 'curl'
  // "@-" 는 PowerShell 에서도 깨지지 않게 따옴표로. -o 로 응답 본문도 버린다.
  const devnull = platform === 'win32' ? 'NUL' : '/dev/null'
  return `${curl} -s -m 2 -o ${devnull} --data-binary "@-" ${HOOK_URL}`
}

function handlerFor(event, mode = 'http', platform = process.platform) {
  if (mode === 'command' || COMMAND_ONLY.has(event)) {
    return { type: 'command', command: curlCommand(platform), async: true, timeout: 5 }
  }
  // 우리 서버는 즉시 빈 204 를 돌려준다 → "아무 결정도 하지 않음". 꺼져 있으면 연결 실패 = non-blocking.
  return { type: 'http', url: HOOK_URL, timeout: 3 }
}

const isOurHandler = h => !!h && (String(h.command || '').includes(HOST) || String(h.url || '').includes(HOST))

function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)) }

// 모든 이벤트에서 우리 핸들러만 제거. 비게 된 그룹/이벤트/hooks 는 정리.
function stripOurs(hooks) {
  const out = {}
  for (const [ev, groups] of Object.entries(hooks || {})) {
    if (!Array.isArray(groups)) { out[ev] = groups; continue }
    const kept = []
    for (const g of groups) {
      if (!g || !Array.isArray(g.hooks)) { kept.push(g); continue }
      const handlers = g.hooks.filter(h => !isOurHandler(h))
      if (handlers.length === g.hooks.length) kept.push(g)
      else if (handlers.length > 0) kept.push({ ...g, hooks: handlers })
    }
    if (kept.length) out[ev] = kept
  }
  return out
}

function install(settings, { mode = 'http', platform = process.platform } = {}) {
  const s = clone(settings) || {}
  if (s.hooks !== undefined && (typeof s.hooks !== 'object' || Array.isArray(s.hooks))) {
    throw new Error('settings.json 의 "hooks" 형식이 예상과 달라서 건드리지 않았습니다.')
  }
  const hooks = stripOurs(s.hooks)
  for (const ev of HOOK_EVENTS) {
    const group = { hooks: [handlerFor(ev, mode, platform)] }
    if (MATCHER_EVENTS.has(ev)) group.matcher = '*'
    hooks[ev] = [...(hooks[ev] || []), group]
  }
  s.hooks = hooks
  return s
}

function uninstall(settings) {
  const s = clone(settings) || {}
  if (!s.hooks || typeof s.hooks !== 'object') return s
  const hooks = stripOurs(s.hooks)
  if (Object.keys(hooks).length) s.hooks = hooks
  else delete s.hooks
  return s
}

// none: 하나도 없음 / connected: 지금 모드 그대로 전부 있음 / outdated: 일부만 있거나 V1(curl 4개) 방식
function status(settings, { mode = 'http', platform = process.platform } = {}) {
  const hooks = settings?.hooks || {}
  let found = 0, exact = 0
  for (const groups of Object.values(hooks)) {
    if (!Array.isArray(groups)) continue
    for (const g of groups) for (const h of g?.hooks || []) if (isOurHandler(h)) found++
  }
  for (const ev of HOOK_EVENTS) {
    const want = JSON.stringify(handlerFor(ev, mode, platform))
    if ((hooks[ev] || []).some(g => (g?.hooks || []).some(h => isOurHandler(h) && JSON.stringify(h) === want))) exact++
  }
  if (found === 0) return 'none'
  if (exact === HOOK_EVENTS.length && found === HOOK_EVENTS.length) return 'connected'
  return 'outdated'
}

module.exports = { PORT, HOST, HOOK_URL, HOOK_EVENTS, handlerFor, curlCommand, isOurHandler, install, uninstall, status }
