import { describe, it, expect, vi } from 'vitest'
import {
  BOARD_SIZE,
  CELL_COUNT,
  INITIAL_ENERGY,
  MAX_ENERGY,
  MIN_DEFENSE,
  MAX_DEFENSE,
  OWNER,
  BLUE_START,
  ORANGE_START,
  isInside,
  toIndex,
  fromIndex,
  getCell,
  setCell,
  applyChanges,
  mulberry32,
  createBoard,
} from '../../src/game/board.js'

describe('constantes', () => {
  it('tienen los valores del diseño', () => {
    expect(BOARD_SIZE).toBe(7)
    expect(CELL_COUNT).toBe(49)
    expect(INITIAL_ENERGY).toBe(10)
    expect(MAX_ENERGY).toBe(15)
    expect(MIN_DEFENSE).toBe(1)
    expect(MAX_DEFENSE).toBe(5)
    expect(OWNER).toEqual({ NEUTRAL: 'neutral', BLUE: 'blue', ORANGE: 'orange' })
    expect(BLUE_START).toEqual({ row: 0, col: 0 })
    expect(ORANGE_START).toEqual({ row: 6, col: 6 })
  })
})

describe('isInside', () => {
  it('acepta las coordenadas del tablero', () => {
    expect(isInside(0, 0)).toBe(true)
    expect(isInside(6, 6)).toBe(true)
    expect(isInside(3, 5)).toBe(true)
  })

  it('rechaza coordenadas fuera de límites o no enteras', () => {
    expect(isInside(-1, 0)).toBe(false)
    expect(isInside(0, -1)).toBe(false)
    expect(isInside(7, 0)).toBe(false)
    expect(isInside(0, 7)).toBe(false)
    expect(isInside(1.5, 0)).toBe(false)
    expect(isInside(0, '1')).toBe(false)
  })
})

describe('toIndex y fromIndex', () => {
  it('calcula el índice como row * 7 + col', () => {
    expect(toIndex(0, 0)).toBe(0)
    expect(toIndex(0, 6)).toBe(6)
    expect(toIndex(1, 0)).toBe(7)
    expect(toIndex(3, 3)).toBe(24)
    expect(toIndex(6, 6)).toBe(48)
  })

  it('fromIndex es la inversa de toIndex en todas las casillas', () => {
    for (let index = 0; index < CELL_COUNT; index++) {
      const { row, col } = fromIndex(index)
      expect(toIndex(row, col)).toBe(index)
    }
    expect(fromIndex(10)).toEqual({ row: 1, col: 3 })
  })

  it('lanzan RangeError fuera del tablero', () => {
    expect(() => toIndex(7, 0)).toThrow(RangeError)
    expect(() => toIndex(0, -1)).toThrow(RangeError)
    expect(() => fromIndex(-1)).toThrow(RangeError)
    expect(() => fromIndex(49)).toThrow(RangeError)
    expect(() => fromIndex(2.5)).toThrow(RangeError)
  })
})

describe('getCell y setCell', () => {
  const board = createBoard(mulberry32(1))

  it('getCell devuelve la casilla de (row, col)', () => {
    expect(getCell(board, 0, 0)).toBe(board.cells[0])
    expect(getCell(board, 2, 3)).toBe(board.cells[17])
  })

  it('setCell devuelve un tablero nuevo con la casilla modificada', () => {
    const next = setCell(board, 2, 3, { owner: OWNER.BLUE, energy: 7 })
    expect(getCell(next, 2, 3)).toEqual({ ...board.cells[17], owner: 'blue', energy: 7 })
  })

  it('setCell no muta el tablero ni la casilla originales', () => {
    const before = structuredClone(board)
    const next = setCell(board, 2, 3, { energy: 9 })
    expect(board).toEqual(before)
    expect(next).not.toBe(board)
    expect(next.cells).not.toBe(board.cells)
    expect(getCell(next, 2, 3)).not.toBe(getCell(board, 2, 3))
  })

  it('setCell reutiliza las casillas que no cambian', () => {
    const next = setCell(board, 2, 3, { energy: 9 })
    expect(next.cells[0]).toBe(board.cells[0])
    expect(next.cells[48]).toBe(board.cells[48])
  })

  it('lanzan RangeError con coordenadas inválidas', () => {
    expect(() => getCell(board, 7, 0)).toThrow(RangeError)
    expect(() => setCell(board, 0, 7, { energy: 1 })).toThrow(RangeError)
  })
})

