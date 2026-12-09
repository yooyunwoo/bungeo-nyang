// 여러 Claude Code 세션의 상태를 따로따로 기억하고, 고양이에게 보여 줄 "대표 상태"를 고른다.
// 시간은 밖에서 넣어 준다(now) → 테스트에서 시간을 마음대로 돌릴 수 있게.

const ANGRY_WORDS = /에러|오류|error|안\s?돼|버그|bug|왜/i

const LIMITS = {
  thinkingStaleMs: 6 * 60_000, // 생각 중인데 6분간 소식이 없으면(중단/강제 종료 등) 턴을 닫는다
  toolStaleMs: 20 * 60_000, // 도구 실행은 오래 걸릴 수 있어서 넉넉히
  waitStaleMs: 30 * 60_000,
  subagentStaleMs: 30 * 60_000,
  sessionGoneMs: 8 * 3600_000, // 8시간 아무 소식 없으면 목록에서 뺀다
  doneShowMs: 90_000,
  errorShowMs: 8_000,
  longTurnMs: 60_000, // 이보다 오래 걸린 작업만 "완료" 알림
}

const PRIORITY = { wait: 6, apiError: 5, error: 4, tool: 3, compact: 3, thinking: 2, done: 1, idle: 0 }

class SessionTracker {
  constructor({ limits = {} } = {}) {
    this.sessions = new Map()
    this.limits = { ...LIMITS, ...limits }
  }

  _label(s) {
    // Windows(\) 와 macOS/Linux(/) 경로 모두에서 마지막 폴더 이름
    const base = s.cwd ? s.cwd.split(/[\\/]+/).filter(Boolean).pop() || s.cwd : 'Claude'
    const same = [...this.sessions.values()].filter(o => o !== s && o.baseLabel === base)
    s.baseLabel = base
    s.label = same.length ? `${base}#${s.id.slice(0, 4)}` : base
  }

  _get(ev) {
    let s = this.sessions.get(ev.sessionId)
    if (!s) {
      s = { id: ev.sessionId, cwd: ev.cwd, transcriptPath: ev.transcriptPath, model: '', ctxTokens: null,
        state: 'idle', tool: '', toolCat: '', stateSince: ev.ts, lastEventAt: ev.ts, startedAt: ev.ts,
        turnStartAt: null, errorAt: 0, apiErrorAt: 0, doneAt: 0, subagents: new Map(), prevState: 'idle',
        permissionMode: '' }
      this.sessions.set(s.id, s)
      this._label(s)
    }
    if (ev.cwd && ev.cwd !== s.cwd) { s.cwd = ev.cwd; this._label(s) }
    if (ev.transcriptPath) s.transcriptPath = ev.transcriptPath
    if (ev.permissionMode) s.permissionMode = ev.permissionMode
    s.lastEventAt = ev.ts
    return s
  }

  _set(s, state, ts, tool = '', toolCat = '') {
    if (s.state !== state) s.stateSince = ts
    s.state = state; s.tool = tool; s.toolCat = toolCat
  }

  _beginTurn(s, ts, fx) {
    if (s.turnStartAt != null) return
    s.turnStartAt = ts
    fx.push({ type: 'turnStart', sessionId: s.id })
  }

  // ok: true=정상 완료, false=실패/중단. endAt 까지를 작업 시간으로 친다.
  _endTurn(s, endAt, ok, fx) {
    if (s.turnStartAt == null) return 0
    const startAt = s.turnStartAt
    const ms = Math.max(0, endAt - startAt)
    s.turnStartAt = null
    fx.push({ type: 'turn', sessionId: s.id, ms, ok, startAt, endAt: startAt + ms })
    return ms
  }

