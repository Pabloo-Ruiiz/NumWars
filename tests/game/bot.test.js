import { describe, it, expect } from 'vitest'
import { createBoard, setCell, applyChanges, getCell, OWNER, MODE } from '../../src/game/board.js'
import { TICK_MS } from '../../src/game/energy.js'
import { BOT_WEIGHTS, BOT_MOVE_MS, BOT_ACCURACY, evaluateBoard, legalMoves, chooseBotMove } from '../../src/game/bot.js'

const { BLUE, ORANGE, PURPLE, PINK, NEUTRAL } = OWNER

// Reloj de la partida: empieza en START y dura 90 s. t(tick) es el instante de ese tick.
const START = 1_000_000
const END = START + 90_000
const t = (tick) => ({ now: START + tick * TICK_MS, startsAt: START, endsAt: END })

// Tablero de pruebas (duelo): todo neutral con defensa 1, azul y naranja con 1 en sus
// esquinas, más las casillas indicadas. cells: [[row, col, owner, energy], ...]
function boardWith(cells, mode = MODE.DUEL) {
  const base = createBoard(mode, () => 0)
  const corners = base.cells
    .map((cell, index) => [cell, index])
    .filter(([cell]) => cell.owner !== NEUTRAL)
    .reduce((board, [, index]) => {
      const row = Math.floor(index / board.size)
      return setCell(board, row, index % board.size, { energy: 1 })
    }, base)
  return cells.reduce(
    (board, [row, col, owner, energy]) => setCell(board, row, col, { owner, energy }),
    corners,
  )
}

const at = (row, col) => ({ row, col })
const zero = () => 0

describe('constantes del bot', () => {
  it('el territorio vale lo mismo que en la puntuación; nivel medio: 1,5 s por movimiento y 60% de acierto', () => {
    expect(BOT_WEIGHTS.territory).toBe(5)
    expect(BOT_MOVE_MS).toBe(1500)
    expect(BOT_ACCURACY).toBe(0.6)
    expect(Object.isFrozen(BOT_WEIGHTS)).toBe(true)
  })
})

