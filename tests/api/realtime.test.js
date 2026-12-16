import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  createRealtimeClient,
  realtime as appRealtime,
  realtimeUrl,
  backoffDelay,
  toChange,
  linkAuth,
  CHANNEL_STATUS,
  HEARTBEAT_MS,
  TIMEOUT_MS,
  BACKOFF_MS,
} from '../../src/api/realtime.js'
import { auth } from '../../src/api/auth.js'

// Configuración y tokens de prueba: no son valores reales.
const config = { url: 'https://proyecto-de-prueba.supabase.co', key: 'clave-publica-de-prueba' }
const TOKEN = 'token-de-prueba'

/** WebSocket falso: guarda lo enviado y deja simular al servidor. */
class FakeWebSocket {
  static instances = []
  constructor(url) {
    this.url = url
    this.readyState = 0
    this.sent = []
    FakeWebSocket.instances.push(this)
  }
  send(data) {
    this.sent.push(JSON.parse(data))
  }
  close(code, reason) {
    this.closed = { code, reason }
    this.readyState = 3
    this.onclose?.({ code })
  }
  // Simulación del servidor
  open() {
    this.readyState = 1
    this.onopen()
  }
  receive(message) {
    this.onmessage({ data: JSON.stringify(message) })
  }
  drop() {
    this.readyState = 3
    this.onerror()
    this.onclose({ code: 1006 })
  }
  last(event) {
    return this.sent.filter((m) => !event || m.event === event).at(-1)
  }
}

const sockets = () => FakeWebSocket.instances
const lastSocket = () => FakeWebSocket.instances.at(-1)
const flush = () => vi.advanceTimersByTimeAsync(0)

let client
let getToken

function create(options = {}) {
  getToken = vi.fn(async () => TOKEN)
  return createRealtimeClient({ WebSocket: FakeWebSocket, config, getToken, ...options })
}

// Crea un canal, abre el socket y responde ok al join.
async function subscribed(name = 'game:g1', options = {}) {
  const onStatus = vi.fn()
  const onChange = vi.fn()
  const channel = client.channel(name, { onStatus, onChange, ...options })
  const ws = lastSocket()
  if (ws.readyState === 0) ws.open()
  await flush()
  const join = ws.last('phx_join')
  ws.receive({ topic: channel.topic, event: 'phx_reply', ref: join.ref, payload: { status: 'ok', response: {} } })
  return { channel, ws, join, onStatus, onChange }
}

