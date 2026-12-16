// Cliente de Supabase Realtime con WebSocket nativo (protocolo de canales de Phoenix,
// vsn 1.0.0). Sin @supabase/supabase-js.
//
// Un solo WebSocket con varios canales. Cada canal se une con phx_join y una suscripción
// postgres_changes; el servidor responde con phx_reply (mismo ref) y después envía los
// cambios como eventos postgres_changes. Un heartbeat cada 25 s mantiene viva la conexión.

import { auth } from './auth.js'
import { getConfig } from './config.js'
import { toCellChange } from './games.js'

export const HEARTBEAT_MS = 25_000
export const TIMEOUT_MS = 10_000
export const BACKOFF_MS = Object.freeze([1_000, 2_000, 5_000, 10_000])

/** Estados de un canal que recibe onStatus. */
export const CHANNEL_STATUS = Object.freeze({
  JOINING: 'joining',
  SUBSCRIBED: 'subscribed',
  ERROR: 'error',
  CLOSED: 'closed',
})

const OPEN = 1 // WebSocket.OPEN

/** URL del WebSocket de Realtime a partir de la URL del proyecto. */
export function realtimeUrl({ url, key }) {
  return `${url.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`
}

/** Espera antes del intento de reconexión número `attempt` (0, 1, 2...). */
export function backoffDelay(attempt, backoff = BACKOFF_MS) {
  return backoff[Math.min(attempt, backoff.length - 1)]
}

// Payload de postgres_changes → cambio para la aplicación. El servidor envía
// { type, record, old_record }; se aceptan también los nombres { eventType, new, old }.
export function toChange(data) {
  return {
    eventType: data.type ?? data.eventType,
    schema: data.schema,
    table: data.table,
    commitTimestamp: data.commit_timestamp,
    new: data.record ?? data.new ?? null,
    old: data.old_record ?? data.old ?? null,
  }
}

/**
 * Cliente Realtime. Se pueden inyectar la clase WebSocket, la configuración, el token
 * y los tiempos (los tests usan un WebSocket falso y timers falsos).
 */