describe('evaluateBoard', () => {
  it('con posiciones simétricas y sin recargas por delante vale 0', () => {
    const board = boardWith([
      [0, 0, BLUE, 10],
      [6, 6, ORANGE, 10],
    ])
    expect(evaluateBoard(board, BLUE, 0, 0)).toBe(0)
  })

  it('las neutrales no cuentan', () => {
    const empty = boardWith([])
    const withDefense = boardWith([[3, 3, NEUTRAL, 5]])
    expect(evaluateBoard(withDefense, BLUE, 0, 0)).toBe(evaluateBoard(empty, BLUE, 0, 0))
  })

  it('suma la recarga que aún puede ganar cada casilla, con el máximo de 15', () => {
    // Azul 14: le cabe 1 más (0,5). Naranja 10: con 3 ticks recupera 3 (1,5).
    const board = boardWith([
      [0, 0, BLUE, 14],
      [6, 6, ORANGE, 10],
    ])
    expect(evaluateBoard(board, BLUE, 0, 3)).toBe(5 + 14 + 0.5 - (5 + 10 + 1.5))
  })

  it('un generador propio vale el bonus extra y recarga el doble', () => {
    const plain = boardWith([[2, 2, BLUE, 5]])
    const generator = boardWith([[1, 5, BLUE, 5]])
    // Con 2 ticks: normal recupera 2 (1 punto); generador, 4 (2 puntos).
    expect(evaluateBoard(generator, BLUE, 0, 2) - evaluateBoard(plain, BLUE, 0, 2)).toBe(
      BOT_WEIGHTS.generator + 1,
    )
  })

  it('una casilla propia amenazada por un rival vecino pierde valor', () => {
    // Naranja con 10 ataca con 9 > 2: amenaza. Con 3 ataca con 2, que no supera 2: no.
    const threatened = boardWith([
      [3, 3, BLUE, 2],
      [3, 4, ORANGE, 10],
    ])
    const safe = boardWith([
      [3, 3, BLUE, 2],
      [3, 4, ORANGE, 3],
    ])
    // Azul (0,0) suma 6 y naranja (6,6) resta 6 en los dos tableros.
    // Amenazada: 7 - 0,8 × 7 × (1 + 1) = -4,2 (pierde la casilla y se la da al rival).
    expect(evaluateBoard(threatened, BLUE, 0, 0)).toBeCloseTo(6 - 4.2 - 15 - 6, 10)
    expect(evaluateBoard(safe, BLUE, 0, 0)).toBe(6 + 7 - 8 - 6)
  })

  it('una casilla en una esquina solo mira sus vecinos dentro del tablero', () => {
    const board = boardWith([
      [0, 0, BLUE, 2],
      [0, 1, ORANGE, 10],
    ])
    // Azul (0,0) amenazada por naranja (0,1); naranja (6,6) con 1 sigue contando.
    const own = 5 + 2
    const expected = own - BOT_WEIGHTS.threat * own * 2 - (5 + 10) - (5 + 1)
    expect(evaluateBoard(board, BLUE, 0, 0)).toBeCloseTo(expected, 10)
  })

  it('con más rivales cada uno pesa menos (1 / raíz del número de rivales)', () => {
    const board = boardWith([], MODE.FFA)
    // Todos con 1 en su esquina: azul suma 6 y cada uno de los 3 rivales resta 6 / raíz(3).
    expect(board.players).toEqual([BLUE, PURPLE, ORANGE, PINK])
    expect(evaluateBoard(board, BLUE, 0, 0)).toBeCloseTo(6 - 3 * (6 / Math.sqrt(3)), 10)
  })

  it('usa la energía efectiva del tick (con la recarga ya sumada)', () => {
    const board = boardWith([
      [0, 0, BLUE, 10],
      [6, 6, ORANGE, 10],
    ])
    // En el tick 2 las dos han recuperado 2: siguen empatadas.
    expect(evaluateBoard(board, BLUE, 2, 0)).toBe(0)
    const ahead = boardWith([
      [0, 0, BLUE, 10],
      [6, 6, ORANGE, 15],
    ])
    expect(evaluateBoard(ahead, BLUE, 2, 0)).toBe(5 + 12 - (5 + 15))
  })
})

describe('legalMoves', () => {
  it('lista los movimientos válidos de las casillas del jugador, ya resueltos', () => {
    const board = boardWith([[0, 0, BLUE, 10]])
    const moves = legalMoves(board, BLUE, t(0))
    expect(moves.map(({ to, type }) => [to, type])).toEqual([
      [at(1, 0), 'conquest'],
      [at(0, 1), 'conquest'],
    ])
    expect(moves[0].from).toEqual(at(0, 0))
    expect(getCell(applyChanges(board, moves[0].changes), 1, 0).owner).toBe(BLUE)
  })

  it('no incluye movimientos que las reglas rechazan', () => {
    // Con 1 de energía no puede mover.
    expect(legalMoves(boardWith([]), BLUE, t(0))).toEqual([])
  })

  it('incluye refuerzos entre casillas propias', () => {
    const board = boardWith([
      [0, 0, BLUE, 10],
      [0, 1, BLUE, 3],
    ])
    const transfers = legalMoves(board, BLUE, t(0)).filter(({ type }) => type === 'transfer')
    expect(transfers.map(({ from, to }) => [from, to])).toEqual([
      [at(0, 0), at(0, 1)],
      [at(0, 1), at(0, 0)],
    ])
  })

  it('si la partida ha terminado no hay movimientos', () => {
    const board = boardWith([[0, 0, BLUE, 10]])
    expect(legalMoves(board, BLUE, t(30))).toEqual([])
  })
})