  handle(ev) {
    const fx = []
    if (!ev) return fx
    const s = this._get(ev)
    const who = { sessionId: s.id, label: s.label }
    const kitten = ev.agentId ? s.subagents.get(ev.agentId) : null

    switch (ev.kind) {
      case 'sessionStart': {
        if (ev.model) s.model = ev.model
        if (ev.contextTokens != null) s.ctxTokens = ev.contextTokens
        if (ev.source === 'compact') {
          s.ctxTokens = null
          this._set(s, s.turnStartAt != null ? 'thinking' : 'idle', ev.ts)
          fx.push({ type: 'compacted', sessionId: s.id })
        }
        else if (ev.source !== 'resume' || s.state === 'idle') this._set(s, 'idle', ev.ts)
        if (ev.source === 'startup' || ev.source === 'resume') fx.push({ type: 'speak', mood: 'hello', ...who })
        fx.push({ type: 'usage', sessionId: s.id })
        break
      }
      case 'sessionEnd': {
        this._endTurn(s, s.lastEventAt, false, fx)
        this.sessions.delete(s.id)
        fx.push({ type: 'speak', mood: 'bye', ...who })
        break
      }
      case 'prompt': {
        // 턴 중에 새 프롬프트 = 앞 턴이 중단됐거나(Esc) 백그라운드 보고. 앞 턴은 닫지 않고 이어서 센다.
        this._beginTurn(s, ev.ts, fx)
        this._set(s, 'thinking', ev.ts)
        fx.push({ type: 'stat', key: 'prompts' })
        fx.push({ type: 'speak', mood: ANGRY_WORDS.test(ev.text || '') ? 'angry' : 'working', ...who })
        break
      }
      case 'toolStart': {
        this._beginTurn(s, ev.ts, fx)
        fx.push({ type: 'stat', key: 'tools' })
        if (kitten) {
          kitten.tool = ev.tool; kitten.lastEventAt = ev.ts
          fx.push({ type: 'speak', mood: 'kittenTool', tool: ev.tool, toolCat: ev.toolCat, kitten: kitten.id, ...who })
          break
        }
        // 승인 대기 직후 동시에 들어온 다른 도구 소식으로 "대기"를 덮지 않는다 (거절되면 다음 도구 때 풀림)
        if (s.state === 'wait' && ev.ts - s.stateSince < 1500) break
        this._set(s, 'tool', ev.ts, ev.tool, ev.toolCat)
        fx.push({ type: 'speak', mood: 'tool', tool: ev.tool, toolCat: ev.toolCat, ...who })
        break
      }
      case 'toolEnd': {
        for (const action of ev.git || []) fx.push({ type: 'git', action, ...who })
        if (kitten) { kitten.tool = ''; kitten.lastEventAt = ev.ts; break }
        if (s.state === 'tool' || s.state === 'wait') this._set(s, 'thinking', ev.ts)
        fx.push({ type: 'usage', sessionId: s.id })
        break
      }
      case 'toolFail': {
        if (kitten) { kitten.tool = ''; kitten.lastEventAt = ev.ts }
        if (ev.isInterrupt) {
          if (!kitten) this._set(s, 'thinking', ev.ts)
          break
        }
        fx.push({ type: 'stat', key: 'toolErrors' })
        if (!kitten) { s.errorAt = ev.ts; this._set(s, 'thinking', ev.ts) }
        fx.push({ type: 'speak', mood: 'error', tool: ev.tool, kitten: kitten?.id, ...who })
        fx.push({ type: 'notify', kind: 'toolError', title: `${s.label} · ${ev.tool} 실패`, body: ev.error || '도구 실행이 실패했습니다냥', ...who })
        break
      }
      case 'permission': {
        this._beginTurn(s, ev.ts, fx)
        s.prevState = s.state === 'wait' ? s.prevState : s.state
        this._set(s, 'wait', ev.ts, ev.tool, ev.toolCat)
        s.waitDetail = ev.summary
        fx.push({ type: 'stat', key: 'permissions' })
        fx.push({ type: 'speak', mood: 'wait', tool: ev.tool, ...who })
        fx.push({ type: 'notify', kind: 'permission', title: `승인이 필요합니다냥 · ${s.label}`, body: ev.summary || ev.tool, ...who })
        break
      }
      case 'notification': {
        const t = ev.notificationType
        if (t === 'permission_prompt') {
          // PermissionRequest 훅이 이미 왔으면 중복 알림하지 않는다
          if (s.state !== 'wait') {
            this._set(s, 'wait', ev.ts)
            fx.push({ type: 'speak', mood: 'wait', ...who })
            fx.push({ type: 'notify', kind: 'permission', title: `승인이 필요합니다냥 · ${s.label}`, body: ev.message || '', ...who })
          }
        } else if (t === 'idle_prompt') {
          // 입력을 기다린 지 오래됨 = 턴은 이미 끝난 상태
          this._endTurn(s, s.lastEventAt, false, fx)
          if (s.state !== 'idle' && s.state !== 'done') this._set(s, 'idle', ev.ts)
          fx.push({ type: 'speak', mood: 'input', ...who })
        } else if (t === 'elicitation_dialog' || t === 'elicitation_url_dialog' || t === 'agent_needs_input') {
          this._set(s, 'wait', ev.ts)
          fx.push({ type: 'speak', mood: 'wait', ...who })
          fx.push({ type: 'notify', kind: 'permission', title: `입력이 필요합니다냥 · ${s.label}`, body: ev.message || '', ...who })
        }
        break
      }
      case 'stop': {
        if (ev.agentId) break // 서브에이전트의 Stop 은 SubagentStop 으로 처리
        const ms = this._endTurn(s, ev.ts, true, fx)
        s.doneAt = ev.ts
        this._set(s, 'done', ev.ts)
        fx.push({ type: 'stat', key: 'completions' })
        fx.push({ type: 'speak', mood: 'done', ...who })
        fx.push({ type: 'usage', sessionId: s.id })
        if (ms >= this.limits.longTurnMs) {
          fx.push({ type: 'notify', kind: 'done', title: `작업 완료 · ${s.label}`, body: `${Math.round(ms / 60000) || 1}분 동안 구웠습니다냥 🐟`, ...who })
        }
        break
      }
      case 'stopFail': {
        this._endTurn(s, ev.ts, false, fx)
        s.apiErrorAt = ev.ts
        this._set(s, 'idle', ev.ts)
        fx.push({ type: 'stat', key: 'apiErrors' })
        fx.push({ type: 'speak', mood: 'apiError', ...who })
        fx.push({ type: 'notify', kind: 'apiError', title: `오류 발생 · ${s.label}`, body: `${apiErrorKo(ev.error)}${ev.message ? '\n' + ev.message : ''}`, ...who })
        break
      }
      case 'subagentStart': {
        const id = ev.agentId || `anon-${ev.ts}`
        this._beginTurn(s, ev.ts, fx)
        s.subagents.set(id, { id, type: ev.agentType || 'agent', startAt: ev.ts, lastEventAt: ev.ts, tool: '' })
        fx.push({ type: 'stat', key: 'subagents' })
        fx.push({ type: 'speak', mood: 'kittenStart', kitten: id, agentType: ev.agentType, ...who })
        break
      }
      case 'subagentStop': {
        const k = s.subagents.get(ev.agentId)
        if (!k) break
        s.subagents.delete(ev.agentId)
        fx.push({ type: 'speak', mood: 'kittenDone', kitten: k.id, agentType: k.type, ...who })
        fx.push({ type: 'notify', kind: 'subagentDone', title: `새끼냥 귀환 · ${s.label}`, body: `${k.type} 임무 완료입니다냥`, ...who })
        break
      }
      case 'compactStart': {
        s.prevState = s.state
        this._set(s, 'compact', ev.ts)
        fx.push({ type: 'speak', mood: 'compact', ...who })
        break
      }
      case 'compactEnd': {
        s.ctxTokens = null
        this._set(s, s.turnStartAt != null ? 'thinking' : 'idle', ev.ts)
        fx.push({ type: 'compacted', sessionId: s.id })
        break
      }
    }
    return fx
  }

