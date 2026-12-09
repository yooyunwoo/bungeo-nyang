// 친밀도 / 레벨 / 간식. 순수 함수만 (저장은 밖에서)
const { dayKey } = require('./stats')

const LEVELS = [
  { at: 0, title: '처음 보는 손님' },
  { at: 20, title: '가끔 오는 손님' },
  { at: 60, title: '단골 손님' },
  { at: 130, title: '반죽 친구' },
  { at: 240, title: '팥 동지' },
  { at: 400, title: '슈크림 동맹' },
  { at: 620, title: '붕어빵 가족' },
  { at: 900, title: '틀 공유자' },
  { at: 1250, title: '영혼의 단짝' },
  { at: 1700, title: '전설의 집사' },
]

const RULES = {
  petGain: 1, petCooldownMs: 8_000, petDailyCap: 25,
  snackGain: 4, snackMax: 9, dailySnacks: 3, snackPerCompletion: 1, completionSnackDailyCap: 5,
  completionGain: 1, completionDailyCap: 20,
  angryLoss: 1,
}

function normalizePet(raw, now = Date.now()) {
  return {
    affection: 0, snacks: RULES.dailySnacks, day: dayKey(now), lastPetGainAt: 0,
    petGainsToday: 0, completionGainsToday: 0, completionSnacksToday: 0,
    totalPets: 0, totalSnacks: 0, firstMetAt: now,
    ...(raw && typeof raw === 'object' ? raw : {}),
  }
}

function levelOf(affection) {
  let i = 0
  while (i + 1 < LEVELS.length && affection >= LEVELS[i + 1].at) i++
  const cur = LEVELS[i], next = LEVELS[i + 1]
  return {
    level: i + 1, title: cur.title, max: !next,
    into: affection - cur.at, need: next ? next.at - cur.at : 0,
    progress: next ? (affection - cur.at) / (next.at - cur.at) : 1,
  }
}

// 날이 바뀌면 일일 한도를 초기화하고 간식을 채워 준다
function rollDay(p, now = Date.now()) {
  const today = dayKey(now)
  if (p.day === today) return p
  return { ...p, day: today, petGainsToday: 0, completionGainsToday: 0, completionSnacksToday: 0,
    snacks: Math.min(RULES.snackMax, p.snacks + RULES.dailySnacks) }
}

// 결과: { pet, gained, levelUp, reason }
function apply(prev, action, now = Date.now()) {
  let p = rollDay({ ...prev }, now)
  const before = levelOf(p.affection).level
  let gained = 0, reason = ''
  switch (action) {
    case 'pet':
      p.totalPets++
      if (now - p.lastPetGainAt >= RULES.petCooldownMs && p.petGainsToday < RULES.petDailyCap) {
        gained = RULES.petGain; p.petGainsToday++; p.lastPetGainAt = now
      } else reason = p.petGainsToday >= RULES.petDailyCap ? 'petCap' : 'cooldown'
      break
    case 'snack':
      if (p.snacks <= 0) { reason = 'noSnack'; break }
      p.snacks--; p.totalSnacks++; gained = RULES.snackGain
      break
    case 'completion':
      if (p.completionGainsToday < RULES.completionDailyCap) { gained = RULES.completionGain; p.completionGainsToday++ }
      if (p.completionSnacksToday < RULES.completionSnackDailyCap && p.snacks < RULES.snackMax) {
        p.snacks += RULES.snackPerCompletion; p.completionSnacksToday++
      }
      break
    case 'angry':
      gained = -Math.min(RULES.angryLoss, p.affection)
      break
  }
  p.affection = Math.max(0, p.affection + gained)
  const after = levelOf(p.affection).level
  return { pet: p, gained, levelUp: after > before ? after : 0, reason }
}

module.exports = { LEVELS, RULES, normalizePet, levelOf, rollDay, apply }