beforeEach(() => {
  vi.useFakeTimers()
  FakeWebSocket.instances = []
  client = create()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('utilidades', () => {
  it('realtimeUrl cambia https por wss y añade apikey y vsn', () => {
    expect(realtimeUrl(config)).toBe(
      'wss://proyecto-de-prueba.supabase.co/realtime/v1/websocket?apikey=clave-publica-de-prueba&vsn=1.0.0',
    )
    expect(realtimeUrl({ url: 'http://localhost:54321', key: 'a b' })).toBe(
      'ws://localhost:54321/realtime/v1/websocket?apikey=a%20b&vsn=1.0.0',
    )
  })

  it('backoffDelay crece y se queda en el máximo', () => {
    expect([0, 1, 2, 3, 4, 9].map((n) => backoffDelay(n))).toEqual([1000, 2000, 5000, 10000, 10000, 10000])
    expect(backoffDelay(5, [7])).toBe(7)
    expect(BACKOFF_MS).toEqual([1000, 2000, 5000, 10000])
    expect(HEARTBEAT_MS).toBeGreaterThanOrEqual(25_000)
    expect(HEARTBEAT_MS).toBeLessThanOrEqual(30_000)
  })

  it('toChange entiende el formato del servidor y el de supabase-js', () => {
    expect(
      toChange({ type: 'UPDATE', schema: 'public', table: 'cells', commit_timestamp: 't', record: { a: 1 }, old_record: { a: 0 } }),
    ).toEqual({ eventType: 'UPDATE', schema: 'public', table: 'cells', commitTimestamp: 't', new: { a: 1 }, old: { a: 0 } })
    expect(toChange({ eventType: 'INSERT', table: 'cells', new: { a: 2 }, old: {} })).toMatchObject({
      eventType: 'INSERT',
      new: { a: 2 },
      old: {},
    })
    expect(toChange({ type: 'DELETE' })).toMatchObject({ new: null, old: null })
  })
})

describe('conexión y unión al canal', () => {
  it('conecta al crear el primer canal y no envía nada hasta que se abre', async () => {
    const onStatus = vi.fn()
    client.channel('game:g1', { onStatus })
    expect(sockets()).toHaveLength(1)
    expect(lastSocket().url).toBe(realtimeUrl(config))
    expect(lastSocket().sent).toEqual([])
    expect(client.isConnected()).toBe(false)
    expect(onStatus).not.toHaveBeenCalled()
  })

  it('al abrir envía phx_join con la suscripción y el token', async () => {
    const postgresChanges = [{ event: '*', schema: 'public', table: 'cells', filter: 'game_id=eq.g1' }]
    const channel = client.channel('game:g1', { postgresChanges })
    lastSocket().open()
    await flush()
    expect(client.isConnected()).toBe(true)
    const join = lastSocket().last()
    expect(join).toEqual({
      topic: channel.topic,
      event: 'phx_join',
      ref: join.ref,
      join_ref: join.ref,
      payload: {
        config: { broadcast: { self: false }, presence: { key: '' }, private: false, postgres_changes: postgresChanges },
        access_token: TOKEN,
      },
    })
    expect(channel.topic).toMatch(/^realtime:game:g1:\d+$/)
    expect(channel.state).toBe(CHANNEL_STATUS.JOINING)
  })

  it('phx_reply ok con el mismo ref deja el canal suscrito', async () => {
    const { channel, onStatus } = await subscribed()
    expect(channel.state).toBe(CHANNEL_STATUS.SUBSCRIBED)
    expect(onStatus.mock.calls.map(([status]) => status)).toEqual(['joining', 'subscribed'])
  })

  it('un canal nuevo con el socket ya abierto se une enseguida, con topic distinto', async () => {
    const first = await subscribed('game:g1')
    const second = await subscribed('game:g1')
    expect(sockets()).toHaveLength(1)
    expect(second.channel.topic).not.toBe(first.channel.topic)
    expect(second.channel.state).toBe('subscribed')
  })

  it('funciona sin callbacks', async () => {
    const channel = client.channel('game:g1')
    lastSocket().open()
    await flush()
    const join = lastSocket().last()
    lastSocket().receive({ topic: channel.topic, event: 'phx_reply', ref: join.ref, payload: { status: 'ok' } })
    lastSocket().receive({ topic: channel.topic, event: 'postgres_changes', payload: { data: { type: 'INSERT' } } })
    expect(channel.state).toBe('subscribed')
  })

  it('phx_reply con error: avisa y lo vuelve a intentar con espera creciente', async () => {
    const onStatus = vi.fn()
    const channel = client.channel('game:g1', { onStatus })
    const ws = lastSocket()
    ws.open()
    await flush()
    ws.receive({ topic: channel.topic, event: 'phx_reply', ref: ws.last().ref, payload: { status: 'error', response: { reason: 'Invalid token' } } })
    expect(channel.state).toBe('error')
    expect(onStatus).toHaveBeenLastCalledWith('error', expect.objectContaining({ message: 'Invalid token' }))

    await vi.advanceTimersByTimeAsync(999)
    expect(ws.sent.filter((m) => m.event === 'phx_join')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(ws.sent.filter((m) => m.event === 'phx_join')).toHaveLength(2)

    ws.receive({ topic: channel.topic, event: 'phx_reply', ref: ws.last().ref, payload: { status: 'error' } })
    expect(onStatus).toHaveBeenLastCalledWith('error', expect.objectContaining({ message: 'El servidor ha rechazado la suscripción.' }))
    await vi.advanceTimersByTimeAsync(2000)
    expect(ws.sent.filter((m) => m.event === 'phx_join')).toHaveLength(3)

    ws.receive({ topic: channel.topic, event: 'phx_reply', ref: ws.last().ref, payload: { status: 'ok' } })
    expect(channel.state).toBe('subscribed')
  })

  it('sin respuesta en el tiempo límite: error y nuevo intento', async () => {
    const onStatus = vi.fn()
    client.channel('game:g1', { onStatus })
    const ws = lastSocket()
    ws.open()
    await flush()
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS)
    expect(onStatus).toHaveBeenLastCalledWith('error', expect.objectContaining({ message: expect.stringMatching(/timeout/) }))
    await vi.advanceTimersByTimeAsync(1000)
    expect(ws.sent.filter((m) => m.event === 'phx_join')).toHaveLength(2)
  })

  it('ignora respuestas con otro ref, repetidas o de otros topics', async () => {
    const { channel, ws, join, onStatus } = await subscribed()
    ws.receive({ topic: channel.topic, event: 'phx_reply', ref: join.ref, payload: { status: 'error' } })
    ws.receive({ topic: channel.topic, event: 'phx_reply', ref: '999', payload: { status: 'error' } })
    ws.receive({ topic: 'realtime:otro:1', event: 'phx_error', payload: {} })
    ws.receive({ topic: 'phoenix', event: 'phx_reply', ref: '999', payload: { status: 'ok' } })
    ws.receive({ topic: 'phoenix', event: 'otro', payload: {} })
    expect(channel.state).toBe('subscribed')
    expect(onStatus).toHaveBeenCalledTimes(2)
  })

  it('si el canal se cierra mientras espera el token, no se une', async () => {
    let resolveToken
    client = create({ getToken: () => new Promise((resolve) => (resolveToken = resolve)) })
    const channel = client.channel('game:g1')
    const other = client.channel('game:g2')
    lastSocket().open()
    channel.unsubscribe()
    resolveToken(TOKEN)
    await flush()
    expect(lastSocket().sent.filter((m) => m.topic === channel.topic)).toEqual([])
    expect(other.state).toBe('joining')
  })

  it('si el socket se cierra mientras espera el token, no envía el join', async () => {
    let resolveToken
    client = create({ getToken: () => new Promise((resolve) => (resolveToken = resolve)) })
    client.channel('game:g1')
    const ws = lastSocket()
    ws.open()
    ws.readyState = 2 // cerrándose
    resolveToken(TOKEN)
    await flush()
    expect(ws.sent).toEqual([])
  })
})

describe('cambios', () => {
  it('entrega los postgres_changes del canal suscrito', async () => {
    const { channel, ws, onChange } = await subscribed()
    ws.receive({
      topic: channel.topic,
      event: 'postgres_changes',
      payload: { ids: [1], data: { type: 'UPDATE', schema: 'public', table: 'cells', commit_timestamp: 't', record: { energy: 3 }, old_record: {} } },
    })
    expect(onChange).toHaveBeenCalledWith({ eventType: 'UPDATE', schema: 'public', table: 'cells', commitTimestamp: 't', new: { energy: 3 }, old: {} })
  })

  it('no entrega cambios antes de estar suscrito', async () => {
    const onChange = vi.fn()
    const channel = client.channel('game:g1', { onChange })
    lastSocket().open()
    await flush()
    lastSocket().receive({ topic: channel.topic, event: 'postgres_changes', payload: { data: { type: 'INSERT' } } })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('subscribeToCells filtra por game_id y entrega la casilla en formato applyChanges', async () => {
    const onChange = vi.fn()
    const onStatus = vi.fn()
    const sub = client.subscribeToCells('g1', { onChange, onStatus })
    const ws = lastSocket()
    ws.open()
    await flush()
    const join = ws.last('phx_join')
    expect(join.payload.config.postgres_changes).toEqual([
      { event: '*', schema: 'public', table: 'cells', filter: 'game_id=eq.g1' },
    ])
    ws.receive({ topic: sub.topic, event: 'phx_reply', ref: join.ref, payload: { status: 'ok' } })
    expect(onStatus).toHaveBeenLastCalledWith('subscribed', undefined)

    const record = { game_id: 'g1', row_index: 1, col_index: 2, owner: 'blue', energy: 7, last_tick: 4, version: 5 }
    ws.receive({ topic: sub.topic, event: 'postgres_changes', payload: { data: { type: 'UPDATE', table: 'cells', record } } })
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        eventType: 'UPDATE',
        new: record,
        cell: { row: 1, col: 2, cell: { owner: 'blue', energy: 7, lastTick: 4, version: 5 } },
      }),
    )
    ws.receive({ topic: sub.topic, event: 'postgres_changes', payload: { data: { type: 'DELETE', old_record: { row_index: 1 } } } })
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ eventType: 'DELETE', cell: null }))
  })

  it('subscribeToCells sin opciones', async () => {
    const sub = client.subscribeToCells('g1')
    const ws = lastSocket()
    ws.open()
    await flush()
    ws.receive({ topic: sub.topic, event: 'phx_reply', ref: ws.last().ref, payload: { status: 'ok' } })
    ws.receive({ topic: sub.topic, event: 'postgres_changes', payload: { data: { type: 'UPDATE', record: { row_index: 0 } } } })
    expect(sub.state).toBe('subscribed')
  })

  it('system con error avisa sin cerrar el canal; system ok se ignora', async () => {
    const { channel, ws, onStatus } = await subscribed()
    ws.receive({ topic: channel.topic, event: 'system', payload: { status: 'ok', message: 'Subscribed to PostgreSQL' } })
    expect(onStatus).toHaveBeenCalledTimes(2)
    ws.receive({ topic: channel.topic, event: 'system', payload: { status: 'error', message: 'invalid column for filter game_id' } })
    expect(onStatus).toHaveBeenLastCalledWith('error', expect.objectContaining({ message: 'invalid column for filter game_id' }))
    expect(channel.state).toBe('subscribed')
  })

  it('phx_error y phx_close del servidor: vuelve a unirse', async () => {
    const { channel, ws, onStatus } = await subscribed()
    ws.receive({ topic: channel.topic, event: 'phx_error', payload: {} })
    expect(onStatus).toHaveBeenLastCalledWith('error', expect.any(Error))
    await vi.advanceTimersByTimeAsync(1000)
    ws.receive({ topic: channel.topic, event: 'phx_reply', ref: ws.last().ref, payload: { status: 'ok' } })
    expect(channel.state).toBe('subscribed')

    ws.receive({ topic: channel.topic, event: 'phx_close', payload: {} })
    expect(channel.state).toBe('error')
    await vi.advanceTimersByTimeAsync(1000)
    expect(ws.last().event).toBe('phx_join')
  })

  it('si el socket ya no está abierto al fallar, no programa el reintento', async () => {
    const { channel, ws } = await subscribed()
    ws.readyState = 2
    ws.receive({ topic: channel.topic, event: 'phx_error', payload: {} })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(ws.sent.filter((m) => m.event === 'phx_join')).toHaveLength(1)
  })
})