  // 30초마다 불러서 소식이 끊긴 세션/서브에이전트를 정리
  tick(now) {
    const fx = []
    const L = this.limits
    for (const s of [...this.sessions.values()]) {
      const quiet = now - s.lastEventAt
      const stale = (s.state === 'tool' && quiet > L.toolStaleMs) ||
        ((s.state === 'thinking' || s.state === 'compact') && quiet > L.thinkingStaleMs) ||
        (s.state === 'wait' && quiet > L.waitStaleMs)
      if (stale) {
        this._endTurn(s, s.lastEventAt, false, fx)
        this._set(s, 'idle', now)
        s.stale = true
        fx.push({ type: 'stale', sessionId: s.id, label: s.label })
      } else if (s.turnStartAt != null && !['tool', 'thinking', 'compact', 'wait'].includes(s.state) && quiet > L.thinkingStaleMs) {
        this._endTurn(s, s.lastEventAt, false, fx)
      }
      if (s.state === 'done' && now - s.doneAt > L.doneShowMs) this._set(s, 'idle', now)
      for (const k of [...s.subagents.values()]) if (now - k.lastEventAt > L.subagentStaleMs && now - k.startAt > L.subagentStaleMs) s.subagents.delete(k.id)
      if (quiet > L.sessionGoneMs) { this.sessions.delete(s.id); fx.push({ type: 'gone', sessionId: s.id }) }
    }
    return fx
  }

