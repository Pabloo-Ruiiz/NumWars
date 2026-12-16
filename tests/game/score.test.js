import { describe, it, expect } from 'vitest'
import { createBoard, mulberry32, setCell, applyChanges, OWNER } from '../../src/game/board.js'
import { playMove } from '../../src/game/moves.js'
import { calculateScore, determineWinner, TERRITORY_POINTS } from '../../src/game/score.js'

const { BLUE, ORANGE, NEUTRAL } = OWNER

const START = 1_000_000
const END = START + 90_000
const t = (tick) => ({ now: START + tick * 3000, startsAt: START, endsAt: END })

// Tablero todo neutral (defensa 1) con las casillas indicadas:
// [[row, col, owner, energy, lastTick = 0], ...]
function boardWith(cells) {
  let board = createBoard(() => 0)
  board = setCell(board, 0, 0, { owner: NEUTRAL, energy: 1 })
  board = setCell(board, 6, 6, { owner: NEUTRAL, energy: 1 })
  for (const [row, col, owner, energy, lastTick = 0] of cells) {
    board = setCell(board, row, col, { owner, energy, lastTick })
  }
  return board
}

// Ejemplo de la sección 5: azul 5 territorios / 21 de energía, naranja 4 / 24.
const section5 = boardWith([
  [0, 0, BLUE, 5], [0, 1, BLUE, 4], [0, 2, BLUE, 4], [1, 0, BLUE, 4], [1, 1, BLUE, 4],
  [6, 6, ORANGE, 6], [6, 5, ORANGE, 6], [5, 6, ORANGE, 6], [5, 5, ORANGE, 6],
])

describe('calculateScore', () => {
  it('5 puntos por territorio', () => {
    expect(TERRITORY_POINTS).toBe(5)
  })

  it('ejemplo de la sección 5: azul 46, naranja 44', () => {
    expect(calculateScore(section5, 0)).toEqual({
      blue: { territories: 5, energy: 21, points: 46 },
      orange: { territories: 4, energy: 24, points: 44 },
    })
  })

  it('las casillas neutrales no suman a nadie', () => {
    const board = boardWith([[0, 0, BLUE, 3], [3, 3, NEUTRAL, 5]])
    expect(calculateScore(board, 0)).toEqual({
      blue: { territories: 1, energy: 3, points: 8 },
      orange: { territories: 0, energy: 0, points: 0 },
    })
  })

  it('usa la energía efectiva en el tick indicado, con máximo 15', () => {
    const board = boardWith([[0, 0, BLUE, 5], [0, 1, BLUE, 14], [6, 6, ORANGE, 10, 3]])
    // Tick 5: azul 5 + 5 = 10 y min(15, 14 + 5) = 15; naranja 10 + (5 - 3) = 12.
    expect(calculateScore(board, 5)).toEqual({
      blue: { territories: 2, energy: 25, points: 35 },
      orange: { territories: 1, energy: 12, points: 17 },
    })
  })

  describe('secuencia de la sección 6', () => {
    // Tablero real con la casilla de la derecha del azul con defensa 2.
    const initial = setCell(createBoard(mulberry32(6)), 0, 1, { energy: 2 })

    it('0 s: cada facción tiene 1 territorio con 10 de energía y 15 puntos', () => {
      const score = calculateScore(initial, 0)
      expect(score.blue).toEqual({ territories: 1, energy: 10, points: 15 })
      expect(score.orange).toEqual({ territories: 1, energy: 10, points: 15 })
    })

    it('antes de 3 s: el azul ataca a la derecha (defensa 2) → territorios 1 y 7, 18 puntos', () => {
      const move = playMove(initial, BLUE, { row: 0, col: 0 }, { row: 0, col: 1 }, t(0))
      const board = applyChanges(initial, move.changes)
      expect(calculateScore(board, 0).blue).toEqual({ territories: 2, energy: 8, points: 18 })
    })

    it('3 s: recarga global → territorios 2 y 8, 20 puntos', () => {
      const move = playMove(initial, BLUE, { row: 0, col: 0 }, { row: 0, col: 1 }, t(0))
      const board = applyChanges(initial, move.changes)
      expect(calculateScore(board, 1).blue).toEqual({ territories: 2, energy: 10, points: 20 })
      expect(calculateScore(board, 1).orange).toEqual({ territories: 1, energy: 11, points: 16 })
    })
  })
})

