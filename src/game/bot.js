// Bot del entrenamiento (nivel medio). Juega con las mismas reglas que una persona: solo
// hace movimientos que playMove() acepta. En cada turno prueba todos sus movimientos legales
// y elige el que deja el tablero con mejor valoración para él (búsqueda de un paso con una
// valoración que mira las amenazas del siguiente). Para que sea de nivel medio, no siempre
// acierta: a veces elige otro movimiento que también le mejora la posición, aunque no sea el
// mejor (BOT_ACCURACY), y mueve a un ritmo parecido al de una persona (BOT_MOVE_MS).
//
// Valoración de una casilla con dueño («valor»):
//   5 por territorio + energía + bonus si es generador + recarga que aún puede ganar.
// - Las propias suman su valor; si un rival vecino puede conquistarla en su próximo
//   movimiento (ataque = energía del rival - 1 > energía propia), se descuenta lo que se
//   perdería: la casilla y lo que ganaría el rival con ella.
// - Las de los rivales restan su valor ponderado: en duelo todo; con más jugadores, menos,
//   para que el bot también se expanda en vez de atacar solo.
// Las funciones son puras: no mutan el tablero y el azar entra solo por `rng`.

import { MAX_ENERGY, OWNER, applyChanges, fromIndex, isGenerator, isInside } from './board.js'
import { TICK_MS, cellEnergy, currentTick, regenRate } from './energy.js'
import { playMove } from './moves.js'

/** Pesos de la valoración del tablero. */
export const BOT_WEIGHTS = Object.freeze({
  territory: 5, // lo mismo que vale un territorio en la puntuación
  generator: 6, // un generador recarga el doble: vale más que una casilla normal
  regen: 0.5, // energía que la casilla aún puede recuperar antes del final
  threat: 0.8, // probabilidad estimada de perder una casilla amenazada por un rival vecino
})

/** Cada cuánto mueve un bot de nivel medio (ms): a un ritmo parecido al de una persona. */
export const BOT_MOVE_MS = 1500

/**
 * Probabilidad de elegir el mejor movimiento. El resto de las veces elige al azar entre los
 * que mejoran su posición (no hace jugadas que le perjudiquen, pero deja pasar ocasiones).
 */
export const BOT_ACCURACY = 0.6

/** Mejora mínima para mover: si ningún movimiento mejora la posición, el bot espera. */
const MIN_GAIN = 1e-6
/** Ruido para desempatar movimientos iguales sin repetir siempre el mismo. */
const NOISE = 1e-3

const STEPS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
]

// Vecinos dentro del tablero de la casilla `index`, como índices.
function neighbors(board, index) {
  const { row, col } = fromIndex(board, index)
  return STEPS.filter(([dr, dc]) => isInside(board, row + dr, col + dc)).map(
    ([dr, dc]) => (row + dr) * board.size + col + dc,
  )
}

/**
 * Valoración del tablero para `player` en `tick`, con `ticksLeft` recargas por delante.
 * Cuanto mayor, mejor para el jugador (ver la cabecera del archivo).
 */
export function evaluateBoard(board, player, tick, ticksLeft) {
  const energy = board.cells.map((_, index) => {
    const { row, col } = fromIndex(board, index)
    return cellEnergy(board, row, col, tick)
  })
  const rivals = board.players.length - 1
  const rivalWeight = 1 / Math.sqrt(rivals)

  let value = 0
  board.cells.forEach(({ owner }, index) => {
    if (owner === OWNER.NEUTRAL) return
    const { row, col } = fromIndex(board, index)
    const rate = regenRate(board, row, col)
    let worth =
      BOT_WEIGHTS.territory +
      energy[index] +
      (isGenerator(board, row, col) ? BOT_WEIGHTS.generator : 0) +
      BOT_WEIGHTS.regen * Math.min(MAX_ENERGY - energy[index], rate * ticksLeft)

    if (owner !== player) {
      value -= rivalWeight * worth
      return
    }
    // Amenaza: el ataque más fuerte que un rival vecino podría lanzar contra esta casilla.
    const strongest = Math.max(
      0,
      ...neighbors(board, index)
        .filter((n) => board.cells[n].owner !== player && board.cells[n].owner !== OWNER.NEUTRAL)
        .map((n) => energy[n] - 1),
    )
    // Perderla cuesta su valor y además se lo da al rival.
    if (strongest > energy[index]) worth -= BOT_WEIGHTS.threat * worth * (1 + rivalWeight)
    value += worth
  })
  return value
}

/**
 * Movimientos legales de `player` en el instante de `clock`, ya resueltos:
 * [{ from, to, type, changes }]. Vacío si no puede mover (o si la partida ha terminado).
 */
export function legalMoves(board, player, clock) {
  const moves = []
  board.cells.forEach(({ owner }, index) => {
    if (owner !== player) return
    const from = fromIndex(board, index)
    for (const [dr, dc] of STEPS) {
      const to = { row: from.row + dr, col: from.col + dc }
      if (!isInside(board, to.row, to.col)) continue
      const move = playMove(board, player, from, to, clock)
      if (move.ok) moves.push({ from, to, type: move.type, changes: move.changes })
    }
  })
  return moves
}

/**
 * Elige el movimiento de `player` (un bot) en el instante de `clock`.
 * Devuelve { from, to, type, changes }: con probabilidad BOT_ACCURACY el mejor movimiento y,
 * si no, uno al azar de los que mejoran su posición. null si no puede mover o si ningún
 * movimiento mejora su posición (entonces espera a recargar).
 * `rng` (números en [0, 1)) desempata movimientos iguales y decide cuándo se equivoca.
 */
export function chooseBotMove(board, player, clock, rng = Math.random) {
  const moves = legalMoves(board, player, clock)
  if (moves.length === 0) return null

  const tick = currentTick(clock.now, clock.startsAt, clock.endsAt)
  const ticksLeft = Math.max(0, Math.floor((clock.endsAt - clock.now) / TICK_MS))
  const current = evaluateBoard(board, player, tick, ticksLeft)

  let best = null
  const improving = []
  for (const move of moves) {
    const value = evaluateBoard(applyChanges(board, move.changes), player, tick, ticksLeft)
    const ranked = value + rng() * NOISE // el ruido solo ordena; la mejora se mide sin él
    if (!best || ranked > best.ranked) best = { move, value, ranked }
    if (value - current > MIN_GAIN) improving.push(move)
  }
  if (improving.length === 0) return null
  if (rng() < BOT_ACCURACY) return best.move
  return improving[Math.floor(rng() * improving.length)]
}
