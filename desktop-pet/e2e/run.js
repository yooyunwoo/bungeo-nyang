// 실제 Electron 앱을 띄워서 훅 이벤트를 보내고 화면/파일을 확인하는 통합 테스트.
// 진짜 ~/.claude 를 건드리지 않도록 임시 HOME 을 쓴다.  실행: xvfb-run -a node e2e/run.js
const { _electron: electron } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')

const ROOT = path.join(__dirname, '..')
const SHOTS = process.env.SHOTS_DIR || path.join(os.tmpdir(), 'bungeo-shots')
fs.mkdirSync(SHOTS, { recursive: true })
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bn-home-'))
const claudeDir = path.join(home, '.claude')
const settingsFile = path.join(claudeDir, 'settings.json')
fs.mkdirSync(claudeDir, { recursive: true })

// 사용자가 원래 갖고 있던 설정 + V1 붕어빵냥 훅
const userSettings = {
  model: 'opus',
  statusLine: { type: 'command', command: 'my-status.sh' },
  hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'guard.sh' }] }] },
}
const v1 = JSON.parse(JSON.stringify(userSettings))
for (const ev of ['UserPromptSubmit', 'PreToolUse', 'Notification', 'Stop']) {
  const hk = { type: 'command', command: 'curl.exe -s -m 2 --data-binary "@-" http://127.0.0.1:41595/hook', timeout: 5 }
  v1.hooks[ev] = [...(v1.hooks[ev] || []), ev === 'PreToolUse' ? { matcher: '*', hooks: [hk] } : { hooks: [hk] }]
}
fs.writeFileSync(settingsFile, JSON.stringify(v1, null, 2))

const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), BUNGEO_TEST: '1' }
const wait = ms => new Promise(r => setTimeout(r, ms))
let passed = 0
async function step(name, fn) {
  try { await fn(); passed++; console.log('PASS', name) } catch (err) { console.log('FAIL', name, '\n  ', err.message); process.exitCode = 1 }
}

function post(body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body)
    const r = http.request({ host: '127.0.0.1', port: 41595, method: 'POST', path: '/hook', headers: { 'content-type': 'application/json', ...headers } }, res => {
      let out = ''; res.on('data', c => (out += c)); res.on('end', () => resolve({ status: res.statusCode, body: out }))
    })
    r.on('error', reject); r.end(data)
  })
}
const S1 = { session_id: 'sess-aaaa-1111', cwd: '/work/bungeo', transcript_path: path.join(home, 't1.jsonl') }
const S2 = { session_id: 'sess-bbbb-2222', cwd: '/work/other-proj', transcript_path: path.join(home, 't2.jsonl') }
const hook = (s, name, extra = {}) => post({ ...s, hook_event_name: name, permission_mode: 'default', ...extra })

async function launch() {
  const app = await electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], env })
  // 대화 상자는 자동으로 "예", 알림은 기록만
  await app.evaluate(({ dialog, Notification }) => {
    dialog.showMessageBox = async () => ({ response: 0 })
    dialog.showErrorBox = (t, m) => { (global.__errors ||= []).push(m) }
    global.__notes = []
    Notification.prototype.show = function () { global.__notes.push({ title: this.title, body: this.body }) }
    Notification.isSupported = () => true
  })
  const pet = await app.firstWindow()
  await pet.waitForSelector('#text')
  return { app, pet }
}
const notes = app => app.evaluate(() => global.__notes)
const bounds = app => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('index.html')).getBounds())
const stageClass = pet => pet.$eval('#stage', el => el.className)
async function until(fn, ms = 4000, label = 'condition') {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) { try { last = await fn(); if (last) return last } catch (e) { last = e } await wait(100) }
  throw new Error(`timeout: ${label} (${last})`)
}
async function shot(pet, name) {
  await pet.screenshot({ path: path.join(SHOTS, name + '.png') })
}

