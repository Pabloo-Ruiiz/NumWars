// Puntuación y final de partida (sección 5 de la propuesta).
// Puntos = territorios propios × 5 + suma de su energía efectiva.

import { OWNER } from './board.js'
import { currentTick, effectiveEnergy } from './energy.js'

export const TERRITORY_POINTS = 5

/**
 * Puntuación de los dos jugadores con la energía efectiva en `tick`.
 * Devuelve { blue: { territories, energy, points }, orange: { ... } }.
 */
export function calculateScore(board, tick) {
  const totals = {
    [OWNER.BLUE]: { territories: 0, energy: 0 },
    [OWNER.ORANGE]: { territories: 0, energy: 0 },
  }

  for (const cell of board.cells) {
    const total = totals[cell.owner]
    if (!total) continue // neutral
    total.territories++
    total.energy += effectiveEnergy(cell, tick)
  }

  const withPoints = ({ territories, energy }) => ({
    territories,
    energy,
    points: territories * TERRITORY_POINTS + energy,
  })

  return {
    blue: withPoints(totals[OWNER.BLUE]),
    orange: withPoints(totals[OWNER.ORANGE]),
  }
}

/**
 * Estado del final de la partida en el instante `now` (ms).
 * - Si un jugador se ha quedado sin territorios, gana el otro ('elimination').
 * - Si now ≥ endsAt, gana la puntuación más alta ('time'), calculada en el tick
 *   final, que incluye la recarga del segundo 90. Con empate, winner es null.
 * - Si no, { finished: false }.
 */
export function determineWinner(board, now, startsAt, endsAt) {
  const scores = calculateScore(board, currentTick(now, startsAt, endsAt))
  const { blue, orange } = scores

  if (blue.territories === 0 || orange.territories === 0) {
    const winner = blue.territories === 0 ? OWNER.ORANGE : OWNER.BLUE
    return { finished: true, reason: 'elimination', winner, scores }
  }

  if (now < endsAt) return { finished: false }

  let winner = null
  if (blue.points > orange.points) winner = OWNER.BLUE
  else if (orange.points > blue.points) winner = OWNER.ORANGE
  return { finished: true, reason: 'time', winner, scores }
}
