// Claude Code 훅 입력(JSON) → 고양이가 이해하는 작은 이벤트로 정리
const path = require('path')

const str = (v, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '')

function toolCategory(name = '') {
  if (/^mcp__/.test(name)) return 'mcp'
  if (/^(Bash|PowerShell|BashOutput|KillShell|Monitor)$/.test(name)) return 'shell'
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) return 'edit'
  if (/^(Read|NotebookRead)$/.test(name)) return 'read'
  if (/^(Grep|Glob|LS|ToolSearch)$/.test(name)) return 'search'
  if (/^(WebFetch|WebSearch)$/.test(name)) return 'web'
  if (/^(Task|Agent)$/.test(name)) return 'agent'
  if (/^(TodoWrite|Task(Create|Update|Get|List|Stop))$/.test(name)) return 'todo'
  return 'etc'
}

// 승인 알림용 한 줄 요약 (명령어/파일 이름 정도만, 길면 자름)
function toolSummary(name, input) {
  if (!input || typeof input !== 'object') return name
  const pick = input.command ?? input.file_path ?? input.path ?? input.url ?? input.pattern ?? input.query ?? input.description
  const detail = typeof pick === 'string' ? pick.replace(/\s+/g, ' ').trim() : ''
  if (!detail) return name
  const base = /file_path|path/.test(Object.keys(input).join()) && typeof (input.file_path ?? input.path) === 'string'
    ? path.basename(detail) : detail
  return `${name}: ${base.length > 80 ? base.slice(0, 79) + '…' : base}`
}

// 성공한 셸 명령에 git commit / git push 가 들어 있는지 (예: "git add . && git commit -m x && git push")
function gitActions(command) {
  if (typeof command !== 'string' || !/\bgit\b/.test(command) || /--dry-run/.test(command)) return []
  const found = new Set()
  for (const seg of command.split(/&&|\|\||[;|\n]/)) {
    const m = /^\s*(?:\(\s*)?git((?:\s+-[a-zA-Z-]+(?:[= ](?!commit\b|push\b)[^\s-][^\s]*)?)*)\s+(commit|push)\b/.exec(seg)
    if (m) found.add(m[2])
  }
  return [...found]
}

function normalize(hook, now = Date.now()) {
  if (!hook || typeof hook !== 'object') return null
  const name = str(hook.hook_event_name, 40)
  const base = {
    name,
    ts: now,
    sessionId: str(hook.session_id, 100) || 'unknown',
    cwd: str(hook.cwd, 1000),
    transcriptPath: str(hook.transcript_path, 1000),
    agentId: str(hook.agent_id, 100),
    agentType: str(hook.agent_type, 80),
    permissionMode: str(hook.permission_mode, 40),
  }
  switch (name) {
    case 'SessionStart':
      return { ...base, kind: 'sessionStart', source: str(hook.source, 20), model: str(hook.model, 100),
        contextTokens: Number.isFinite(hook.context_tokens) ? hook.context_tokens : null }
    case 'SessionEnd': return { ...base, kind: 'sessionEnd', reason: str(hook.reason, 40) }
    case 'UserPromptSubmit': return { ...base, kind: 'prompt', text: str(hook.prompt, 2000) }
    case 'PreToolUse':
    case 'PostToolUse':
    case 'PostToolUseFailure':
    case 'PermissionRequest': {
      const tool = str(hook.tool_name, 100)
      const kind = { PreToolUse: 'toolStart', PostToolUse: 'toolEnd', PostToolUseFailure: 'toolFail', PermissionRequest: 'permission' }[name]
      const git = kind === 'toolEnd' && /^(Bash|PowerShell)$/.test(tool) ? gitActions(hook.tool_input?.command) : []
      return { ...base, kind, tool, toolCat: toolCategory(tool), summary: toolSummary(tool, hook.tool_input), git,
        error: str(hook.error, 300), isInterrupt: hook.is_interrupt === true }
    }
    case 'Notification':
      return { ...base, kind: 'notification', notificationType: str(hook.notification_type, 60),
        message: str(hook.message, 300), title: str(hook.title, 120) }
    case 'Stop': return { ...base, kind: 'stop' }
    case 'StopFailure':
      return { ...base, kind: 'stopFail', error: str(hook.error, 60) || 'unknown',
        message: str(hook.last_assistant_message, 300) || str(hook.error_details, 300) }
    case 'SubagentStart': return { ...base, kind: 'subagentStart' }
    case 'SubagentStop': return { ...base, kind: 'subagentStop' }
    case 'PreCompact': return { ...base, kind: 'compactStart', trigger: str(hook.trigger, 20) }
    case 'PostCompact': return { ...base, kind: 'compactEnd', trigger: str(hook.trigger, 20) }
    default: return null
  }
}

module.exports = { normalize, toolCategory, toolSummary, gitActions }