describe('heartbeat', () => {
  it('envía un heartbeat cada 25 s mientras recibe respuesta', async () => {
    const { ws } = await subscribed()
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS - 1)
    expect(ws.last('heartbeat')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    const beat = ws.last('heartbeat')
    expect(beat).toEqual({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: beat.ref })
    ws.receive({ topic: 'phoenix', event: 'phx_reply', ref: beat.ref, payload: { status: 'ok' } })
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS)
    expect(ws.sent.filter((m) => m.event === 'heartbeat')).toHaveLength(2)
    expect(ws.closed).toBeUndefined()
  })

  it('si un heartbeat no recibe respuesta, cierra y reconecta', async () => {
    const { ws, onStatus } = await subscribed()
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2)
    expect(ws.closed).toEqual({ code: 4000, reason: 'heartbeat timeout' })
    expect(onStatus).toHaveBeenLastCalledWith('error', expect.objectContaining({ message: 'Se ha perdido la conexión.' }))
    await vi.advanceTimersByTimeAsync(1000)
    expect(sockets()).toHaveLength(2)
  })
})

describe('reconexión', () => {
  it('reconecta con espera creciente y vuelve a unirse a los canales', async () => {
    const { channel, onStatus } = await subscribed('game:g1')
    const second = await subscribed('game:g2')

    lastSocket().drop()
    expect(channel.state).toBe('error')
    expect(client.isConnected()).toBe(false)

    const delays = []
    for (let attempt = 0; attempt < 5; attempt++) {
      const before = sockets().length
      let waited = 0
      while (sockets().length === before) {
        await vi.advanceTimersByTimeAsync(500)
        waited += 500
      }
      delays.push(waited)
      if (attempt < 4) lastSocket().drop()
    }
    expect(delays).toEqual([1000, 2000, 5000, 10000, 10000])

    const ws = lastSocket()
    ws.open()
    await flush()
    const joins = ws.sent.filter((m) => m.event === 'phx_join')
    expect(joins.map((m) => m.topic)).toEqual([channel.topic, second.channel.topic])
    for (const join of joins) ws.receive({ topic: join.topic, event: 'phx_reply', ref: join.ref, payload: { status: 'ok' } })
    expect(onStatus).toHaveBeenLastCalledWith('subscribed', undefined)

    // Tras conectar, el contador vuelve a empezar.
    ws.drop()
    await vi.advanceTimersByTimeAsync(1000)
    expect(sockets()).toHaveLength(7)
  })

  it('una caída mientras espera la respuesta del join no deja temporizadores colgando', async () => {
    const onStatus = vi.fn()
    client.channel('game:g1', { onStatus })
    const ws = lastSocket()
    ws.open()
    await flush()
    ws.drop()
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS)
    expect(onStatus.mock.calls.filter(([status]) => status === 'error')).toHaveLength(1)
  })

  it('si la conexión cae antes de abrirse, el canal aún no unido no avisa y se reintenta', async () => {
    const onStatus = vi.fn()
    client.channel('game:g1', { onStatus })
    lastSocket().drop()
    expect(onStatus).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    lastSocket().open()
    await flush()
    expect(onStatus).toHaveBeenLastCalledWith('joining', undefined)
  })

  it('ignora los eventos de un socket anterior', async () => {
    const { ws: old, channel } = await subscribed()
    old.drop()
    await vi.advanceTimersByTimeAsync(1000)
    const current = lastSocket()
    current.open()
    await flush()
    old.onopen()
    old.onmessage({ data: JSON.stringify({ topic: channel.topic, event: 'phx_error', payload: {} }) })
    old.onclose()
    expect(client.isConnected()).toBe(true)
    expect(channel.state).toBe('joining')
  })

  it('un canal creado durante la espera conecta sin esperar', async () => {
    const { ws } = await subscribed()
    ws.drop()
    client.channel('game:g2')
    expect(sockets()).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(5000)
    expect(sockets()).toHaveLength(2)
  })
})

