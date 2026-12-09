const test = require('node:test')
const assert = require('node:assert/strict')
const { SessionTracker } = require('../lib/sessions')
const { normalize } = require('../lib/events')

function feed(t, ts, hook) { return t.handle(normalize({ session_id: 's1', cwd: '/w/proj', ...hook }, ts)) }
const kinds = fx => fx.map(f => f.type + (f.mood ? ':' + f.mood : f.kind ? ':' + f.kind : ''))

test('full turn: prompt → tool → done, with work time', () => {
  const t = new SessionTracker()
  feed(t, 0, { hook_event_name: 'SessionStart', source: 'startup', model: 'claude-opus-5-5' })
  assert.deepEqual(kinds(feed(t, 1000, { hook_event_name: 'UserPromptSubmit', prompt: 'hello' })), ['turnStart', 'stat', 'speak:working'])
  assert.equal(t.view(1000).mood, 'thinking')
  feed(t, 2000, { hook_event_name: 'PreToolUse', tool_name: 'Bash' })
  assert.equal(t.view(2000).mood, 'tool'); assert.equal(t.view(2000).tool, 'Bash')
  feed(t, 3000, { hook_event_name: 'PostToolUse', tool_name: 'Bash' })
  assert.equal(t.view(3000).mood, 'thinking')
  const fx = feed(t, 71_000, { hook_event_name: 'Stop' })
  const turn = fx.find(f => f.type === 'turn')
  assert.equal(turn.ms, 70_000); assert.equal(turn.ok, true)
  assert.ok(fx.some(f => f.type === 'notify' && f.kind === 'done'), 'long turn notifies')
  assert.equal(t.view(72_000).mood, 'done')
  assert.equal(t.view(72_000).sessions[0].model, 'claude-opus-5-5')
  t.tick(72_000 + 91_000)
  assert.equal(t.view(72_000 + 91_000).mood, 'idle')
})

test('git commit/push emits snack effects', () => {
  const t = new SessionTracker()
  const fx = feed(t, 0, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'git commit -m a && git push' } })
  assert.deepEqual(fx.filter(f => f.type === 'git').map(f => f.action), ['commit', 'push'])
})

test('angry words in prompt', () => {
  const t = new SessionTracker()
  assert.ok(kinds(feed(t, 0, { hook_event_name: 'UserPromptSubmit', prompt: '왜 에러나지' })).includes('speak:angry'))
})

test('permission request waits, outranks other sessions, never auto-decides', () => {
  const t = new SessionTracker()
  t.handle(normalize({ session_id: 'other', cwd: '/w/b', hook_event_name: 'PreToolUse', tool_name: 'Read' }, 0))
  const fx = feed(t, 10, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'rm -rf build' } })
  assert.ok(fx.some(f => f.type === 'notify' && f.kind === 'permission' && f.body === 'Bash: rm -rf build'))
  const v = t.view(20)
  assert.equal(v.mood, 'wait'); assert.equal(v.waiting, 1); assert.equal(v.focusId, 's1'); assert.equal(v.sessions.length, 2)
  // 같은 대기에 대한 Notification 은 중복 알림 안 함
  assert.ok(!feed(t, 30, { hook_event_name: 'Notification', notification_type: 'permission_prompt' }).some(f => f.type === 'notify'))
  // 승인되어 도구가 끝나면 풀림
  feed(t, 5000, { hook_event_name: 'PostToolUse', tool_name: 'Bash' })
  assert.equal(t.view(5000).sessions.find(s => s.id === 's1').state, 'thinking')
})

test('denied permission: next tool clears wait', () => {
  const t = new SessionTracker()
  feed(t, 0, { hook_event_name: 'PermissionRequest', tool_name: 'Bash' })
  feed(t, 500, { hook_event_name: 'PreToolUse', tool_name: 'Read' })
  assert.equal(t.view(600).mood, 'wait', 'parallel tool does not hide wait')
  feed(t, 4000, { hook_event_name: 'PreToolUse', tool_name: 'Read' })
  assert.equal(t.view(4000).mood, 'tool')
})

