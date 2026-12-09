// koffi 로 Windows API 를 부르는 코드를 리눅스에서 가짜 라이브러리로 검증 (gcc 가 있을 때만)
const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { createFullscreenWatcher } = require('../lib/fullscreen')

let lib = null
try {
  if (process.platform === 'linux') {
    lib = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bn-ffi-')), 'fakewin32.so')
    execFileSync('gcc', ['-shared', '-fPIC', '-o', lib, path.join(__dirname, 'fixtures', 'fakewin32.c')])
  }
} catch { lib = null }

test('fullscreen watcher marshals win32 calls correctly', { skip: !lib && 'gcc/linux 필요' }, async () => {
  const koffi = require('koffi')
  const setMode = koffi.load(lib).func('void set_mode(int)')
  const changes = []
  const w = createFullscreenWatcher({ intervalMs: 20, platform: 'win32', libs: { user32: lib, shell32: lib }, onChange: v => changes.push(v) })
  assert.equal(w.supported, true, w.reason)
  const at = async (mode, expect) => { setMode(mode); await new Promise(r => setTimeout(r, 80)); assert.equal(w.fullscreen, expect, `mode ${mode}`) }
  await at(0, false)
  await at(1, true)
  await at(2, false) // 바탕화면은 전체 화면 아님
  await at(3, true) // D3D 게임
  await at(4, false) // 최대화 창
  await at(1, true)
  w.stop()
  assert.deepEqual(changes, [true, false, true, false, true])
})

test('own window keeps previous state', { skip: !lib && 'gcc/linux 필요' }, async () => {
  const koffi = require('koffi')
  const setMode = koffi.load(lib).func('void set_mode(int)')
  setMode(1)
  const w = createFullscreenWatcher({ intervalMs: 20, platform: 'win32', libs: { user32: lib, shell32: lib }, isOwnWindow: () => true, onChange() {} })
  await new Promise(r => setTimeout(r, 80))
  assert.equal(w.fullscreen, false)
  w.stop()
})
