import { describe, it, expect } from 'vitest'
import { createBoard, mulberry32, setCell, applyChanges, OWNER, MODE } from '../../src/game/board.js'
import { playMove } from '../../src/game/moves.js'
import {
  calculateScore,
  rankPlayers,
  determineWinner,
  TERRITORY_POINTS,
} from '../../src/game/score.js'

const { BLUE, ORANGE, NEUTRAL } = OWNER

const START = 1_000_000
const END = START + 90_000
const t = (tick) => ({ now: START + tick * 3000, startsAt: START, endsAt: END })

// Tablero todo neutral (defensa 1) con las casillas indicadas:
// [[row, col, owner, energy, lastTick = 0], ...]
function boardWith(cells) {
  let board = createBoard(MODE.DUEL, () => 0)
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
    const initial = setCell(createBoard(MODE.DUEL, mulberry32(6)), 0, 1, { energy: 2 })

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
      winners: [BLUE],
      ranking: [
        { player: BLUE, position: 1, points: 46, eliminated: false },
        { player: ORANGE, position: 2, points: 44, eliminated: false },
      ],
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
      winners: [BLUE, ORANGE],
      ranking: [
        { player: BLUE, position: 1, points: 12, eliminated: false },
        { player: ORANGE, position: 1, points: 12, eliminated: false },
      ],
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
      winners: [BLUE],
      ranking: [
        { player: BLUE, position: 1, points: 22, eliminated: false },
        { player: ORANGE, position: 2, points: 0, eliminated: true },
      ],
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

describe('rankPlayers', () => {
  const score = (points, territories = 1) => ({ territories, energy: 0, points })

  it('ordena por puntos a los no eliminados', () => {
    const scores = { blue: score(30), purple: score(50), orange: score(10), pink: score(40) }
    expect(rankPlayers(scores)).toEqual([
      { player: 'purple', position: 1, points: 50, eliminated: false },
      { player: 'pink', position: 2, points: 40, eliminated: false },
      { player: 'blue', position: 3, points: 30, eliminated: false },
      { player: 'orange', position: 4, points: 10, eliminated: false },
    ])
  })

  it('los empatados comparten posición y la siguiente se salta', () => {
    const scores = { blue: score(30), purple: score(50), orange: score(30), pink: score(10) }
    expect(rankPlayers(scores).map(({ player, position }) => [player, position])).toEqual([
      ['purple', 1],
      ['blue', 2],
      ['orange', 2],
      ['pink', 4],
    ])
  })

  it('empate en la posición 1', () => {
    const scores = { blue: score(40), purple: score(40), orange: score(20), pink: score(10) }
    const ranking = rankPlayers(scores)
    expect(ranking.filter((p) => p.position === 1).map((p) => p.player)).toEqual(['blue', 'purple'])
    expect(ranking[2]).toMatchObject({ player: 'orange', position: 3 })
  })

  it('los eliminados van al final, del último eliminado al primero', () => {
    const scores = {
      blue: score(0, 0),
      purple: score(20),
      orange: score(0, 0),
      pink: score(0, 0),
    }
    // Orden de eliminación: primero el naranja, después el azul y por último el rosa.
    expect(rankPlayers(scores, ['orange', 'blue', 'pink'])).toEqual([
      { player: 'purple', position: 1, points: 20, eliminated: false },
      { player: 'pink', position: 2, points: 0, eliminated: true },
      { player: 'blue', position: 3, points: 0, eliminated: true },
      { player: 'orange', position: 4, points: 0, eliminated: true },
    ])
  })

  it('un eliminado nunca supera a un superviviente aunque tenga menos puntos', () => {
    const scores = { blue: score(5), purple: score(0, 0), orange: score(90), pink: score(60) }
    expect(rankPlayers(scores, ['purple']).at(-1)).toMatchObject({
      player: 'purple',
      position: 4,
      eliminated: true,
    })
  })

  it('un eliminado que aún no está en la lista cuenta como el último eliminado', () => {
    const scores = { blue: score(0, 0), purple: score(20), orange: score(0, 0), pink: score(30) }
    // El naranja ya estaba en la lista; el azul acaba de quedarse sin territorios.
    expect(rankPlayers(scores, ['orange']).map(({ player, position }) => [player, position])).toEqual([
      ['pink', 1],
      ['purple', 2],
      ['blue', 3],
      ['orange', 4],
    ])
  })

  it('varios eliminados a la vez que no están en la lista comparten posición', () => {
    const scores = { blue: score(0, 0), purple: score(20), orange: score(0, 0), pink: score(0, 0) }
    expect(rankPlayers(scores, ['pink']).map(({ player, position }) => [player, position])).toEqual([
      ['purple', 1],
      ['blue', 2],
      ['orange', 2],
      ['pink', 4],
    ])
  })

  it('ignora en la lista a jugadores que no son de la partida', () => {
    const scores = { blue: score(10), orange: score(0, 0) }
    expect(rankPlayers(scores, ['pink', 'orange'])).toEqual([
      { player: 'blue', position: 1, points: 10, eliminated: false },
      { player: 'orange', position: 2, points: 0, eliminated: true },
    ])
  })
})

describe('modo todos contra todos (9 × 9)', () => {
  const { PURPLE, PINK } = OWNER
  const END_FFA = START + 120_000

  // Tablero 9 × 9 todo neutral (defensa 1) con las casillas indicadas
  // (las esquinas también quedan neutrales salvo que se indiquen).
  function ffaWith(cells) {
    let board = createBoard(MODE.FFA, () => 0)
    for (const [row, col] of [[0, 0], [0, 8], [8, 8], [8, 0]]) {
      board = setCell(board, row, col, { owner: NEUTRAL, energy: 1 })
    }
    for (const [row, col, owner, energy, lastTick = 0] of cells) {
      board = setCell(board, row, col, { owner, energy, lastTick })
    }
    return board
  }

  it('al empezar, los cuatro jugadores tienen 15 puntos', () => {
    const scores = calculateScore(createBoard(MODE.FFA, mulberry32(3)), 0)
    expect(Object.keys(scores)).toEqual([BLUE, PURPLE, ORANGE, PINK])
    for (const player of [BLUE, PURPLE, ORANGE, PINK]) {
      expect(scores[player]).toEqual({ territories: 1, energy: 10, points: 15 })
    }
  })

  it('calcula la puntuación de los cuatro', () => {
    const board = ffaWith([
      [0, 0, BLUE, 5], [0, 1, BLUE, 4],
      [0, 8, PURPLE, 9],
      [8, 8, ORANGE, 3], [8, 7, ORANGE, 3], [7, 8, ORANGE, 3],
      [8, 0, PINK, 12],
    ])
    expect(calculateScore(board, 0)).toEqual({
      blue: { territories: 2, energy: 9, points: 19 },
      purple: { territories: 1, energy: 9, points: 14 },
      orange: { territories: 3, energy: 9, points: 24 },
      pink: { territories: 1, energy: 12, points: 17 },
    })
  })

  const fourAlive = [[0, 0, BLUE, 5], [0, 8, PURPLE, 5], [8, 8, ORANGE, 5], [8, 0, PINK, 5]]

  it('la partida sigue mientras quedan dos o más jugadores', () => {
    expect(determineWinner(ffaWith(fourAlive), START + 60_000, START, END_FFA)).toEqual({
      finished: false,
    })
  })

  it('un jugador eliminado no termina la partida', () => {
    const board = ffaWith([[0, 0, BLUE, 5], [0, 8, PURPLE, 5], [8, 8, ORANGE, 5]])
    expect(determineWinner(board, START + 60_000, START, END_FFA, [PINK])).toEqual({
      finished: false,
    })
  })

  it('con varias eliminaciones la partida sigue si quedan dos', () => {
    const board = ffaWith([[0, 0, BLUE, 5], [8, 8, ORANGE, 5]])
    expect(determineWinner(board, START + 60_000, START, END_FFA, [PINK, PURPLE]).finished).toBe(false)
  })

  it('el último superviviente gana antes de tiempo y los eliminados quedan en orden inverso', () => {
    const board = ffaWith([[4, 4, ORANGE, 5]])
    const result = determineWinner(board, START + 60_000, START, END_FFA, [PINK, BLUE, PURPLE])
    expect(result).toMatchObject({
      finished: true,
      reason: 'elimination',
      winner: ORANGE,
      winners: [ORANGE],
    })
    expect(result.ranking.map(({ player, position }) => [player, position])).toEqual([
      [ORANGE, 1],
      [PURPLE, 2],
      [BLUE, 3],
      [PINK, 4],
    ])
  })

  it('a los 120 s gana la puntuación más alta, con los eliminados al final', () => {
    const board = ffaWith([[0, 0, BLUE, 5, 40], [0, 8, PURPLE, 9, 40], [8, 8, ORANGE, 2, 40]])
    const result = determineWinner(board, END_FFA, START, END_FFA, [PINK])
    expect(result).toMatchObject({ finished: true, reason: 'time', winner: PURPLE })
    expect(result.ranking.map(({ player, position }) => [player, position])).toEqual([
      [PURPLE, 1],
      [BLUE, 2],
      [ORANGE, 3],
      [PINK, 4],
    ])
  })

  it('incluye la recarga del segundo 120 (tick 40)', () => {
    // Tick 39: azul 2 × 5 + 5 + 5 = 20, violeta 5 + 15 = 20.
    // Tick 40: el azul recarga +2 → 22; el violeta ya está a 15 → 20.
    const board = ffaWith([
      [0, 0, BLUE, 5, 39], [0, 1, BLUE, 5, 39],
      [0, 8, PURPLE, 15, 39],
      [8, 8, ORANGE, 1, 39],
    ])
    const result = determineWinner(board, END_FFA, START, END_FFA, [PINK])
    expect(result.scores.blue.points).toBe(22)
    expect(result.scores.purple.points).toBe(20)
    expect(result.winner).toBe(BLUE)
  })

  it('empate en la posición 1 entre dos jugadores', () => {
    const board = ffaWith([
      [0, 0, BLUE, 7, 40], [0, 8, PURPLE, 7, 40], [8, 8, ORANGE, 2, 40], [8, 0, PINK, 1, 40],
    ])
    const result = determineWinner(board, END_FFA, START, END_FFA)
    expect(result).toMatchObject({
      finished: true,
      reason: 'time',
      winner: null,
      winners: [BLUE, PURPLE],
    })
    expect(result.ranking.map(({ player, position }) => [player, position])).toEqual([
      [BLUE, 1],
      [PURPLE, 1],
      [ORANGE, 3],
      [PINK, 4],
    ])
  })

  it('el resultado no cambia si se calcula más tarde', () => {
    const board = ffaWith(fourAlive)
    expect(determineWinner(board, END_FFA + 60_000, START, END_FFA, [])).toEqual(
      determineWinner(board, END_FFA, START, END_FFA, []),
    )
  })
})

describe('generadores en la puntuación', () => {
  it('la energía de un generador propio cuenta con su recarga de 2 por tick', () => {
    // (1,5) es un generador del duel; (2,2) es una casilla normal.
    const board = boardWith([[1, 5, BLUE, 3], [2, 2, ORANGE, 3]])
    const scores = calculateScore(board, 4)
    expect(scores[BLUE]).toEqual({ territories: 1, energy: 11, points: TERRITORY_POINTS + 11 })
    expect(scores[ORANGE]).toEqual({ territories: 1, energy: 7, points: TERRITORY_POINTS + 7 })
  })
})