test('errors: tool failure and api failure', () => {
  const t = new SessionTracker()
  feed(t, 0, { hook_event_name: 'UserPromptSubmit', prompt: 'go' })
  let fx = feed(t, 100, { hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', error: 'Exit code 1' })
  assert.ok(kinds(fx).includes('notify:toolError'))
  assert.equal(t.view(200).mood, 'error')
  assert.equal(t.view(20_000).mood, 'thinking')
  assert.equal(feed(t, 300, { hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', is_interrupt: true }).length, 0)
  fx = feed(t, 400, { hook_event_name: 'StopFailure', error: 'rate_limit', last_assistant_message: 'API Error: Rate limit reached' })
  const n = fx.find(f => f.kind === 'apiError')
  assert.match(n.body, /사용량 한도/)
  assert.equal(fx.find(f => f.type === 'turn').ok, false)
  assert.equal(t.view(500).mood, 'apiError')
})

test('subagents become kittens and leave', () => {
  const t = new SessionTracker()
  feed(t, 0, { hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' })
  feed(t, 1, { hook_event_name: 'SubagentStart', agent_id: 'a2', agent_type: 'Plan' })
  assert.equal(t.view(2).kittens.length, 2)
  const fx = feed(t, 3, { hook_event_name: 'PreToolUse', agent_id: 'a1', tool_name: 'Grep' })
  assert.equal(fx.find(f => f.type === 'speak').mood, 'kittenTool')
  assert.equal(t.view(4).kittens.find(k => k.id === 'a1').tool, 'Grep')
  assert.notEqual(t.view(4).mood, 'tool', 'kitten tool does not change main state')
  feed(t, 5, { hook_event_name: 'SubagentStop', agent_id: 'a1', agent_type: 'Explore' })
  assert.deepEqual(t.view(6).kittens.map(k => k.id), ['a2'])
})

test('stale detection closes hung turns; session end removes', () => {
  const t = new SessionTracker()
  feed(t, 0, { hook_event_name: 'UserPromptSubmit', prompt: 'x' })
  feed(t, 1000, { hook_event_name: 'PreToolUse', tool_name: 'Bash' })
  assert.equal(t.tick(10 * 60_000).length, 0, 'long tool is fine')
  const fx = t.tick(25 * 60_000)
  assert.ok(fx.some(f => f.type === 'stale'))
  assert.equal(fx.find(f => f.type === 'turn').ms, 1000)
  assert.equal(t.view(25 * 60_000).mood, 'idle')
  feed(t, 26 * 60_000, { hook_event_name: 'SessionEnd', reason: 'prompt_input_exit' })
  assert.equal(t.view(0).sessions.length, 0)
})

test('remove (✕) drops the session and closes its turn', () => {
  const t = new SessionTracker()
  feed(t, 0, { hook_event_name: 'UserPromptSubmit', prompt: 'x' })
  feed(t, 5000, { hook_event_name: 'PreToolUse', tool_name: 'Bash' })
  const fx = t.remove('s1')
  assert.equal(fx.find(f => f.type === 'turn').ms, 5000)
  assert.equal(t.view(6000).sessions.length, 0)
  assert.deepEqual(t.remove('nope'), [])
  feed(t, 7000, { hook_event_name: 'Stop' })
  assert.equal(t.view(7000).sessions.length, 1, '새 소식이 오면 다시 나타남')
})

test('labels are unique across sessions with same folder', () => {
  const t = new SessionTracker()
  t.handle(normalize({ session_id: 'aaaa1111', cwd: 'C:\\code\\proj', hook_event_name: 'Stop' }, 0))
  t.handle(normalize({ session_id: 'bbbb2222', cwd: 'C:\\code\\proj', hook_event_name: 'Stop' }, 0))
  const labels = t.view(0).sessions.map(s => s.label).sort()
  assert.equal(new Set(labels).size, 2)
  assert.ok(labels.every(l => l.startsWith('proj')), labels.join())
})

test('compact resets context', () => {
  const t = new SessionTracker()
  feed(t, 0, { hook_event_name: 'SessionStart', source: 'resume', context_tokens: 150000 })
  assert.equal(t.view(0).sessions[0].ctxTokens, 150000)
  feed(t, 1, { hook_event_name: 'PreCompact', trigger: 'auto' })
  assert.equal(t.view(1).mood, 'compact')
  feed(t, 2, { hook_event_name: 'PostCompact', trigger: 'auto' })
  assert.equal(t.view(2).sessions[0].ctxTokens, null)
})
