const test = require('node:test')
const assert = require('node:assert/strict')
const hc = require('../lib/hooks-config')

const userHooks = {
  model: 'opus',
  statusLine: { type: 'command', command: 'my-status.sh' },
  hooks: {
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'guard.sh' }] }],
    Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }],
    PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'prettier' }] }],
  },
}
// V1 이 넣던 방식
const v1 = JSON.parse(JSON.stringify(userHooks))
for (const ev of ['UserPromptSubmit', 'PreToolUse', 'Notification', 'Stop']) {
  const h = { type: 'command', command: 'curl.exe -s -m 2 --data-binary "@-" http://127.0.0.1:41595/hook', timeout: 5 }
  v1.hooks[ev] = [...(v1.hooks[ev] || []), ev === 'PreToolUse' ? { matcher: '*', hooks: [h] } : { hooks: [h] }]
}

test('install keeps user hooks and other settings intact', () => {
  const out = hc.install(userHooks, { platform: 'win32' })
  assert.equal(out.model, 'opus')
  assert.deepEqual(out.statusLine, userHooks.statusLine)
  assert.deepEqual(out.hooks.PreToolUse[0], userHooks.hooks.PreToolUse[0])
  assert.deepEqual(out.hooks.Stop[0], userHooks.hooks.Stop[0])
  for (const ev of hc.HOOK_EVENTS) assert.equal(out.hooks[ev].filter(g => g.hooks.some(hc.isOurHandler)).length, 1, ev)
  assert.equal(hc.status(out, { platform: 'win32' }), 'connected')
  // 입력 객체는 바뀌지 않음
  assert.equal(userHooks.hooks.SessionStart, undefined)
})

test('SessionStart uses async command (http not supported there), others http', () => {
  const out = hc.install({}, { platform: 'win32' })
  const ss = out.hooks.SessionStart[0].hooks[0]
  assert.equal(ss.type, 'command'); assert.equal(ss.async, true); assert.match(ss.command, /^curl\.exe .*-o NUL/)
  const ptu = out.hooks.PreToolUse[0]
  assert.equal(ptu.matcher, '*'); assert.equal(ptu.hooks[0].type, 'http'); assert.equal(ptu.hooks[0].url, hc.HOOK_URL)
  assert.equal(out.hooks.Stop[0].matcher, undefined)
})

test('install is idempotent and migrates V1 curl hooks', () => {
  const once = hc.install(v1, { platform: 'win32' })
  const twice = hc.install(once, { platform: 'win32' })
  assert.deepEqual(once, twice)
  assert.equal(hc.status(v1, { platform: 'win32' }), 'outdated')
  assert.equal(hc.status(twice, { platform: 'win32' }), 'connected')
  const all = JSON.stringify(twice)
  assert.ok(!all.includes('curl.exe -s -m 2 --data-binary'), 'V1 command removed')
})

test('uninstall restores exactly the user settings', () => {
  assert.deepEqual(hc.uninstall(hc.install(userHooks)), userHooks)
  assert.deepEqual(hc.uninstall(v1), userHooks)
  assert.deepEqual(hc.uninstall(hc.install({})), {})
})

test('shared group: only our handler is removed', () => {
  const mixed = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'mine' }, { type: 'http', url: hc.HOOK_URL }] }] } }
  assert.deepEqual(hc.uninstall(mixed), { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'mine' }] }] } })
})

test('command mode uses async curl everywhere', () => {
  const out = hc.install({}, { mode: 'command', platform: 'linux' })
  for (const ev of hc.HOOK_EVENTS) {
    const h = out.hooks[ev][0].hooks[0]
    assert.equal(h.type, 'command'); assert.equal(h.async, true); assert.match(h.command, /^curl -s .*\/dev\/null/)
  }
  assert.equal(hc.status(out, { mode: 'http', platform: 'linux' }), 'outdated')
})

test('refuses weird hooks shape', () => {
  assert.throws(() => hc.install({ hooks: [] }))
})
