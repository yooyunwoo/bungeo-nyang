const test = require('node:test')
const assert = require('node:assert/strict')
const { normalize, toolCategory, toolSummary } = require('../lib/events')

test('normalize common fields and kinds', () => {
  const e = normalize({ hook_event_name: 'PreToolUse', session_id: 's1', cwd: '/a/b', tool_name: 'Bash', tool_input: { command: 'npm   test' } }, 5)
  assert.equal(e.kind, 'toolStart'); assert.equal(e.toolCat, 'shell'); assert.equal(e.summary, 'Bash: npm test'); assert.equal(e.ts, 5)
  assert.equal(normalize({ hook_event_name: 'Unknown' }), null)
  assert.equal(normalize(null), null)
  assert.equal(normalize({ hook_event_name: 'StopFailure', error: 'rate_limit' }).kind, 'stopFail')
  assert.equal(normalize({ hook_event_name: 'SubagentStart', agent_id: 'a', agent_type: 'Explore' }).agentType, 'Explore')
  assert.equal(normalize({ hook_event_name: 'SessionStart', model: 'claude-opus-5-5', source: 'startup' }).model, 'claude-opus-5-5')
})

test('tool categories and summary', () => {
  assert.equal(toolCategory('mcp__github__x'), 'mcp')
  assert.equal(toolCategory('Edit'), 'edit')
  assert.equal(toolCategory('WebFetch'), 'web')
  assert.equal(toolCategory('Agent'), 'agent')
  assert.equal(toolCategory('Whatever'), 'etc')
  assert.equal(toolSummary('Edit', { file_path: 'C:\\x\\y\\main.js'.replace(/\\/g, '/') }), 'Edit: main.js')
  assert.ok(toolSummary('Bash', { command: 'x'.repeat(200) }).length <= 87)
})

test('git commit / push detection from successful shell commands', () => {
  const { gitActions } = require('../lib/events')
  assert.deepEqual(gitActions('git add . && git commit -m "a" && git push origin main'), ['commit', 'push'])
  assert.deepEqual(gitActions('git -C /repo push'), ['push'])
  assert.deepEqual(gitActions('git commit -n -m wip'), ['commit'])
  assert.deepEqual(gitActions('git status'), [])
  assert.deepEqual(gitActions('echo "git commit"'), [])
  assert.deepEqual(gitActions('git push --dry-run'), [])
  const ok = normalize({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'git commit -m x' } })
  assert.deepEqual(ok.git, ['commit'])
  // 실패한 명령(PostToolUseFailure)이나 Bash 가 아닌 도구는 세지 않음
  assert.deepEqual(normalize({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'git push' } }).git, [])
  assert.deepEqual(normalize({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { command: 'git push' } }).git, [])
})

test('non-string fields are ignored safely', () => {
  const e = normalize({ hook_event_name: 'UserPromptSubmit', prompt: { evil: 1 }, session_id: 7 })
  assert.equal(e.text, ''); assert.equal(e.sessionId, 'unknown')
})
