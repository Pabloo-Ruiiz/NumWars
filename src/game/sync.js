// Sincronización del tablero (sección 12), en funciones puras: no tocan la red ni el DOM.
//
// state = { official, pending, nextId }
// - official: tablero oficial, el último estado conocido del servidor.
// - pending: movimientos aplicados de forma optimista y aún no confirmados, en orden.
//   move = { id, changes: [{ row, col, before, after }], dependsOn: [ids], sent }
//   `before` es el estado que se espera encontrar en el servidor (con su versión) y
//   `after`, el que se escribe, con version = before.version + 1. Es justo lo que
//   recibe games.applyMove.
//
// Versiones encadenadas: si un movimiento toca una casilla con otro movimiento pendiente,
// espera la versión que tendrá después de ese (versión + 1) y depende de él: no se envía
// hasta que el anterior se confirma. Así los movimientos rápidos propios no se rechazan
// entre sí y, si el anterior falla, el siguiente se descarta sin llegar a enviarse.

import { applyChanges, getCell } from './board.js'

/** Estado inicial a partir del tablero oficial descargado del servidor. */
export function createSync(board) {
  return { official: board, pending: [], nextId: 1 }
}

const cellKey = ({ row, col }) => `${row},${col}`

/** Tablero que se muestra: el oficial con los movimientos pendientes aplicados encima. */
export function viewBoard(state) {
  const overlay = state.pending.flatMap((move) =>
    move.changes.map(({ row, col, after }) => ({ row, col, cell: after })),
  )
  return overlay.length ? applyChanges(state.official, overlay) : state.official
}

/** Versión que debe tener la casilla en el servidor para el próximo movimiento sobre ella. */
export function expectedVersion(state, row, col) {
  return getCell(viewBoard(state), row, col).version
}

/**
 * Aplica un movimiento de forma optimista. `changes` es lo que devuelve playMove:
 * [{ row, col, cell }] calculado sobre viewBoard(state).
 * Devuelve { state, move }; move.changes se envía a games.applyMove.
 */
export function applyOptimistic(state, changes) {
  const view = viewBoard(state)
  const keys = new Set(changes.map(cellKey))
  const move = {
    id: state.nextId,
    changes: changes.map(({ row, col, cell }) => {
      const before = getCell(view, row, col)
      return { row, col, before, after: { ...cell, version: before.version + 1 } }
    }),
    dependsOn: state.pending
      .filter((other) => other.changes.some((change) => keys.has(cellKey(change))))
      .map((other) => other.id),
    sent: false,
  }
  return {
    state: { ...state, pending: [...state.pending, move], nextId: state.nextId + 1 },
    move,
  }
}

/** Movimientos que se pueden enviar ya: no enviados y sin dependencias pendientes. */
export function sendableMoves(state) {
  const pendingIds = new Set(state.pending.map((move) => move.id))
  return state.pending.filter((move) => !move.sent && move.dependsOn.every((id) => !pendingIds.has(id)))
}

/** Marca un movimiento como enviado (para no enviarlo dos veces). */
export function markSent(state, id) {
  return {
    ...state,
    pending: state.pending.map((move) => (move.id === id ? { ...move, sent: true } : move)),
  }
}

// Aplica casillas al tablero oficial si son más nuevas (o, con orEqual, igual de nuevas).
function mergeOfficial(official, cells, orEqual) {
  const newer = cells.filter(({ row, col, cell }) => {
    const current = getCell(official, row, col).version
    return orEqual ? cell.version >= current : cell.version > current
  })
  return newer.length ? applyChanges(official, newer) : official
}

/**
 * El servidor ha confirmado el movimiento: sale de pendientes y sus casillas guardadas
 * ([{ row, col, cell }], las de applyMove) pasan al tablero oficial si son más nuevas
 * (Realtime puede haberlas traído antes).
 */
export function confirmMove(state, id, savedCells) {
  if (!state.pending.some((move) => move.id === id)) return state
  return {
    ...state,
    official: mergeOfficial(state.official, savedCells, false),
    pending: state.pending.filter((move) => move.id !== id),
  }
}

/**
 * El servidor ha rechazado el movimiento (conflicto o error): se deshace, junto con los
 * movimientos que dependían de él (directa o indirectamente).
 * Devuelve { state, dropped: [ids], cells: [{ row, col }] }: las casillas afectadas, que
 * hay que volver a leer del servidor (loadOfficial) para recuperar el estado oficial.
 */
export function rejectMove(state, id) {
  if (!state.pending.some((move) => move.id === id)) return { state, dropped: [], cells: [] }
  const dropped = new Set([id])
  for (const move of state.pending) {
    if (move.dependsOn.some((dep) => dropped.has(dep))) dropped.add(move.id)
  }
  const cells = new Map()
  for (const move of state.pending) {
    if (!dropped.has(move.id)) continue
    for (const { row, col } of move.changes) cells.set(cellKey({ row, col }), { row, col })
  }
  return {
    state: { ...state, pending: state.pending.filter((move) => !dropped.has(move.id)) },
    dropped: [...dropped],
    cells: [...cells.values()],
  }
}

/** Estado oficial recargado del servidor ([{ row, col, cell }] de games.getCells). */
export function loadOfficial(state, cells) {
  return { ...state, official: mergeOfficial(state.official, cells, true) }
}

/** Resultados de applyRemoteChange. */
export const REMOTE = Object.freeze({ APPLIED: 'applied', IGNORED: 'ignored', GAP: 'gap' })

/**
 * Cambio recibido por Realtime ({ row, col, cell }).
 * - Versión igual o anterior a la oficial: se ignora (duplicado, desordenado o el eco
 *   de un movimiento propio ya confirmado).
 * - Versión + 1: se aplica.
 * - Salto de versión: se aplica (es más nuevo), pero se ha perdido algún evento: hay que
 *   recargar el tablero.
 * Devuelve { state, status }.
 */
export function applyRemoteChange(state, { row, col, cell }) {
  const current = getCell(state.official, row, col).version
  if (cell.version <= current) return { state, status: REMOTE.IGNORED }
  return {
    state: { ...state, official: applyChanges(state.official, [{ row, col, cell }]) },
    status: cell.version === current + 1 ? REMOTE.APPLIED : REMOTE.GAP,
  }
}

// ---------------------------------------------------------------------------
// Reloj compartido: offset = horaServidor - horaLocal.

/** La cabecera Date tiene resolución de segundos (trunca): de media se pierden 500 ms. */
export const DATE_RESOLUTION_MS = 1000

/**
 * Desfase del reloj a partir de una respuesta: hora del servidor (cabecera Date) y las
 * horas locales de envío y recepción. Se compara con el punto medio del viaje y se
 * suma media resolución de la cabecera. null si no hay hora del servidor.
 */
export function estimateClockOffset({ serverTime, sentAt, receivedAt }) {
  if (serverTime == null) return null
  return Math.round(serverTime + DATE_RESOLUTION_MS / 2 - (sentAt + receivedAt) / 2)
}

/** Mediana de varias estimaciones (descarta las que salen peor por una red lenta). */
export function medianOffset(offsets) {
  if (!offsets.length) return 0
  const sorted = [...offsets].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2)
}

/** Hora del servidor estimada a partir de la hora local y el desfase. */
export function serverNow(offset, localNow = Date.now()) {
  return localNow + offset
}
