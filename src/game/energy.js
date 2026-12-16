// Regeneración de energía con reloj compartido (sección 12 de la propuesta).
// Todos los tiempos son números en ms (por ejemplo, Date.now() corregido con el
// desfase del servidor), para poder testear sin relojes reales.

import { GENERATOR_RATE, getCell, isGenerator, MAX_ENERGY, OWNER } from './board.js'

/** Cada TICK_MS las casillas con dueño recuperan 1 de energía (los generadores, 2). */
export const TICK_MS = 3000

/**
 * Tick actual: floor((now - startsAt) / 3000), limitado al final de la partida.
 * Antes de empezar vale 0. En endsAt incluye la recarga del último instante.
 */
export function currentTick(now, startsAt, endsAt) {
  const elapsed = Math.min(now, endsAt) - startsAt
  return Math.max(0, Math.floor(elapsed / TICK_MS))
}

/** Energía que recupera por tick la casilla (row, col): 2 si es un generador y 1 si no. */
export function regenRate(board, row, col) {
  return isGenerator(board, row, col) ? GENERATOR_RATE : 1
}

/**
 * Energía real de la casilla en `tick`: energy + rate × (tick - lastTick), con máximo 15.
 * `rate` es lo que recupera por tick (1, o 2 en un generador: ver regenRate).
 * Las neutrales no regeneran. Un tick anterior a lastTick no resta nada.
 */
export function effectiveEnergy(cell, tick, rate = 1) {
  if (cell.owner === OWNER.NEUTRAL) return cell.energy
  return Math.min(MAX_ENERGY, cell.energy + rate * Math.max(0, tick - cell.lastTick))
}

/** Energía real de la casilla (row, col) del tablero en `tick`, con su ritmo de recarga. */
export function cellEnergy(board, row, col, tick) {
  return effectiveEnergy(getCell(board, row, col), tick, regenRate(board, row, col))
}

/**
 * Devuelve una copia de la casilla con la energía regenerada hasta `tick` ya sumada
 * (al ritmo `rate`) y lastTick actualizado. Se usa antes de modificar una casilla. lastTick nunca
 * retrocede. Lanza RangeError si `tick` no es un entero ≥ 0.
 */
export function materializeCell(cell, tick, rate = 1) {
  if (!Number.isInteger(tick) || tick < 0) {
    throw new RangeError(`Tick no válido: ${tick}`)
  }
  return {
    ...cell,
    energy: effectiveEnergy(cell, tick, rate),
    lastTick: Math.max(cell.lastTick, tick),
  }
}
