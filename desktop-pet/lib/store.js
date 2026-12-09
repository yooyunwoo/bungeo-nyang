// 로컬 JSON 저장소: 잦은 저장은 모아서(debounce) 한 번에, 임시 파일에 쓴 뒤 rename(중간에 꺼져도 파일이 안 깨지게)
const fs = require('fs')
const path = require('path')

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, file)
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

class JsonStore {
  constructor(file, { normalize = v => v, delayMs = 1500 } = {}) {
    this.file = file
    this.normalize = normalize
    this.delayMs = delayMs
    this.data = normalize(readJson(file, undefined))
    this.timer = null
  }
  get() { return this.data }
  set(next) { this.data = next; this.schedule(); return next }
  update(fn) { return this.set(fn(this.data)) }
  schedule() {
    if (this.timer) return
    this.timer = setTimeout(() => { this.timer = null; this.flush() }, this.delayMs)
    this.timer.unref?.()
  }
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    try { writeAtomic(this.file, JSON.stringify(this.data, null, 1)) } catch (err) { console.error('save failed', this.file, err.message) }
  }
}

// 기본값 위에 저장된 값을 덮되, 타입이 다른 값(손상/옛 버전)은 버린다
function deepMerge(defaults, saved) {
  if (Array.isArray(defaults)) return Array.isArray(saved) ? saved : defaults
  if (defaults && typeof defaults === 'object') {
    const out = { ...defaults }
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      for (const [k, v] of Object.entries(saved)) {
        if (k in defaults) out[k] = deepMerge(defaults[k], v)
        else if (defaults.__open) out[k] = v
      }
    }
    return out
  }
  if (defaults === null) return saved ?? null
  return typeof saved === typeof defaults ? saved : defaults
}

module.exports = { JsonStore, writeAtomic, readJson, deepMerge }
