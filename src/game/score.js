// Puntuación, clasificación y final de partida (sección 5 de la propuesta).
// Puntos = territorios propios × 5 + suma de su energía efectiva.
// Sirve para los dos modos: los jugadores salen de board.players.

import { cellEnergy, currentTick } from './energy.js'

export const TERRITORY_POINTS = 5

/**
 * Puntuación de cada jugador de la partida con la energía efectiva en `tick`.
 * Devuelve { [player]: { territories, energy, points } } en el orden de board.players.
 */
export function calculateScore(board, tick) {
  const totals = Object.fromEntries(board.players.map((player) => [player, { territories: 0, energy: 0 }]))

  board.cells.forEach((cell, index) => {
    const total = totals[cell.owner]
    if (!total) return // neutral
    total.territories++
    total.energy += cellEnergy(board, Math.floor(index / board.size), index % board.size, tick)
  })

  return Object.fromEntries(
    Object.entries(totals).map(([player, { territories, energy }]) => [
      player,
      { territories, energy, points: territories * TERRITORY_POINTS + energy },
    ]),
  )
}

/**
 * Clasificación final: [{ player, position, points, eliminated }].
 * - Primero los no eliminados (con territorios), por puntos; con los mismos puntos
 *   comparten posición (1, 1, 3...).
 * - Después los eliminados (sin territorios), del último eliminado al primero.
 * `eliminationOrder` lista los jugadores en el orden en que fueron eliminados. Un
 * jugador sin territorios que no aparece en la lista cuenta como el último eliminado;
 * si son varios, comparten posición.
 */
export function rankPlayers(scores, eliminationOrder = []) {
  const entries = Object.entries(scores).map(([player, { territories, points }]) => ({
    player,
    points,
    eliminated: territories === 0,
  }))

  const alive = entries.filter((e) => !e.eliminated).sort((a, b) => b.points - a.points)

  // Clave de orden para los eliminados: los recién eliminados (fuera de la lista) primero,
  // y después los de la lista del último al primero.
  const latest = eliminationOrder.length
  const eliminationRank = (player) => {
    const index = eliminationOrder.indexOf(player)
    return index === -1 ? latest : index
  }
  const eliminated = entries
    .filter((e) => e.eliminated)
    .map((e) => ({ ...e, rank: eliminationRank(e.player) }))
    .sort((a, b) => b.rank - a.rank)

  const ranking = []
  alive.forEach((entry, i) => {
    const tied = i > 0 && alive[i - 1].points === entry.points
    ranking.push({ ...entry, position: tied ? ranking[i - 1].position : i + 1 })
  })
  eliminated.forEach(({ rank, ...entry }, i) => {
    const tied = i > 0 && eliminated[i - 1].rank === rank
    ranking.push({ ...entry, position: tied ? ranking.at(-1).position : ranking.length + 1 })
  })

  return ranking
}

/**
 * Estado del final de la partida en el instante `now` (ms).
 * - Si solo queda un jugador con territorios, la partida termina ('elimination').
 * - Si now ≥ endsAt, termina por tiempo ('time'), con la puntuación del tick final
 *   (incluye la recarga del último instante: segundo 90 en duel, 120 en ffa).
 * - Si no, { finished: false }.
 * Al terminar devuelve { finished, reason, winner, winners, ranking, scores }:
 * winners son los de la posición 1 y winner es el único ganador o null si hay empate.
 */
export function determineWinner(board, now, startsAt, endsAt, eliminationOrder = []) {
  const scores = calculateScore(board, currentTick(now, startsAt, endsAt))
  const alive = Object.values(scores).filter(({ territories }) => territories > 0)

  let reason
  if (alive.length <= 1) reason = 'elimination'
  else if (now >= endsAt) reason = 'time'
  else return { finished: false }

  const ranking = rankPlayers(scores, eliminationOrder)
  const winners = ranking.filter(({ position }) => position === 1).map(({ player }) => player)
  return {
    finished: true,
    reason,
    winner: winners.length === 1 ? winners[0] : null,
    winners,
    ranking,
    scores,
  }
}
