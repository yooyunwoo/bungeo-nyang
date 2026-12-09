// 작업 시간 / 완료 횟수 통계 (하루 단위, 로컬 날짜)
const KEYS = ['workMs', 'turns', 'completions', 'prompts', 'tools', 'toolErrors', 'apiErrors', 'permissions', 'subagents']
const KEEP_DAYS = 120

const pad = n => String(n).padStart(2, '0')
function dayKey(ts = Date.now()) {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function empty() { return Object.fromEntries(KEYS.map(k => [k, 0])) }

function normalizeStats(raw) {
  const st = { days: {}, totals: empty(), since: Date.now(), ...(raw && typeof raw === 'object' ? raw : {}) }
  st.totals = { ...empty(), ...st.totals }
  for (const k of Object.keys(st.days)) st.days[k] = { ...empty(), ...st.days[k] }
  return st
}

function add(st, key, n = 1, ts = Date.now()) {
  if (!KEYS.includes(key) || !Number.isFinite(n)) return st
  const day = dayKey(ts)
  st.days[day] = st.days[day] || empty()
  st.days[day][key] += n
  st.totals[key] += n
  return st
}

// 자정을 넘긴 작업은 날짜별로 나눠서 넣는다
function addWork(st, startTs, endTs) {
  let t = startTs
  while (t < endTs) {
    const d = new Date(t); d.setHours(24, 0, 0, 0)
    const cut = Math.min(endTs, d.getTime())
    add(st, 'workMs', cut - t, t)
    t = cut
  }
  return st
}

function prune(st, now = Date.now()) {
  const keep = new Set()
  for (let i = 0; i < KEEP_DAYS; i++) keep.add(dayKey(now - i * 86400_000))
  for (const k of Object.keys(st.days)) if (!keep.has(k)) delete st.days[k]
  return st
}

function lastDays(st, n = 7, now = Date.now()) {
  const out = []
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - i)
    const key = dayKey(d.getTime())
    out.push({ day: key, ...(st.days[key] || empty()) })
  }
  return out
}

function streak(st, now = Date.now()) {
  let n = 0
  for (let i = 0; i < KEEP_DAYS; i++) {
    const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - i)
    const day = st.days[dayKey(d.getTime())]
    if (day && day.completions > 0) n++
    else if (i > 0) break
  }
  return n
}

module.exports = { KEYS, dayKey, normalizeStats, add, addWork, prune, lastDays, streak, empty }
