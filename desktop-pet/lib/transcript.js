// 대화 기록(transcript .jsonl) 끝부분만 읽어서 현재 모델과 컨텍스트 사용량을 알아낸다.
// 별도 API 호출 없음. 파일 전체를 읽지 않고 꼬리 256KB 만 본다.
const fs = require('fs')

const TAIL_BYTES = 256 * 1024

function parseTail(text) {
  const lines = text.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (!line || line.indexOf('"usage"') < 0) continue
    let o
    try { o = JSON.parse(line) } catch { continue } // 잘린 첫 줄 등
    if (o.type !== 'assistant' || o.isSidechain) continue
    const m = o.message || {}
    const u = m.usage
    if (!u || m.model === '<synthetic>') continue
    const ctx = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0)
    return { model: typeof m.model === 'string' ? m.model : '', contextTokens: ctx, outputTokens: u.output_tokens || 0 }
  }
  return null
}

async function readUsage(file, tailBytes = TAIL_BYTES) {
  if (!file) return null
  let fh
  try {
    fh = await fs.promises.open(file, 'r')
    const { size } = await fh.stat()
    const len = Math.min(size, tailBytes)
    const buf = Buffer.alloc(len)
    await fh.read(buf, 0, len, size - len)
    return parseTail(buf.toString('utf8'))
  } catch {
    return null
  } finally {
    await fh?.close().catch(() => {})
  }
}

// 모델 이름 → 사람이 읽기 쉬운 이름. 예: claude-opus-5-5 → Opus 5.5
function prettyModel(id = '') {
  const m = /claude-(?:(\d+)-(\d+)-)?([a-z]+)(?:-(\d+)(?:-(\d{1,2})(?!\d))?)?/i.exec(id)
  if (!m) return id || '—'
  const fam = m[3][0].toUpperCase() + m[3].slice(1)
  const ver = m[1] ? `${m[1]}.${m[2]}` : m[4] ? (m[5] ? `${m[4]}.${m[5]}` : m[4]) : ''
  return `${fam}${ver ? ' ' + ver : ''}${/\[1m\]/i.test(id) ? ' (1M)' : ''}`
}

// 컨텍스트 창 크기: 설정값 > 모델 이름의 [1m] > 이미 20만을 넘겼으면 100만 > 기본 20만
function contextWindow(model = '', tokens = 0, setting = 'auto') {
  if (Number(setting) > 0) return Number(setting)
  if (/\[1m\]|-1m\b/i.test(model)) return 1_000_000
  if (tokens > 200_000) return 1_000_000
  return 200_000
}

module.exports = { readUsage, parseTail, prettyModel, contextWindow }