describe('token', () => {
  it('setAuth envía access_token a los canales suscritos y lo usa en las uniones siguientes', async () => {
    const { channel, ws, join } = await subscribed('game:g1')
    const pending = client.channel('game:g2')
    await flush()
    client.setAuth('token-nuevo')
    const messages = ws.sent.filter((m) => m.event === 'access_token')
    expect(messages).toEqual([
      { topic: channel.topic, event: 'access_token', payload: { access_token: 'token-nuevo' }, ref: messages[0].ref, join_ref: join.ref },
    ])
    expect(pending.state).toBe('joining')

    await subscribed('game:g3')
    expect(ws.last('phx_join').payload.access_token).toBe('token-nuevo')
    expect(getToken).toHaveBeenCalledTimes(2)
  })

  it('setAuth(null) al cerrar sesión no envía nada y vuelve a pedir el token', async () => {
    const { ws } = await subscribed()
    client.setAuth('token-nuevo')
    client.setAuth(null)
    expect(ws.sent.filter((m) => m.event === 'access_token')).toHaveLength(1)
    await subscribed('game:g2')
    expect(ws.last('phx_join').payload.access_token).toBe(TOKEN)
  })

  it('linkAuth envía el token de cada cambio de sesión', () => {
    let listener
    const fakeAuth = { onChange: vi.fn((fn) => ((listener = fn), () => 'off')) }
    const fakeClient = { setAuth: vi.fn() }
    const off = linkAuth(fakeClient, fakeAuth)
    listener({ accessToken: 'a' })
    listener(null)
    expect(fakeClient.setAuth.mock.calls).toEqual([['a'], [null]])
    expect(off()).toBe('off')
  })
})

