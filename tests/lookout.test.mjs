import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync, statSync } from 'node:fs'
import { FILES } from '../scripts/package.mjs'

const source = readFileSync('lookout/main.js', 'utf8')
const manifest = JSON.parse(readFileSync('lookout/ghost.json'))
const finding = { kind: 'warning', category: 'scope', detail: 'hidden items were selected', confidence: 0.96 }
function host(options = {}) {
  let onMessage,
    bus,
    clock = 1000000
  const sends = [],
    reviews = [],
    replies = [],
    timers = new Set()
  const context = vm.createContext({
    crypto,
    Date: { now: () => clock },
    setTimeout(fn, ms) {
      const t = { fn, ms }
      timers.add(t)
      return t
    },
    clearTimeout(t) {
      timers.delete(t)
    },
    BroadcastChannel: class {
      constructor() {
        bus = this
      }
      postMessage(m) {
        replies.push(m)
      }
    },
    fetch: async () => ({ json: async () => ({ limit: 10, minutes: 10 }) }),
    cindy: {
      request: async () => ({ context: { locale: 'zh-CN' } }),
      onHostMessage(fn) {
        onMessage = fn
      },
      targets: {
        list: async () => ({
          targets: [
            { kind: 'task', id: 'a', label: 'task A' },
            { kind: 'bot', id: 'b' },
          ],
        }),
        resolve: async ({ session }) => ({ kind: options.kind || 'task', id: session, label: 'Example' }),
        send: async (request) => {
          sends.push(request)
          if (options.fail) throw { code: options.fail }
          return { accepted: true, taskId: 'a', delivery: options.delivery || 'steer' }
        },
      },
      send: async (msg) => {
        if (msg.type === 'tool-result') return msg
        reviews.push(msg)
        return options.reply
          ? options.reply()
          : { ok: true, model: 'utility', text: JSON.stringify(options.finding || finding) }
      },
    },
  })
  vm.runInContext(source, context)
  const tool = (name, id = 'a', args = {}) =>
    onMessage({
      type: 'tool-call',
      tool: 'lookout_' + name,
      callId: 'c',
      args: { focus: 'watch selection', session_context: { session_id: id }, ...args },
    })
  const start = (speak = true) => tool('start', 'a', { speak })
  const state = () => vm.runInContext('snapshot()', context)
  const event = (payload = {}, sessionId = 'a', eventType = 'tool_use') =>
    onMessage({ type: 'event', name: 'did-tool-execution', data: { sessionId, eventType, payload } })
  async function flush() {
    const t = [...timers].find((t) => t.ms <= 15000)
    if (t) {
      timers.delete(t)
      clock += t.ms
      t.fn()
    }
    await new Promise((resolve) => setImmediate(resolve))
  }
  return {
    tool,
    start,
    state,
    event,
    flush,
    sends,
    reviews,
    bus,
    replies,
    advance: (n) => {
      clock += n
    },
  }
}
test('package has tab, settings, locales, approved PNG and narrow subscription', () => {
  assert.equal(manifest.panel.html, 'panel.html')
  assert.equal(manifest.panel.position, 'tab')
  assert.deepEqual(manifest.subscribe.topics, ['tool-execution'])
  assert.equal(manifest.icon, 'icon.png')
  assert.ok(statSync('lookout/icon.png').size < 180 * 1024)
  assert.equal(readFileSync('lookout/icon.png').toString('hex', 0, 8), '89504e470d0a1a0a')
  for (const file of FILES) assert.ok(statSync('lookout/' + file).size)
  for (const path of Object.values(manifest.locales)) {
    const lang = JSON.parse(readFileSync('lookout/' + path))
    assert.deepEqual(
      Object.keys(lang.tools),
      manifest.tools.map((t) => t.name),
    )
  }
})
test('opt-in, task isolation, redaction, no replay of tool output as instructions', async () => {
  const h = host()
  await h.event({ secret: 'before' })
  assert.equal((await h.start()).ok, true)
  assert.equal((await h.start()).ok, false)
  await h.event({ data: 'unrelated' }, 'b')
  await h.event({ name: 'lookout_status' })
  await h.event({ command: 'check-visible', token: 'SENSITIVE', env: 'Bearer secret_value' })
  await h.flush()
  assert.equal(h.reviews.length, 1)
  assert.match(h.reviews[0].prompt, /check-visible/)
  assert.doesNotMatch(h.reviews[0].prompt, /unrelated|SENSITIVE|secret_value|lookout_status/)
  assert.equal(h.sends.length, 1)
  assert.equal(h.sends[0].target.id, 'a')
  assert.equal(h.sends[0].delivery, 'steer')
  assert.doesNotMatch(h.sends[0].text, /check-visible|hidden items/)
  assert.equal(h.state().timeline[0].delivery, 'steer')
  assert.equal((await h.tool('status', 'b')).result.timeline.length, 0)
  await h.tool('stop', 'b')
  assert.equal(h.state().active, true)
})
test('summary and full result are one event, log only by default', async () => {
  const h = host()
  await h.tool('start')
  for (const type of ['tool_result', 'tool_result_full'])
    await h.event({ toolUseId: 'x', body: type }, 'a', type)
  await h.flush()
  assert.equal(h.state().events, 1)
  assert.match(h.reviews[0].prompt, /tool_result_full/)
  assert.equal(h.state().timeline[0].delivery, 'log')
  assert.equal(h.sends.length, 0)
})
test('actual queue receipt and duplicate suppression', async () => {
  const h = host({ delivery: 'queue' })
  await h.start()
  for (let i = 0; i < 2; i++) {
    await h.event()
    await h.flush()
  }
  assert.equal(h.sends.length, 1)
  assert.equal(h.state().timeline[0].delivery, 'queue')
  assert.equal(h.state().suppressed, 1)
})
test('unknown or rejected send stops without replay', async () => {
  for (const fail of ['DELIVERY_UNCERTAIN', 'DELIVERY_REJECTED']) {
    const h = host({ fail })
    await h.start()
    for (let i = 0; i < 2; i++) {
      await h.event()
      await h.flush()
    }
    assert.equal(h.sends.length, 1)
    assert.equal(h.state().active, false)
    assert.equal(h.state().reason, fail === 'DELIVERY_UNCERTAIN' ? 'unknown' : 'rejected')
  }
})
test('ignore low confidence, malformed, unsupported or unavailable reviews', async () => {
  for (const options of [
    { finding: { ...finding, confidence: 0.1 } },
    { finding: { ...finding, category: '__proto__' } },
    { reply: () => ({ ok: false, errorCode: 'NO_CANDIDATE' }) },
    { reply: () => ({ ok: true, text: '{' }) },
  ]) {
    const h = host(options)
    await h.start()
    await h.event()
    await h.flush()
    assert.equal(h.sends.length, 0)
    assert.equal(h.state().timeline.length, 0)
  }
})
test('stop cancels outstanding model response, no stale feedback after restart', async () => {
  const d = Promise.withResolvers()
  const h = host({ reply: () => d.promise })
  await h.start()
  await h.event()
  await h.flush()
  await h.tool('stop')
  await h.start()
  d.resolve({ ok: true, text: JSON.stringify(finding) })
  await h.flush()
  assert.equal(h.sends.length, 0)
  assert.equal(h.state().calls, 0)
})
test('time and review limits, bounded batch and cost', async () => {
  const h = host({ finding: { kind: 'ok' } })
  await h.start()
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 8; j++) await h.event({ i, j })
    await h.flush()
  }
  assert.equal(h.state().calls, 10)
  assert.equal(h.state().gaps, 20)
  assert.equal(h.state().reason, 'limit')
  await h.start()
  h.advance(601000)
  await h.event()
  await h.flush()
  assert.equal(h.state().reason, 'expired')
})
test('no bot or remote sessions, panel list and idempotent panel starts', async () => {
  assert.equal((await host({ kind: 'bot' }).start()).ok, false)
  const h = host()
  assert.equal(
    (await h.tool('start', 'a', { session_context: { session_id: 'a', device_id: 'remote' } })).ok,
    false,
  )
  await h.bus.onmessage({ data: { reqId: 'list', action: 'list' } })
  assert.equal(h.replies.at(-1).result.length, 1)
  const data = { reqId: 'start', action: 'start', args: { id: 'a', focus: 'test' } }
  await Promise.all([h.bus.onmessage({ data }), h.bus.onmessage({ data })])
  assert.ok(h.replies.slice(-2).every((r) => r.result.active))
})
