// Regeneración de energía con reloj compartido (sección 12 de la propuesta).
// Todos los tiempos son números en ms (por ejemplo, Date.now() corregido con el
// desfase del servidor), para poder testear sin relojes reales.

import { MAX_ENERGY, OWNER } from './board.js'

/** Cada TICK_MS las casillas con dueño recuperan 1 de energía. */
export const TICK_MS = 3000

/**
 * Tick actual: floor((now - startsAt) / 3000), limitado al final de la partida.
 * Antes de empezar vale 0. En endsAt incluye la recarga del último instante.
 */
export function currentTick(now, startsAt, endsAt) {
  const elapsed = Math.min(now, endsAt) - startsAt
  return Math.max(0, Math.floor(elapsed / TICK_MS))
}

/**
 * Energía real de la casilla en `tick`: energy + (tick - lastTick), con máximo 15.
 * Las neutrales no regeneran. Un tick anterior a lastTick no resta nada.
 */
export function effectiveEnergy(cell, tick) {
  if (cell.owner === OWNER.NEUTRAL) return cell.energy
  return Math.min(MAX_ENERGY, cell.energy + Math.max(0, tick - cell.lastTick))
}

/**
 * Devuelve una copia de la casilla con la energía regenerada hasta `tick` ya sumada
 * y lastTick actualizado. Se usa antes de modificar una casilla. lastTick nunca
 * retrocede. Lanza RangeError si `tick` no es un entero ≥ 0.
 */
export function materializeCell(cell, tick) {
  if (!Number.isInteger(tick) || tick < 0) {
    throw new RangeError(`Tick no válido: ${tick}`)
  }
  return {
    ...cell,
    energy: effectiveEnergy(cell, tick),
    lastTick: Math.max(cell.lastTick, tick),
  }
}