describe('determineWinner', () => {
  it('la partida sigue si no ha acabado el tiempo y los dos tienen territorios', () => {
    expect(determineWinner(section5, START + 45_000, START, END)).toEqual({ finished: false })
    expect(determineWinner(section5, END - 1, START, END)).toEqual({ finished: false })
  })

  it('al acabar el tiempo gana la puntuación más alta (ejemplo de la sección 5)', () => {
    // Todas las casillas tienen lastTick 30: en el tick final no regeneran.
    let board = section5
    for (const [row, col] of [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [6, 6], [6, 5], [5, 6], [5, 5]]) {
      board = setCell(board, row, col, { lastTick: 30 })
    }
    expect(determineWinner(board, END, START, END)).toEqual({
      finished: true,
      reason: 'time',
      winner: BLUE,
      scores: {
        blue: { territories: 5, energy: 21, points: 46 },
        orange: { territories: 4, energy: 24, points: 44 },
      },
    })
  })

  it('incluye la recarga del segundo 90 antes de calcular el resultado', () => {
    // Tick 29: azul 2 × 5 + 5 + 5 = 20; naranja 5 + 15 = 20 (empate).
    // Tick 30: el azul recarga (+2) y el naranja ya está a 15 → azul 22, naranja 20.
    const board = boardWith([[0, 0, BLUE, 5, 29], [0, 1, BLUE, 5, 29], [6, 6, ORANGE, 15, 29]])
    expect(calculateScore(board, 29).blue.points).toBe(calculateScore(board, 29).orange.points)
    const result = determineWinner(board, END, START, END)
    expect(result).toMatchObject({ finished: true, reason: 'time', winner: BLUE })
    expect(result.scores.blue.points).toBe(22)
    expect(result.scores.orange.points).toBe(20)
  })

  it('si se calcula más tarde, el resultado es el mismo que en el segundo 90', () => {
    const board = boardWith([[0, 0, BLUE, 5, 29], [0, 1, BLUE, 5, 29], [6, 6, ORANGE, 15, 29]])
    expect(determineWinner(board, END + 3_600_000, START, END)).toEqual(
      determineWinner(board, END, START, END),
    )
  })

  it('gana el naranja si tiene más puntos', () => {
    const board = boardWith([[0, 0, BLUE, 3, 30], [6, 6, ORANGE, 9, 30]])
    expect(determineWinner(board, END, START, END)).toMatchObject({
      finished: true,
      reason: 'time',
      winner: ORANGE,
    })
  })

  it('con las mismas puntuaciones es empate (winner null)', () => {
    const board = boardWith([[0, 0, BLUE, 7, 30], [6, 6, ORANGE, 7, 30]])
    expect(determineWinner(board, END, START, END)).toEqual({
      finished: true,
      reason: 'time',
      winner: null,
      scores: {
        blue: { territories: 1, energy: 7, points: 12 },
        orange: { territories: 1, energy: 7, points: 12 },
      },
    })
  })

  it('el jugador que conquista el último territorio rival gana inmediatamente', () => {
    const board = boardWith([[0, 0, BLUE, 4], [0, 1, BLUE, 2]])
    // A los 10 s es el tick 3: energía (4 + 3) + (2 + 3) = 12 → 2 × 5 + 12 = 22.
    expect(determineWinner(board, START + 10_000, START, END)).toEqual({
      finished: true,
      reason: 'elimination',
      winner: BLUE,
      scores: {
        blue: { territories: 2, energy: 12, points: 22 },
        orange: { territories: 0, energy: 0, points: 0 },
      },
    })
  })

  it('también puede ganar el naranja por eliminación', () => {
    const board = boardWith([[6, 6, ORANGE, 2]])
    expect(determineWinner(board, START, START, END)).toMatchObject({
      finished: true,
      reason: 'elimination',
      winner: ORANGE,
    })
  })

  it('la eliminación tiene prioridad aunque ya haya acabado el tiempo', () => {
    const board = boardWith([[6, 6, ORANGE, 2]])
    expect(determineWinner(board, END + 5000, START, END)).toMatchObject({
      reason: 'elimination',
      winner: ORANGE,
    })
  })

  it('una partida real conquistada en el ataque final termina por eliminación', () => {
    // Azul con 15 junto al único territorio naranja (defensa 3): lo conquista.
    const board = boardWith([[6, 5, BLUE, 15], [6, 6, ORANGE, 3]])
    const now = START + 6000 // tick 2: naranja 3 + 2 = 5, azul a 15
    const tick = 2
    const move = playMove(board, BLUE, { row: 6, col: 5 }, { row: 6, col: 6 }, t(tick))
    expect(move.type).toBe('conquest')
    const result = determineWinner(applyChanges(board, move.changes), now, START, END)
    expect(result).toMatchObject({ finished: true, reason: 'elimination', winner: BLUE })
  })

  it('no modifica el tablero', () => {
    const before = structuredClone(section5)
    determineWinner(section5, END, START, END)
    expect(section5).toEqual(before)
  })
})