export function createRealtimeClient({
  WebSocket = globalThis.WebSocket,
  config,
  getToken = async () => (await auth.getSession())?.accessToken ?? null,
  heartbeatMs = HEARTBEAT_MS,
  timeoutMs = TIMEOUT_MS,
  backoffMs = BACKOFF_MS,
} = {}) {
  const channels = new Set()
  let socket = null
  let manualClose = false
  let attempts = 0
  let reconnectTimer = null
  let heartbeatTimer = null
  let pendingHeartbeat = null
  let refCounter = 0
  let topicCounter = 0
  let token = null

  const nextRef = () => String(++refCounter)

  function send(message) {
    if (socket?.readyState !== OPEN) return false
    socket.send(JSON.stringify(message))
    return true
  }

  // ---- Conexión ----------------------------------------------------------

  // Los eventos de un WebSocket anterior (ya sustituido) se ignoran.
  function connect() {
    if (socket) return
    manualClose = false
    clearTimeout(reconnectTimer)
    const ws = new WebSocket(realtimeUrl(config ?? getConfig()))
    socket = ws
    ws.onopen = () => ws === socket && handleOpen()
    ws.onmessage = (event) => ws === socket && handleMessage(JSON.parse(event.data))
    ws.onclose = () => ws === socket && handleClose()
    ws.onerror = () => {} // siempre llega después un close: allí se reconecta
  }

  function handleOpen() {
    attempts = 0
    pendingHeartbeat = null
    scheduleHeartbeat()
    for (const channel of channels) channel.join()
  }

  function handleClose() {
    clearTimeout(heartbeatTimer)
    socket = null
    pendingHeartbeat = null
    for (const channel of channels) channel.connectionLost()
    if (manualClose) return
    reconnectTimer = setTimeout(connect, backoffDelay(attempts++, backoffMs))
  }

  // Si el heartbeat anterior sigue sin respuesta, la conexión está muerta: se cierra
  // y handleClose reconecta.
  function scheduleHeartbeat() {
    heartbeatTimer = setTimeout(() => {
      if (pendingHeartbeat) {
        socket.close(4000, 'heartbeat timeout')
        return
      }
      pendingHeartbeat = nextRef()
      send({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: pendingHeartbeat })
      scheduleHeartbeat()
    }, heartbeatMs)
  }

  function handleMessage(message) {
    if (message.topic === 'phoenix') {
      if (message.event === 'phx_reply' && message.ref === pendingHeartbeat) pendingHeartbeat = null
      return
    }
    for (const channel of channels) {
      if (channel.topic === message.topic) channel.handle(message)
    }
  }

  function disconnect() {
    manualClose = true
    clearTimeout(reconnectTimer)
    clearTimeout(heartbeatTimer)
    for (const channel of [...channels]) channel.close()
    socket?.close(1000, 'bye')
    socket = null
  }

  // ---- Canales -----------------------------------------------------------

  function channel(name, { postgresChanges = [], onChange = () => {}, onStatus = () => {} } = {}) {
    const topic = `realtime:${name}:${++topicCounter}`
    let state = CHANNEL_STATUS.CLOSED
    let joinRef = null
    let joinTimer = null
    let rejoinTimer = null
    let rejoinAttempts = 0

    function setState(next, error) {
      state = next
      onStatus(next, error)
    }

    function fail(reason) {
      clearTimeout(joinTimer)
      joinRef = null
      setState(CHANNEL_STATUS.ERROR, new Error(reason))
      if (socket?.readyState === OPEN) {
        rejoinTimer = setTimeout(join, backoffDelay(rejoinAttempts++, backoffMs))
      }
    }

    async function join() {
      clearTimeout(rejoinTimer)
      setState(CHANNEL_STATUS.JOINING)
      const accessToken = token ?? (await getToken())
      if (!channels.has(ch) || socket?.readyState !== OPEN) return
      joinRef = nextRef()
      send({
        topic,
        event: 'phx_join',
        ref: joinRef,
        join_ref: joinRef,
        payload: {
          config: {
            broadcast: { self: false },
            presence: { key: '' },
            private: false,
            postgres_changes: postgresChanges,
          },
          access_token: accessToken,
        },
      })
      clearTimeout(joinTimer)
      joinTimer = setTimeout(() => fail('No ha llegado respuesta del servidor (timeout).'), timeoutMs)
    }

    const ch = {
      topic,
      join,

      handle(message) {
        const { event, payload, ref } = message
        if (event === 'phx_reply' && ref === joinRef && state === CHANNEL_STATUS.JOINING) {
          clearTimeout(joinTimer)
          if (payload.status === 'ok') {
            rejoinAttempts = 0
            setState(CHANNEL_STATUS.SUBSCRIBED)
          } else {
            fail(payload.response?.reason ?? 'El servidor ha rechazado la suscripción.')
          }
        } else if (event === 'postgres_changes' && state === CHANNEL_STATUS.SUBSCRIBED) {
          onChange(toChange(payload.data))
        } else if (event === 'system' && payload.status === 'error') {
          onStatus(CHANNEL_STATUS.ERROR, new Error(payload.message))
        } else if (event === 'phx_error' || event === 'phx_close') {
          // Solo llega a canales activos: al salir, el canal ya no está en la lista.
          fail('El canal se ha cerrado en el servidor.')
        }
      },

      setAuth(newToken) {
        if (state !== CHANNEL_STATUS.SUBSCRIBED) return
        send({ topic, event: 'access_token', payload: { access_token: newToken }, ref: nextRef(), join_ref: joinRef })
      },

      // El WebSocket se ha cerrado: al reconectar se volverá a unir.
      connectionLost() {
        clearTimeout(joinTimer)
        clearTimeout(rejoinTimer)
        joinRef = null
        if (state !== CHANNEL_STATUS.CLOSED) setState(CHANNEL_STATUS.ERROR, new Error('Se ha perdido la conexión.'))
      },

      close() {
        clearTimeout(joinTimer)
        clearTimeout(rejoinTimer)
        if (state === CHANNEL_STATUS.CLOSED) return
        if (joinRef) send({ topic, event: 'phx_leave', payload: {}, ref: nextRef(), join_ref: joinRef })
        joinRef = null
        channels.delete(ch)
        setState(CHANNEL_STATUS.CLOSED)
      },
    }

    channels.add(ch)
    if (socket?.readyState === OPEN) join()
    else connect()

    return {
      topic,
      get state() {
        return state
      },
      /** Sale del canal; si era el último, cierra el WebSocket. */
      unsubscribe() {
        ch.close()
        channels.delete(ch)
        if (channels.size === 0) disconnect()
      },
    }
  }

  return {
    channel,

    /**
     * Cambios de las casillas de una partida. onChange recibe el cambio con `cell` en
     * el formato de applyChanges ({ row, col, cell }) además de la fila original.
     */
    subscribeToCells(gameId, { onChange = () => {}, onStatus } = {}) {
      return channel(`game:${gameId}`, {
        postgresChanges: [{ event: '*', schema: 'public', table: 'cells', filter: `game_id=eq.${gameId}` }],
        onChange: (change) => onChange({ ...change, cell: change.new ? toCellChange(change.new) : null }),
        onStatus,
      })
    },

    /** Token nuevo (tras renovarlo): se usa en las próximas uniones y se envía a los canales. */
    setAuth(newToken) {
      token = newToken
      if (newToken) for (const ch of channels) ch.setAuth(newToken)
    },

    disconnect,

    isConnected() {
      return socket?.readyState === OPEN
    },
  }
}

/** Envía al cliente Realtime el token nuevo cada vez que auth lo renueva. */
export function linkAuth(client, authClient = auth) {
  return authClient.onChange((session) => client.setAuth(session?.accessToken ?? null))
}

/** Cliente de la aplicación. */
export const realtime = createRealtimeClient()
linkAuth(realtime)
