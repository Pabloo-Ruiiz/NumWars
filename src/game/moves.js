// Movimientos de NumWars (sección 4 de la propuesta): ataque (conquista o desgaste)
// y refuerzo. Las funciones son puras: no mutan el tablero y devuelven solo las
// casillas que cambian, como lista de { row, col, cell }, lista para aplicarla con
// applyChanges() o enviarla al servidor.
//
// Todas reciben `clock = { now, startsAt, endsAt }` (ms) con el instante del movimiento.
// Si la partida ha terminado (por tiempo o por eliminación) el movimiento se rechaza.
// Si no, se materializa la energía regenerada de las dos casillas en el tick actual
// antes de validar y resolver, y las casillas cambiadas guardan lastTick = tick.

import { MAX_ENERGY, isInside, getCell } from './board.js'
import { currentTick, materializeCell, regenRate } from './energy.js'
import { determineWinner } from './score.js'

export const MOVE_ERROR = Object.freeze({
  GAME_OVER: 'GAME_OVER',
  INVALID_PLAYER: 'INVALID_PLAYER',
  OUT_OF_BOUNDS: 'OUT_OF_BOUNDS',
  NOT_ADJACENT: 'NOT_ADJACENT',
  NOT_OWNER: 'NOT_OWNER',
  NOT_ENOUGH_ENERGY: 'NOT_ENOUGH_ENERGY',
  TARGET_FULL: 'TARGET_FULL',
  NO_EFFECT: 'NO_EFFECT',
})

const REASON = {
  GAME_OVER: 'La partida ha terminado.',
  INVALID_PLAYER: 'Jugador no válido.',
  OUT_OF_BOUNDS: 'Esa casilla está fuera del tablero.',
  NOT_ADJACENT: 'Solo puedes moverte a una casilla adyacente (arriba, abajo, izquierda o derecha).',
  NOT_OWNER: 'Solo puedes mover energía desde una casilla tuya.',
  NOT_ENOUGH_ENERGY: 'La casilla de origen necesita al menos 2 de energía.',
  TARGET_FULL: `La casilla de destino ya está al máximo (${MAX_ENERGY}).`,
  NO_EFFECT: 'El ataque no tendría efecto: el destino ya tiene 1 de energía.',
}

function fail(code) {
  return { ok: false, code, reason: REASON[code] }
}

/** true si las casillas están a distancia Manhattan 1 (sin diagonales). */
export function isAdjacent(a, b) {
  return Math.abs(a.row - b.row) + Math.abs(a.col - b.col) === 1
}

// Lanza TypeError si el reloj no tiene now, startsAt y endsAt numéricos.
function assertClock(clock) {
  const valid =
    clock != null && [clock.now, clock.startsAt, clock.endsAt].every(Number.isFinite)
  if (!valid) throw new TypeError('El reloj debe ser { now, startsAt, endsAt } en ms.')
}

// Valida con las casillas ya materializadas en el tick actual.
// Devuelve { ok: true, type, origin, target } o un error.
function check(board, player, from, to, clock) {
  assertClock(clock)
  const { now, startsAt, endsAt } = clock
  if (determineWinner(board, now, startsAt, endsAt).finished) return fail(MOVE_ERROR.GAME_OVER)
  const tick = currentTick(now, startsAt, endsAt)

  if (!board.players.includes(player)) return fail(MOVE_ERROR.INVALID_PLAYER)
  if (!isInside(board, from.row, from.col) || !isInside(board, to.row, to.col)) {
    return fail(MOVE_ERROR.OUT_OF_BOUNDS)
  }
  if (!isAdjacent(from, to)) return fail(MOVE_ERROR.NOT_ADJACENT)

  const origin = materializeCell(getCell(board, from.row, from.col), tick, regenRate(board, from.row, from.col))
  const target = materializeCell(getCell(board, to.row, to.col), tick, regenRate(board, to.row, to.col))

  if (origin.owner !== player) return fail(MOVE_ERROR.NOT_OWNER)
  if (origin.energy < 2) return fail(MOVE_ERROR.NOT_ENOUGH_ENERGY)

  if (target.owner === player) {
    if (target.energy >= MAX_ENERGY) return fail(MOVE_ERROR.TARGET_FULL)
    return { ok: true, type: 'transfer', origin, target }
  }

  const attack = origin.energy - 1
  if (attack <= target.energy && target.energy === 1) return fail(MOVE_ERROR.NO_EFFECT)
  return { ok: true, type: 'attack', origin, target }
}

/**
 * Comprueba si `player` puede mover de `from` a `to` en el instante de `clock`.
 * Devuelve { ok: true, type: 'attack' | 'transfer' } o { ok: false, code, reason }.
 * Lanza TypeError si `clock` no es { now, startsAt, endsAt }.
 */
export function validateMove(board, player, from, to, clock) {
  const result = check(board, player, from, to, clock)
  return result.ok ? { ok: true, type: result.type } : result
}

// Valida el movimiento como lo haría el dueño del origen, comprueba que es del tipo
// esperado y devuelve las dos casillas materializadas.
function assertMove(board, from, to, clock, expectedType, message) {
  const { owner } = getCell(board, from.row, from.col)
  const result = check(board, owner, from, to, clock)
  if (!result.ok) throw new Error(result.reason)
  if (result.type !== expectedType) throw new Error(message)
  return result
}

/**
 * Ataca la casilla `to` (neutral o rival) desde `from` en el instante de `clock`.
 * El origen se queda con 1.
 * - Conquista (ataque > defensa): el destino pasa al atacante con ataque - defensa.
 * - Desgaste (ataque ≤ defensa): el destino queda con max(1, defensa - ataque).
 * Lanza un Error si el movimiento no es un ataque válido.
 */
export function attackCell(board, from, to, clock) {
  const { origin, target } = assertMove(
    board, from, to, clock, 'attack', 'El destino es propio: no es un ataque.',
  )
  const attack = origin.energy - 1
  const conquest = attack > target.energy

  const newTarget = conquest
    ? { ...target, owner: origin.owner, energy: attack - target.energy }
    : { ...target, energy: Math.max(1, target.energy - attack) }

  return {
    type: conquest ? 'conquest' : 'wear',
    changes: [
      { row: from.row, col: from.col, cell: { ...origin, energy: 1 } },
      { row: to.row, col: to.col, cell: newTarget },
    ],
  }
}

/**
 * Refuerza la casilla propia `to` en el instante de `clock` con la máxima energía que quepa,
 * dejando al menos 1 en el origen: min(origen - 1, 15 - destino).
 * Lanza un Error si el movimiento no es un refuerzo válido.
 */
export function transferEnergy(board, from, to, clock) {
  const { origin, target } = assertMove(
    board, from, to, clock, 'transfer', 'El destino no es propio: no es un refuerzo.',
  )
  const amount = Math.min(origin.energy - 1, MAX_ENERGY - target.energy)

  return {
    type: 'transfer',
    amount,
    changes: [
      { row: from.row, col: from.col, cell: { ...origin, energy: origin.energy - amount } },
      { row: to.row, col: to.col, cell: { ...target, energy: target.energy + amount } },
    ],
  }
}

/**
 * Valida y resuelve el movimiento de `player` en el instante de `clock`: ataque o refuerzo
 * según el destino. Devuelve { ok: true, type, changes, ... } o el error de validateMove.
 */
export function playMove(board, player, from, to, clock) {
  const validation = validateMove(board, player, from, to, clock)
  if (!validation.ok) return validation
  const result =
    validation.type === 'attack'
      ? attackCell(board, from, to, clock)
      : transferEnergy(board, from, to, clock)
  return { ok: true, ...result }
}
