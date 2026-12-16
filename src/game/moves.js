// Movimientos de NumWars (sección 4 de la propuesta): ataque (conquista o desgaste)
// y refuerzo. Las funciones son puras: no mutan el tablero y devuelven solo las
// casillas que cambian, como lista de { row, col, cell }, lista para aplicarla con
// applyChanges() o enviarla al servidor.
//
// Todas reciben `tick`, el tick del instante del movimiento (currentTick). Antes de
// validar y resolver, se materializa la energía regenerada de las dos casillas, y
// las casillas cambiadas guardan lastTick = tick.

import { MAX_ENERGY, OWNER, isInside, getCell } from './board.js'
import { materializeCell } from './energy.js'

export const MOVE_ERROR = Object.freeze({
  INVALID_PLAYER: 'INVALID_PLAYER',
  OUT_OF_BOUNDS: 'OUT_OF_BOUNDS',
  NOT_ADJACENT: 'NOT_ADJACENT',
  NOT_OWNER: 'NOT_OWNER',
  NOT_ENOUGH_ENERGY: 'NOT_ENOUGH_ENERGY',
  TARGET_FULL: 'TARGET_FULL',
  NO_EFFECT: 'NO_EFFECT',
})

const REASON = {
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

// Valida con las casillas ya materializadas en `tick`.
// Devuelve { ok: true, type, origin, target } o un error.
function check(board, player, from, to, tick) {
  if (player !== OWNER.BLUE && player !== OWNER.ORANGE) return fail(MOVE_ERROR.INVALID_PLAYER)
  if (!isInside(from.row, from.col) || !isInside(to.row, to.col)) {
    return fail(MOVE_ERROR.OUT_OF_BOUNDS)
  }
  if (!isAdjacent(from, to)) return fail(MOVE_ERROR.NOT_ADJACENT)

  const origin = materializeCell(getCell(board, from.row, from.col), tick)
  const target = materializeCell(getCell(board, to.row, to.col), tick)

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
 * Comprueba si `player` puede mover de `from` a `to` en el tick `tick`.
 * Devuelve { ok: true, type: 'attack' | 'transfer' } o { ok: false, code, reason }.
 * Lanza RangeError si `tick` no es un entero ≥ 0.
 */
export function validateMove(board, player, from, to, tick) {
  const result = check(board, player, from, to, tick)
  return result.ok ? { ok: true, type: result.type } : result
}

// Valida el movimiento como lo haría el dueño del origen, comprueba que es del tipo
// esperado y devuelve las dos casillas materializadas.
function assertMove(board, from, to, tick, expectedType, message) {
  const { owner } = getCell(board, from.row, from.col)
  const result = check(board, owner, from, to, tick)
  if (!result.ok) throw new Error(result.reason)
  if (result.type !== expectedType) throw new Error(message)
  return result
}

/**
 * Ataca la casilla `to` (neutral o rival) desde `from` en el tick `tick`.
 * El origen se queda con 1.
 * - Conquista (ataque > defensa): el destino pasa al atacante con ataque - defensa.
 * - Desgaste (ataque ≤ defensa): el destino queda con max(1, defensa - ataque).
 * Lanza un Error si el movimiento no es un ataque válido.
 */
export function attackCell(board, from, to, tick) {
  const { origin, target } = assertMove(
    board, from, to, tick, 'attack', 'El destino es propio: no es un ataque.',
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
 * Refuerza la casilla propia `to` en el tick `tick` con la máxima energía que quepa,
 * dejando al menos 1 en el origen: min(origen - 1, 15 - destino).
 * Lanza un Error si el movimiento no es un refuerzo válido.
 */
export function transferEnergy(board, from, to, tick) {
  const { origin, target } = assertMove(
    board, from, to, tick, 'transfer', 'El destino no es propio: no es un refuerzo.',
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
 * Valida y resuelve el movimiento de `player` en el tick `tick`: ataque o refuerzo
 * según el destino. Devuelve { ok: true, type, changes, ... } o el error de validateMove.
 */
export function playMove(board, player, from, to, tick) {
  const validation = validateMove(board, player, from, to, tick)
  if (!validation.ok) return validation
  const result =
    validation.type === 'attack'
      ? attackCell(board, from, to, tick)
      : transferEnergy(board, from, to, tick)
  return { ok: true, ...result }
}