  // 세션 하나의 "보여 줄 상태"
  effectiveState(s, now) {
    if (s.state === 'wait') return 'wait'
    if (s.apiErrorAt && now - s.apiErrorAt < this.limits.errorShowMs) return 'apiError'
    if (s.errorAt && now - s.errorAt < this.limits.errorShowMs && s.state !== 'tool') return 'error'
    if (s.state === 'done' && now - s.doneAt > this.limits.doneShowMs) return 'idle'
    return s.state
  }

  // 대시보드 ✕ 버튼: 목록에서 뺀다 (같은 세션에서 새 소식이 오면 다시 나타남)
  remove(id) {
    const s = this.sessions.get(id)
    if (!s) return []
    const fx = []
    this._endTurn(s, s.lastEventAt, false, fx)
    this.sessions.delete(id)
    for (const o of this.sessions.values()) if (o.baseLabel === s.baseLabel) this._label(o)
    fx.push({ type: 'gone', sessionId: id })
    return fx
  }

  view(now) {
    const list = [...this.sessions.values()].map(s => ({ s, st: this.effectiveState(s, now) }))
    list.sort((a, b) => (PRIORITY[b.st] - PRIORITY[a.st]) || (b.s.lastEventAt - a.s.lastEventAt))
    const focus = list[0]
    const kittens = []
    for (const { s } of list) for (const k of s.subagents.values()) kittens.push({ id: k.id, type: k.type, tool: k.tool, startAt: k.startAt, label: s.label })
    return {
      mood: focus ? focus.st : 'idle',
      focusId: focus?.s.id || null,
      tool: focus?.s.tool || '',
      toolCat: focus?.s.toolCat || '',
      kittens,
      sessions: list.map(({ s, st }) => ({
        id: s.id, label: s.label, cwd: s.cwd, state: st, tool: s.tool, model: s.model, ctxTokens: s.ctxTokens,
        turnStartAt: s.turnStartAt, lastEventAt: s.lastEventAt, startedAt: s.startedAt, waitDetail: st === 'wait' ? s.waitDetail || '' : '',
        subagents: s.subagents.size, stale: !!s.stale, permissionMode: s.permissionMode,
      })),
      waiting: list.filter(x => x.st === 'wait').length,
      active: list.filter(x => PRIORITY[x.st] >= 2).length,
    }
  }
}

function apiErrorKo(code) {
  return {
    rate_limit: '사용량 한도에 걸렸습니다냥',
    authentication_failed: '로그인(인증)이 풀렸습니다냥',
    oauth_org_not_allowed: '이 조직은 사용할 수 없답니다냥',
    account_on_hold: '계정이 잠시 막혔답니다냥',
    billing_error: '결제 쪽 문제랍니다냥',
    invalid_request: '요청이 잘못됐답니다냥',
    model_not_found: '모델을 못 찾았답니다냥',
    server_error: 'Claude 서버가 바쁘답니다냥',
    max_output_tokens: '답이 너무 길어서 잘렸답니다냥',
    cloud_credential_error: '클라우드 자격 증명 문제랍니다냥',
  }[code] || 'API 오류가 났습니다냥'
}

module.exports = { SessionTracker, ANGRY_WORDS, LIMITS, PRIORITY, apiErrorKo }
