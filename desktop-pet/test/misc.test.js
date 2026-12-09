const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const stats = require('../lib/stats')
const aff = require('../lib/affection')
const { JsonStore, deepMerge } = require('../lib/store')
const tr = require('../lib/transcript')
const { coversMonitor, createFullscreenWatcher } = require('../lib/fullscreen')

test('stats: add, split work across midnight, last 7 days, streak', () => {
  const st = stats.normalizeStats(null)
  const d = new Date(2026, 11, 9, 23, 50).getTime()
  stats.addWork(st, d, d + 20 * 60_000)
  assert.equal(st.days['2026-12-09'].workMs, 10 * 60_000)
  assert.equal(st.days['2026-12-10'].workMs, 10 * 60_000)
  stats.add(st, 'completions', 1, d)
  stats.add(st, 'completions', 1, d + 20 * 60_000)
  stats.add(st, 'nope', 1, d)
  assert.equal(st.totals.completions, 2)
  const week = stats.lastDays(st, 7, d + 20 * 60_000)
  assert.equal(week.length, 7); assert.equal(week[6].day, '2026-12-10')
  assert.equal(stats.streak(st, d + 20 * 60_000), 2)
  st.days['2020-01-01'] = stats.empty()
  stats.prune(st, d); assert.ok(!st.days['2020-01-01'])
})

test('affection: pet cooldown, snacks, completion, levels', () => {
  let now = new Date(2026, 11, 9, 10).getTime()
  let p = aff.normalizePet(null, now)
  let r = aff.apply(p, 'pet', now); assert.equal(r.gained, 1); p = r.pet
  r = aff.apply(p, 'pet', now + 1000); assert.equal(r.gained, 0); assert.equal(r.reason, 'cooldown')
  const s0 = p.snacks
  r = aff.apply(p, 'snack', now); assert.equal(r.gained, 4); assert.equal(r.pet.snacks, s0 - 1); p = r.pet
  while (p.snacks > 0) p = aff.apply(p, 'snack', now).pet
  r = aff.apply(p, 'snack', now); assert.equal(r.reason, 'noSnack')
  r = aff.apply(p, 'completion', now); assert.equal(r.pet.snacks, 0, '작업 완료로는 간식 안 생김'); assert.equal(r.gained, 1); p = r.pet
  r = aff.apply(p, 'git', now); assert.equal(r.pet.snacks, 1, 'git commit/push 로 간식'); p = r.pet
  // 다음 날 간식 충전
  p = aff.apply(p, 'pet', now + 86400_000).pet
  assert.equal(p.snacks, 1 + aff.RULES.dailySnacks)
  // 최대 보관 수
  const full = { ...p, snacks: aff.RULES.snackMax }
  assert.equal(aff.apply(full, 'git', now + 86400_000).reason, 'snackFull')
  assert.equal(aff.levelOf(0).level, 1)
  assert.equal(aff.levelOf(20).level, 2)
  assert.equal(aff.levelOf(99999).max, true)
  const up = aff.apply({ ...p, affection: 18 }, 'snack', now + 86400_000)
  assert.equal(up.levelUp, 2)
  assert.equal(aff.apply({ ...p, affection: 0 }, 'angry', now).pet.affection, 0)
})

test('store: atomic save, merge defaults, ignores corrupt', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bn-'))
  const file = path.join(dir, 's.json')
  fs.writeFileSync(file, '{broken')
  const defaults = { scale: 1, a: { b: true, c: 'x' } }
  let s = new JsonStore(file, { normalize: v => deepMerge(defaults, v) })
  assert.deepEqual(s.get(), defaults)
  s.update(v => ({ ...v, scale: 1.4 })); s.flush()
  s = new JsonStore(file, { normalize: v => deepMerge(defaults, v) })
  assert.equal(s.get().scale, 1.4)
  assert.deepEqual(deepMerge(defaults, { scale: 'big', a: { b: 3, extra: 1 } }), defaults)
  assert.deepEqual(fs.readdirSync(dir), ['s.json'])
})

test('transcript: reads last main-chain usage only', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bn-'))
  const file = path.join(dir, 't.jsonl')
  const lines = [
    { type: 'user', message: { content: 'hi' } },
    { type: 'assistant', message: { model: 'claude-opus-5-5', usage: { input_tokens: 10, cache_read_input_tokens: 40000, cache_creation_input_tokens: 2000, output_tokens: 50 } } },
    { type: 'assistant', isSidechain: true, message: { model: 'claude-haiku-5-5', usage: { input_tokens: 999999 } } },
    { type: 'assistant', message: { model: '<synthetic>', usage: { input_tokens: 0 } } },
  ]
  fs.writeFileSync(file, 'x'.repeat(300_000) + '\n' + lines.map(l => JSON.stringify(l)).join('\n') + '\n')
  const u = await tr.readUsage(file)
  assert.deepEqual(u, { model: 'claude-opus-5-5', contextTokens: 42010, outputTokens: 50 })
  assert.equal(await tr.readUsage(path.join(dir, 'missing.jsonl')), null)
})

test('model names and context window', () => {
  assert.equal(tr.prettyModel('claude-opus-5-5'), 'Opus 5.5')
  assert.equal(tr.prettyModel('claude-sonnet-4-20250514'), 'Sonnet 4')
  assert.equal(tr.prettyModel('claude-3-5-sonnet-20241022'), 'Sonnet 3.5')
  assert.equal(tr.prettyModel('claude-opus-4-6[1m]'), 'Opus 4.6 (1M)')
  assert.equal(tr.prettyModel('opus'), 'opus')
  assert.equal(tr.contextWindow('claude-opus-4-6[1m]', 0), 1_000_000)
  assert.equal(tr.contextWindow('claude-opus-5-5', 50_000), 200_000)
  assert.equal(tr.contextWindow('claude-opus-5-5', 250_000), 1_000_000)
  assert.equal(tr.contextWindow('x', 0, 500000), 500000)
})

test('fullscreen geometry and non-windows fallback', () => {
  const mon = { left: 0, top: 0, right: 1920, bottom: 1080 }
  assert.equal(coversMonitor({ left: 0, top: 0, right: 1920, bottom: 1080 }, mon), true)
  assert.equal(coversMonitor({ left: -8, top: -8, right: 1928, bottom: 1040 }, mon), false)
  const w = createFullscreenWatcher({ onChange() {}, platform: 'linux' })
  assert.equal(w.supported, false); w.stop()
})