;(async () => {
  let { app, pet } = await launch()

  await step('V1 훅을 V2 로 업데이트 (사용자 훅/설정 보존, 백업 생성)', async () => {
    const s = await until(() => { const j = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); return j.hooks.SubagentStart ? j : null }, 5000, 'migration')
    assert.equal(s.model, 'opus')
    assert.deepEqual(s.statusLine, userSettings.statusLine)
    assert.deepEqual(s.hooks.PreToolUse[0], userSettings.hooks.PreToolUse[0])
    assert.ok(!JSON.stringify(s).includes('--data-binary "@-" http://127.0.0.1:41595/hook"'), 'V1 curl 제거')
    assert.equal(s.hooks.PermissionRequest[0].hooks[0].type, 'http')
    assert.equal(s.hooks.SessionStart[0].hooks[0].async, true)
    assert.ok(fs.existsSync(settingsFile + '.bungeo-backup'))
  })

  await step('기본 상태: 말풍선 + 고양이 원본 이미지', async () => {
    assert.ok((await pet.textContent('#text')).length > 3)
    assert.equal(await pet.getAttribute('#cat', 'src'), 'cat.png')
    assert.match(await stageClass(pet), /m-idle/)
    await shot(pet, '01-idle')
  })

  await step('서버: 빈 204 응답 / 브라우저 요청 거절', async () => {
    const r = await hook(S1, 'SessionStart', { source: 'startup', model: 'claude-opus-5-5' })
    assert.equal(r.status, 204); assert.equal(r.body, '')
    assert.equal((await post({ hook_event_name: 'Stop' }, { origin: 'https://evil.example' })).status, 403)
  })

  await step('작업 중 → 도구 → 승인 대기 상태 애니메이션', async () => {
    await hook(S1, 'UserPromptSubmit', { prompt: '리팩터링 해줘' })
    await until(async () => /m-thinking/.test(await stageClass(pet)), 3000, 'thinking')
    await hook(S1, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_use_id: 't1' })
    await until(async () => /m-tool/.test(await stageClass(pet)), 3000, 'tool')
    assert.equal(await pet.textContent('#badge'), '⌨️')
    await shot(pet, '02-tool')
    await hook(S1, 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'rm -rf build' } })
    await until(async () => /m-wait/.test(await stageClass(pet)), 3000, 'wait')
    assert.match(await pet.$eval('#bubble', el => el.className), /alert/)
    await shot(pet, '03-wait')
  })

  await step('승인 요청 알림 (자동 승인 없음: 응답 본문 비어 있음)', async () => {
    const n = await until(async () => (await notes(app)).find(x => /승인/.test(x.title)), 3000, 'notify')
    assert.match(n.body, /Bash: rm -rf build/)
  })

  await step('transcript 로 모델/컨텍스트 표시', async () => {
    fs.writeFileSync(S1.transcript_path, JSON.stringify({ type: 'assistant', message: { model: 'claude-opus-5-5', usage: { input_tokens: 2000, cache_read_input_tokens: 40000, cache_creation_input_tokens: 0, output_tokens: 10 } } }) + '\n')
    await hook(S1, 'PostToolUse', { tool_name: 'Bash', tool_response: {} })
    await until(async () => (await pet.textContent('#hudPct')) === '21%', 6000, 'ctx 21%')
    assert.equal(await pet.textContent('#hudModel'), 'Opus 5.5')
    assert.match(await stageClass(pet), /m-thinking/)
  })

  await step('서브 에이전트 → 새끼냥 등장/퇴장', async () => {
    await hook(S1, 'SubagentStart', { agent_id: 'ag1', agent_type: 'Explore' })
    await hook(S1, 'SubagentStart', { agent_id: 'ag2', agent_type: 'Plan' })
    await until(async () => (await pet.$$('.kitten:not(.leaving)')).length === 2, 3000, '2 kittens')
    assert.equal(await pet.getAttribute('.kitten img', 'src'), 'kitten.png')
    await hook(S1, 'PreToolUse', { agent_id: 'ag1', agent_type: 'Explore', tool_name: 'Grep', tool_input: { pattern: 'x' } })
    await until(async () => (await pet.$$('.kitten.busy')).length === 1, 3000, 'busy kitten')
    await wait(500)
    await shot(pet, '04-kittens')
    await hook(S1, 'SubagentStop', { agent_id: 'ag1', agent_type: 'Explore' })
    await until(async () => (await pet.$$('.kitten')).length === 1, 3000, 'kitten left')
  })

  await step('여러 세션 동시 감지 + 세션 이름 표시', async () => {
    await hook(S2, 'SessionStart', { source: 'startup', model: 'claude-sonnet-5-5' })
    await hook(S2, 'UserPromptSubmit', { prompt: '테스트' })
    await until(async () => (await pet.textContent('#hudMore')).includes('2세션'), 3000, '2 sessions')
    await until(async () => /\[(other-proj|bungeo)\]/.test(await pet.textContent('#tag')), 3000, 'label tag')
  })

  await step('완료 → 통계/친밀도, 오류 알림', async () => {
    await hook(S1, 'SubagentStop', { agent_id: 'ag2', agent_type: 'Plan' })
    await hook(S1, 'Stop', {})
    await hook(S2, 'StopFailure', { error: 'rate_limit', last_assistant_message: 'API Error: Rate limit reached' })
    const n = await until(async () => (await notes(app)).find(x => /오류/.test(x.title)), 3000, 'api error notify')
    assert.match(n.body, /사용량 한도/)
    await until(async () => /m-apiError/.test(await stageClass(pet)), 3000, 'apiError mood')
    await shot(pet, '05-api-error')
    await wait(8500)
    await until(async () => /m-done/.test(await stageClass(pet)), 3000, 'done mood')
    await shot(pet, '06-done')
  })

  let dash
  await step('더블클릭 → 미니 대시보드', async () => {
    const box = await pet.$eval('#cat', el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
    const wins = app.waitForEvent('window')
    await pet.mouse.click(box.x, box.y)
    await wait(120)
    await pet.mouse.click(box.x, box.y)
    dash = await wins
    await dash.waitForSelector('#sessions .card')
    assert.equal((await dash.$$('#sessions .card')).length, 2)
    await dash.click('nav button[data-tab=stats]')
    const today = await dash.$$eval('#tab-stats .grid:first-of-type .stat b', els => els.map(e => e.textContent))
    assert.equal(today[1], '1', '완료 1회')
    assert.equal(today[2], '2', '요청 2회')
    await dash.screenshot({ path: path.join(SHOTS, '07-dash-stats.png') })
    await dash.click('nav button[data-tab=now]')
    await dash.screenshot({ path: path.join(SHOTS, '08-dash-now.png') })
  })

  await step('git commit + push 성공 → 간식 2개, 실패한 push 는 안 셈', async () => {
    await dash.click('nav button[data-tab=pet]')
    const count = async () => Number(/\((\d+)\/9\)/.exec(await dash.textContent('#tab-pet'))[1])
    const before = await count()
    await hook(S1, 'PostToolUse', { tool_name: 'Bash', tool_input: { command: 'git add . && git commit -m "feat" && git push' }, tool_response: {} })
    await until(async () => (await count()) === before + 2, 3000, 'snacks +2')
    await hook(S1, 'PostToolUseFailure', { tool_name: 'Bash', tool_input: { command: 'git push' }, error: 'rejected' })
    await wait(600)
    assert.equal(await count(), before + 2)
    assert.equal((await dash.$$('#tab-pet .card.muted')).length, 0, '설명 카드 없음')
  })

  await step('간식 주기 / 쓰다듬기 → 친밀도', async () => {
    await dash.click('nav button[data-tab=pet]')
    await dash.click('#tab-pet button:nth-of-type(2)')
    await until(async () => /친밀도 (5|6)/.test(await dash.textContent('#tab-pet')), 3000, 'affection after snack')
    // 고양이 위에서 좌우로 문지르기
    const box = await pet.$eval('#cat', el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
    for (let i = 0; i < 6; i++) { await pet.mouse.move(box.x + (i % 2 ? 30 : -30), box.y, { steps: 3 }); await wait(40) }
    await until(async () => /m-|purr/.test(await stageClass(pet)) && /친밀도 (6|7)/.test(await dash.textContent('#tab-pet')), 3000, 'pet gain')
    await dash.screenshot({ path: path.join(SHOTS, '09-dash-pet.png') })
  })

  await step('설정: 표시줄 끄기/켜기, 내 대사 편집기 없음', async () => {
    await dash.click('nav button[data-tab=settings]')
    await dash.click('input[data-path=showHud]')
    await until(async () => /hidden/.test(await pet.$eval('#hud', el => el.className)), 3000, 'hud hidden')
    await dash.click('input[data-path=showHud]')
    assert.equal((await dash.$$('#tab-settings textarea')).length, 0)
    await dash.screenshot({ path: path.join(SHOTS, '10-dash-settings.png'), fullPage: true })
  })

  await step('크기 조절 (Ctrl+휠) – 아래 가운데 기준 유지', async () => {
    const b0 = await bounds(app)
    const box = await pet.$eval('#cat', el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
    await pet.mouse.move(box.x, box.y)
    await pet.keyboard.down('Control'); await pet.mouse.wheel(0, -100); await pet.keyboard.up('Control')
    const b1 = await until(async () => { const b = await bounds(app); return b.width > b0.width ? b : null }, 3000, 'bigger')
    assert.equal(b1.width, Math.round(340 * 1.1))
    assert.ok(Math.abs((b1.y + b1.height) - (b0.y + b0.height)) <= 1, 'bottom anchored')
    assert.ok(Math.abs((b1.x + b1.width / 2) - (b0.x + b0.width / 2)) <= 1, 'center anchored')
  })

  await step('연결 끊김 감지 → 자동 재연결 (사용자 훅 보존)', async () => {
    // 다른 프로그램이 설정을 덮어써서 붕어빵냥 훅만 사라진 상황
    fs.writeFileSync(settingsFile, JSON.stringify(userSettings, null, 2))
    const s = await until(() => { const j = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); return j.hooks.Stop ? j : null }, 25000, 'auto repair')
    assert.deepEqual(s.hooks.PreToolUse[0], userSettings.hooks.PreToolUse[0])
    assert.equal(s.hooks.Stop.length, 1)
  })

  await step('대시보드 ✕ 버튼 → 세션 지우기', async () => {
    await hook({ session_id: 'test1', cwd: 'C:\\test' }, 'UserPromptSubmit', { prompt: 'hi' })
    await until(async () => (await dash.$$('#sessions .card')).length === 3, 3000, 'test session shown')
    await dash.click('nav button[data-tab=now]')
    await dash.screenshot({ path: path.join(SHOTS, '11-dash-x.png') })
    await dash.locator('#sessions .card', { has: dash.locator('.title', { hasText: /^test$/ }) }).locator('button.x').click({ timeout: 5000 })
    await until(async () => (await dash.$$('#sessions .card')).length === 2, 3000, 'test session removed')
    assert.ok(!(await dash.textContent('#sessions')).includes('test'))
  })

  await step('세션 종료 → 목록에서 제거', async () => {
    await hook(S2, 'SessionEnd', { reason: 'prompt_input_exit' })
    await until(async () => (await dash.$$('#sessions .card')).length === 1, 3000, 'one session')
  })

  await step('연결 끊기 → 원래 설정 그대로 복원', async () => {
    await dash.click('nav button[data-tab=now]')
    await dash.click('#conn button')
    await until(() => !JSON.parse(fs.readFileSync(settingsFile, 'utf8')).hooks.Stop, 3000, 'removed')
    assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')), userSettings)
  })

  const before = await bounds(app)
  await app.close()

  await step('재시작 후 위치/크기/친밀도/통계/대사 유지', async () => {
    ;({ app, pet } = await launch())
    const b = await bounds(app)
    assert.deepEqual(b, before)
    const dataDir = path.join(home, '.config', 'BungeoNyang')
    const petData = JSON.parse(fs.readFileSync(path.join(dataDir, 'pet.json'), 'utf8'))
    assert.ok(petData.affection >= 5)
    const st = JSON.parse(fs.readFileSync(path.join(dataDir, 'stats.json'), 'utf8'))
    assert.equal(st.totals.completions, 1)
    assert.ok(st.totals.workMs > 0)
    const set = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'))
    assert.equal(set.main.customLines, undefined)
    assert.equal(set.scale, 1.1)
  })

  await step('잘못된 settings.json 은 건드리지 않음', async () => {
    fs.writeFileSync(settingsFile, '{ "hooks": { // 주석 있는 JSON')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('noop'))
    const wins = app.waitForEvent('window')
    await app.evaluate(({ app: a }) => a.emit('second-instance'))
    dash = await wins
    await dash.waitForSelector('#conn .title')
    assert.match(await dash.textContent('#conn'), /읽지 못했습니다/)
    assert.equal(fs.readFileSync(settingsFile, 'utf8'), '{ "hooks": { // 주석 있는 JSON')
  })

  await step('산책: 창이 목표 위치까지 걸어가고 방향 전환', async () => {
    const b0 = await bounds(app)
    await app.evaluate((_e, x) => global.__bungeo.startWalk(x), b0.x - 120)
    await until(async () => /walking/.test(await stageClass(pet)), 2000, 'walking class')
    await until(async () => (await bounds(app)).x === b0.x - 120, 5000, 'arrived')
    await until(async () => !/walking/.test(await stageClass(pet)), 2000, 'stopped')
  })

  await step('애니메이션 끄기 / 저전력 / 조용 모드', async () => {
    const d = dash
    await d.click('nav button[data-tab=settings]')
    await d.click('input[data-path="main.anim"]')
    await until(async () => /still/.test(await stageClass(pet)), 3000, 'still')
    await d.click('input[data-path="main.anim"]')
    await d.click('input[data-path=lowPower]')
    await until(async () => /low/.test(await stageClass(pet)), 3000, 'low')
    await d.selectOption('select[data-path="main.talk"]', '0')
    await wait(300)
    const before = await pet.textContent('#text')
    await hook(S1, 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: '/a/b.js' } })
    await until(async () => /m-tool/.test(await stageClass(pet)), 3000, 'tool')
    assert.equal(await pet.textContent('#text'), before, '조용 모드에선 도구 대사 생략')
    await hook(S1, 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'ls' } })
    await until(async () => (await pet.textContent('#text')) !== before, 3000, '중요한 대사는 나옴')
    await hook(S1, 'Stop', {})
  })

  await step('가만히 있을 때 CPU 사용량', async () => {
    await dash.evaluate(() => window.nyang.dashClose())
    await app.evaluate(({ app: a }) => a.getAppMetrics())
    await wait(5000)
    const m = await app.evaluate(({ app: a }) => a.getAppMetrics().map(x => ({ type: x.type, cpu: x.cpu.percentCPUUsage })))
    const total = m.reduce((n, x) => n + x.cpu, 0)
    console.log('   idle CPU % (all processes, low-power on):', total.toFixed(2), JSON.stringify(m))
    assert.ok(total < 5, 'idle CPU < 5%')
  })

  const mem = await app.evaluate(async ({ app: a }) => a.getAppMetrics().map(m => ({ type: m.type, kb: m.memory.workingSetSize, cpu: m.cpu.percentCPUUsage })))
  console.log('metrics', JSON.stringify(mem))
  await app.close()
  console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}  (screenshots: ${SHOTS})`)
})().catch(err => { console.error(err); process.exit(1) })
