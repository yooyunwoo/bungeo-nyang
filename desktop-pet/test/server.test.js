const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const { createHookServer } = require('../lib/server')

function req(port, { method = 'POST', path = '/hook', body = '', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path, headers }, res => {
      let data = ''; res.on('data', c => (data += c)); res.on('end', () => resolve({ status: res.statusCode, data }))
    })
    r.on('error', reject); r.end(body)
  })
}
const wait = ms => new Promise(r => setTimeout(r, ms))

test('server: empty 204, rejects browsers, retries when port busy', async () => {
  const port = 41000 + Math.floor(Math.random() * 500)
  const blocker = http.createServer().listen(port, '127.0.0.1')
  await wait(50)
  const got = []
  const statuses = []
  const srv = createHookServer({ port, onHook: b => got.push(b), onStatus: s => statuses.push(s) })
  await wait(100)
  assert.equal(srv.status.listening, false); assert.equal(srv.status.error, 'EADDRINUSE')
  blocker.close()
  await wait(2300) // 자동 재시도
  assert.equal(srv.status.listening, true)
  const r = await req(port, { body: JSON.stringify({ hook_event_name: 'Stop', session_id: 'x' }) })
  assert.equal(r.status, 204); assert.equal(r.data, '')
  assert.equal(got.length, 1)
  assert.equal((await req(port, { body: '{}', headers: { origin: 'https://evil.example' } })).status, 403)
  assert.equal((await req(port, { body: 'not json' })).status, 204)
  assert.equal((await req(port, { method: 'GET', path: '/ping' })).data, 'nyang')
  assert.equal(got.length, 1)
  srv.close()
})