describe('salir y desconectar', () => {
  it('unsubscribe envía phx_leave y, si era el último canal, cierra el socket sin reconectar', async () => {
    const { channel, ws, join, onStatus } = await subscribed()
    channel.unsubscribe()
    const leave = ws.sent.find((m) => m.event === 'phx_leave')
    expect(leave).toEqual({ topic: channel.topic, event: 'phx_leave', payload: {}, ref: leave.ref, join_ref: join.ref })
    expect(onStatus).toHaveBeenLastCalledWith('closed', undefined)
    expect(channel.state).toBe('closed')
    expect(ws.closed).toEqual({ code: 1000, reason: 'bye' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sockets()).toHaveLength(1)
    channel.unsubscribe()
    expect(ws.sent.filter((m) => m.event === 'phx_leave')).toHaveLength(1)
  })

  it('con otros canales activos mantiene la conexión', async () => {
    const first = await subscribed('game:g1')
    const second = await subscribed('game:g2')
    first.channel.unsubscribe()
    expect(first.ws.closed).toBeUndefined()
    expect(second.channel.state).toBe('subscribed')
    first.ws.receive({ topic: first.channel.topic, event: 'phx_close', payload: {} })
    expect(first.channel.state).toBe('closed')
  })

  it('salir antes de unirse no envía phx_leave', async () => {
    const channel = client.channel('game:g1')
    const ws = lastSocket()
    channel.unsubscribe()
    expect(ws.sent).toEqual([])
    expect(ws.closed.code).toBe(1000)
  })

  it('si el socket se está cerrando, no envía phx_leave', async () => {
    const { channel, ws } = await subscribed('game:g1')
    await subscribed('game:g2')
    ws.readyState = 2
    channel.unsubscribe()
    expect(ws.sent.filter((m) => m.event === 'phx_leave')).toEqual([])
  })

  it('disconnect cierra todos los canales y permite volver a conectar después', async () => {
    const first = await subscribed('game:g1')
    const second = await subscribed('game:g2')
    client.disconnect()
    expect(first.channel.state).toBe('closed')
    expect(second.channel.state).toBe('closed')
    expect(first.ws.sent.filter((m) => m.event === 'phx_leave')).toHaveLength(2)
    expect(client.isConnected()).toBe(false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sockets()).toHaveLength(1)

    client.disconnect() // sin socket: no falla
    await subscribed('game:g3')
    expect(sockets()).toHaveLength(2)
  })
})

describe('valores por defecto', () => {
  it('usa WebSocket global, la configuración de import.meta.env y el token de auth', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    vi.stubEnv('VITE_SUPABASE_URL', config.url)
    vi.stubEnv('VITE_SUPABASE_KEY', config.key)
    const getSession = vi.spyOn(auth, 'getSession').mockResolvedValueOnce({ accessToken: 'token-de-sesion' })
    const defaults = createRealtimeClient()
    defaults.channel('game:g1')
    lastSocket().open()
    await flush()
    expect(lastSocket().url).toBe(realtimeUrl(config))
    expect(lastSocket().last('phx_join').payload.access_token).toBe('token-de-sesion')

    getSession.mockResolvedValueOnce(null)
    defaults.channel('game:g2')
    await flush()
    expect(lastSocket().last('phx_join').payload.access_token).toBeNull()
    defaults.disconnect()
    expect(appRealtime.isConnected()).toBe(false)
  })
})