describe('applyChanges', () => {
  const board = createBoard(mulberry32(1))
  const changes = [
    { row: 0, col: 0, cell: { owner: 'blue', energy: 1, lastTick: 0, version: 0 } },
    { row: 0, col: 1, cell: { owner: 'blue', energy: 6, lastTick: 0, version: 0 } },
  ]

  it('sustituye las casillas indicadas', () => {
    const next = applyChanges(board, changes)
    expect(getCell(next, 0, 0)).toEqual(changes[0].cell)
    expect(getCell(next, 0, 1)).toEqual(changes[1].cell)
  })

  it('no muta el tablero original y reutiliza las demás casillas', () => {
    const before = structuredClone(board)
    const next = applyChanges(board, changes)
    expect(board).toEqual(before)
    expect(next.cells).not.toBe(board.cells)
    expect(next.cells[48]).toBe(board.cells[48])
  })

  it('sin cambios devuelve un tablero equivalente', () => {
    expect(applyChanges(board, [])).toEqual(board)
  })

  it('lanza RangeError si algún cambio está fuera del tablero', () => {
    expect(() => applyChanges(board, [{ row: 7, col: 0, cell: {} }])).toThrow(RangeError)
  })
})

describe('mulberry32', () => {
  it('devuelve números en [0, 1)', () => {
    const rng = mulberry32(42)
    for (let i = 0; i < 1000; i++) {
      const n = rng()
      expect(n).toBeGreaterThanOrEqual(0)
      expect(n).toBeLessThan(1)
    }
  })

  it('la misma semilla da la misma secuencia', () => {
    const a = mulberry32(123)
    const b = mulberry32(123)
    for (let i = 0; i < 20; i++) expect(a()).toBe(b())
  })

  it('semillas distintas dan secuencias distintas', () => {
    const a = mulberry32(1)
    const b = mulberry32(2)
    const seqA = Array.from({ length: 5 }, a)
    const seqB = Array.from({ length: 5 }, b)
    expect(seqA).not.toEqual(seqB)
  })
})

describe('createBoard', () => {
  const board = createBoard(mulberry32(2024))

  it('tiene 7 × 7 = 49 casillas', () => {
    expect(board.cells).toHaveLength(49)
  })

  it('el azul empieza en (0,0) y el naranja en (6,6) con 10 de energía', () => {
    expect(getCell(board, 0, 0)).toEqual({ owner: 'blue', energy: 10, lastTick: 0, version: 0 })
    expect(getCell(board, 6, 6)).toEqual({ owner: 'orange', energy: 10, lastTick: 0, version: 0 })
  })

  it('las otras 47 casillas son neutrales con defensa entre 1 y 5', () => {
    const neutral = board.cells.filter((cell) => cell.owner === OWNER.NEUTRAL)
    expect(neutral).toHaveLength(47)
    for (const cell of neutral) {
      expect(Number.isInteger(cell.energy)).toBe(true)
      expect(cell.energy).toBeGreaterThanOrEqual(1)
      expect(cell.energy).toBeLessThanOrEqual(5)
      expect(cell.lastTick).toBe(0)
      expect(cell.version).toBe(0)
    }
  })

  it('es simétrico por rotación de 180°: (f, c) = (6 - f, 6 - c)', () => {
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 7; col++) {
        const cell = getCell(board, row, col)
        const mirror = getCell(board, 6 - row, 6 - col)
        expect(cell.energy).toBe(mirror.energy)
      }
    }
  })

  it('cada casilla es un objeto distinto (la simétrica no se comparte)', () => {
    expect(new Set(board.cells).size).toBe(49)
  })

  it('solo sortea 24 defensas: 23 parejas neutrales y el centro', () => {
    const rng = vi.fn(mulberry32(5))
    createBoard(rng)
    expect(rng).toHaveBeenCalledTimes(24)
  })

  it('la misma semilla da el mismo tablero', () => {
    expect(createBoard(mulberry32(99))).toEqual(createBoard(mulberry32(99)))
  })

  it('semillas distintas dan tableros distintos', () => {
    expect(createBoard(mulberry32(1))).not.toEqual(createBoard(mulberry32(2)))
  })

  it('usa todo el rango de defensas con los valores extremos del generador', () => {
    const low = createBoard(() => 0)
    const high = createBoard(() => 0.999999)
    expect(getCell(low, 3, 3).energy).toBe(1)
    expect(getCell(high, 3, 3).energy).toBe(5)
  })
})