describe('chooseBotMove', () => {
  it('conquista un generador antes que una casilla normal', () => {
    const board = boardWith([[1, 4, BLUE, 10]])
    const move = chooseBotMove(board, BLUE, t(0), zero)
    expect([move.from, move.to, move.type]).toEqual([at(1, 4), at(1, 5), 'conquest'])
    expect(move.changes).toHaveLength(2)
  })

  it('refuerza una casilla amenazada en vez de expandirse', () => {
    const board = boardWith([
      [3, 3, BLUE, 2],
      [3, 4, ORANGE, 10],
      [3, 2, BLUE, 15],
    ])
    const move = chooseBotMove(board, BLUE, t(0), zero)
    expect([move.from, move.to, move.type]).toEqual([at(3, 2), at(3, 3), 'transfer'])
  })

  it('conquista una casilla rival que puede tomar', () => {
    const board = boardWith([
      [5, 6, BLUE, 10],
      [6, 6, ORANGE, 3],
    ])
    const move = chooseBotMove(board, BLUE, t(0), zero)
    expect([move.to, move.type]).toEqual([at(6, 6), 'conquest'])
  })

  it('espera (null) si ningún movimiento mejora su posición', () => {
    // Con 2 solo puede desgastar neutrales con 5: pierde energía y no gana nada.
    const board = boardWith([
      [0, 0, BLUE, 2],
      [0, 1, NEUTRAL, 5],
      [1, 0, NEUTRAL, 5],
    ])
    expect(chooseBotMove(board, BLUE, t(0), zero)).toBeNull()
  })

  it('devuelve null si no puede mover o si la partida ha terminado', () => {
    expect(chooseBotMove(boardWith([]), BLUE, t(0), zero)).toBeNull()
    expect(chooseBotMove(boardWith([[0, 0, BLUE, 10]]), BLUE, t(30), zero)).toBeNull()
  })

  it('el azar solo desempata: con dos movimientos iguales elige según rng', () => {
    // (1,0) y (0,1) son simétricos respecto al valor: el ruido decide.
    const board = boardWith([[0, 0, BLUE, 10]])
    const values = [0.9, 0.1, 0] // ruido de cada movimiento y, al final, acierta (0 < 0,6)
    const first = chooseBotMove(board, BLUE, t(0), () => values.shift())
    const other = [0.1, 0.9, 0]
    const second = chooseBotMove(board, BLUE, t(0), () => other.shift())
    expect(first.to).toEqual(at(1, 0))
    expect(second.to).toEqual(at(0, 1))
  })

  it('cuando falla (rng ≥ BOT_ACCURACY) elige al azar entre los movimientos que mejoran', () => {
    // Lo mejor es el generador (1,5); al fallar elige el primero de los que mejoran (0,4).
    const board = boardWith([[1, 4, BLUE, 10]])
    const best = chooseBotMove(board, BLUE, t(0), zero)
    const draws = [0, 0, 0, 0, BOT_ACCURACY, 0]
    const miss = chooseBotMove(board, BLUE, t(0), () => draws.shift() ?? 0)
    expect(best.to).toEqual(at(1, 5))
    expect([miss.to, miss.type]).toEqual([at(0, 4), 'conquest'])
  })

  it('cuando falla tampoco hace movimientos que no mejoran: si solo uno mejora, elige ese', () => {
    const board = boardWith([
      [0, 0, BLUE, 3],
      [0, 1, NEUTRAL, 1],
      [1, 0, NEUTRAL, 5],
    ])
    const miss = chooseBotMove(board, BLUE, t(0), () => 0.99)
    expect([miss.to, miss.type]).toEqual([at(0, 1), 'conquest'])
  })

  it('sin rng usa Math.random y sigue devolviendo un movimiento válido', () => {
    const board = boardWith([[0, 0, BLUE, 10]])
    const move = chooseBotMove(board, BLUE, t(0))
    expect(move.type).toBe('conquest')
  })

  it('no modifica el tablero que recibe', () => {
    const board = boardWith([[0, 0, BLUE, 10]])
    const copy = structuredClone(board)
    chooseBotMove(board, BLUE, t(0), zero)
    expect(board).toEqual(copy)
  })
})
