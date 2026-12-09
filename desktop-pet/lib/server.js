// Claude Code 훅이 보내는 소식을 127.0.0.1 에서만 받는 작은 HTTP 서버.
// - 응답은 항상 "빈 204" → 훅이 Claude 의 동작(권한 결정 포함)에 아무 영향을 주지 않음
// - 포트를 못 잡으면 점점 간격을 늘려 다시 시도(자동 재연결)
const http = require('http')

function createHookServer({ port, onHook, onStatus = () => {}, maxBody = 1_000_000 }) {
  let server = null, retryTimer = null, retryMs = 2000, stopped = false
  let status = { listening: false, error: '', lastEventAt: 0, received: 0 }
  const setStatus = patch => { status = { ...status, ...patch }; onStatus(status) }

  const handler = (req, res) => {
    // 웹 페이지가 브라우저로 몰래 보내는 요청(Origin 헤더 있음)은 거절
    if (req.headers.origin) { res.writeHead(403).end(); return }
    if (req.method === 'GET' && req.url === '/ping') { res.writeHead(200, { 'content-type': 'text/plain' }).end('nyang'); return }
    if (req.method !== 'POST' || req.url !== '/hook') { res.writeHead(404).end(); return }
    const chunks = []
    let size = 0, tooBig = false
    req.on('data', c => {
      size += c.length
      if (size > maxBody) { tooBig = true; return }
      chunks.push(c)
    })
    req.on('end', () => {
      res.writeHead(204).end() // 본문 없음 = 아무 결정도 하지 않음
      if (tooBig) return
      let body
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return }
      setStatus({ lastEventAt: Date.now(), received: status.received + 1 })
      try { onHook(body) } catch (err) { console.error('hook handler:', err) }
    })
    req.on('error', () => {})
  }

  function listen() {
    if (stopped) return
    server = http.createServer(handler)
    server.keepAliveTimeout = 5000
    server.on('error', err => {
      setStatus({ listening: false, error: err.code || err.message })
      try { server.close() } catch {}
      server = null
      clearTimeout(retryTimer)
      retryTimer = setTimeout(listen, retryMs)
      retryMs = Math.min(retryMs * 2, 60_000)
    })
    server.listen(port, '127.0.0.1', () => { retryMs = 2000; setStatus({ listening: true, error: '' }) })
  }

  listen()
  return {
    get status() { return status },
    close() { stopped = true; clearTimeout(retryTimer); server?.close() },
  }
}

module.exports = { createHookServer }
