import { describe, it, expect, vi } from 'vitest'
import {
  INITIAL_ENERGY,
  MAX_ENERGY,
  MIN_DEFENSE,
  MAX_DEFENSE,
  GENERATOR_RATE,
  OWNER,
  MODE,
  getModeConfig,
  isGenerator,
  isInside,
  toIndex,
  fromIndex,
  getCell,
  setCell,
  applyChanges,
  mulberry32,
  createBoard,
} from '../../src/game/board.js'

const duel = createBoard(MODE.DUEL, mulberry32(2024))
const ffa = createBoard(MODE.FFA, mulberry32(2024))

describe('constantes', () => {
  it('tienen los valores del diseño', () => {
    expect(INITIAL_ENERGY).toBe(10)
    expect(MAX_ENERGY).toBe(15)
    expect(MIN_DEFENSE).toBe(1)
    expect(MAX_DEFENSE).toBe(5)
    expect(OWNER).toEqual({
      NEUTRAL: 'neutral',
      BLUE: 'blue',
      PURPLE: 'purple',
      ORANGE: 'orange',
      PINK: 'pink',
    })
    expect(MODE).toEqual({ DUEL: 'duel', FFA: 'ffa' })
  })
})

describe('getModeConfig', () => {
  it('duel: 7 × 7, azul y naranja en (0,0) y (6,6), 180°, 90 s', () => {
    expect(getModeConfig('duel')).toEqual({
      mode: 'duel',
      size: 7,
      players: ['blue', 'orange'],
      starts: { blue: { row: 0, col: 0 }, orange: { row: 6, col: 6 } },
      symmetry: 180,
      generators: [
        { row: 1, col: 5 },
        { row: 5, col: 1 },
      ],
      durationMs: 90_000,
    })
  })

  it('ffa: 9 × 9, cuatro jugadores en las esquinas en sentido horario, 90°, 120 s', () => {
    expect(getModeConfig('ffa')).toEqual({
      mode: 'ffa',
      size: 9,
      players: ['blue', 'purple', 'orange', 'pink'],
      starts: {
        blue: { row: 0, col: 0 },
        purple: { row: 0, col: 8 },
        orange: { row: 8, col: 8 },
        pink: { row: 8, col: 0 },
      },
      symmetry: 90,
      generators: [
        { row: 2, col: 4 },
        { row: 4, col: 6 },
        { row: 6, col: 4 },
        { row: 4, col: 2 },
      ],
      durationMs: 120_000,
    })
  })

  it('la configuración no se puede modificar', () => {
    const config = getModeConfig('duel')
    expect(Object.isFrozen(config)).toBe(true)
    expect(Object.isFrozen(config.players)).toBe(true)
    expect(Object.isFrozen(config.starts.blue)).toBe(true)
  })

  it('lanza RangeError con un modo desconocido', () => {
    expect(() => getModeConfig('battle-royale')).toThrow(RangeError)
    expect(() => getModeConfig(undefined)).toThrow(RangeError)
  })
})

describe('isInside', () => {
  it('duel: acepta 0..6 y rechaza el resto', () => {
    expect(isInside(duel, 0, 0)).toBe(true)
    expect(isInside(duel, 6, 6)).toBe(true)
    expect(isInside(duel, 3, 5)).toBe(true)
    expect(isInside(duel, -1, 0)).toBe(false)
    expect(isInside(duel, 0, -1)).toBe(false)
    expect(isInside(duel, 7, 0)).toBe(false)
    expect(isInside(duel, 0, 7)).toBe(false)
  })

  it('ffa: acepta 0..8 y rechaza los bordes exteriores del 9 × 9', () => {
    expect(isInside(ffa, 8, 8)).toBe(true)
    expect(isInside(ffa, 7, 0)).toBe(true)
    expect(isInside(ffa, 9, 0)).toBe(false)
    expect(isInside(ffa, 0, 9)).toBe(false)
    expect(isInside(ffa, -1, 8)).toBe(false)
  })

  it('rechaza coordenadas no enteras', () => {
    expect(isInside(duel, 1.5, 0)).toBe(false)
    expect(isInside(duel, 0, '1')).toBe(false)
  })
})

describe('toIndex y fromIndex', () => {
  it('duel: el índice es row * 7 + col', () => {
    expect(toIndex(duel, 0, 0)).toBe(0)
    expect(toIndex(duel, 0, 6)).toBe(6)
    expect(toIndex(duel, 1, 0)).toBe(7)
    expect(toIndex(duel, 3, 3)).toBe(24)
    expect(toIndex(duel, 6, 6)).toBe(48)
    expect(fromIndex(duel, 10)).toEqual({ row: 1, col: 3 })
  })

  it('ffa: el índice es row * 9 + col', () => {
    expect(toIndex(ffa, 1, 0)).toBe(9)
    expect(toIndex(ffa, 4, 4)).toBe(40)
    expect(toIndex(ffa, 8, 8)).toBe(80)
    expect(fromIndex(ffa, 10)).toEqual({ row: 1, col: 1 })
  })

  it('fromIndex es la inversa de toIndex en todas las casillas de los dos modos', () => {
    for (const board of [duel, ffa]) {
      for (let index = 0; index < board.cells.length; index++) {
        const { row, col } = fromIndex(board, index)
        expect(toIndex(board, row, col)).toBe(index)
      }
    }
  })

  it('lanzan RangeError fuera del tablero', () => {
    expect(() => toIndex(duel, 7, 0)).toThrow(RangeError)
    expect(() => toIndex(duel, 0, -1)).toThrow(RangeError)
    expect(() => toIndex(ffa, 9, 0)).toThrow(RangeError)
    expect(() => fromIndex(duel, -1)).toThrow(RangeError)
    expect(() => fromIndex(duel, 49)).toThrow(RangeError)
    expect(() => fromIndex(ffa, 81)).toThrow(RangeError)
    expect(() => fromIndex(duel, 2.5)).toThrow(RangeError)
  })
})

describe('getCell y setCell', () => {
  const board = createBoard(MODE.DUEL, mulberry32(1))

  it('getCell devuelve la casilla de (row, col)', () => {
    expect(getCell(board, 0, 0)).toBe(board.cells[0])
    expect(getCell(board, 2, 3)).toBe(board.cells[17])
    expect(getCell(ffa, 2, 3)).toBe(ffa.cells[21])
  })

  it('setCell devuelve un tablero nuevo con la casilla modificada', () => {
    const next = setCell(board, 2, 3, { owner: OWNER.BLUE, energy: 7 })
    expect(getCell(next, 2, 3)).toEqual({ ...board.cells[17], owner: 'blue', energy: 7 })
  })

  it('setCell conserva el modo, el tamaño y los jugadores', () => {
    const next = setCell(ffa, 8, 8, { energy: 3 })
    expect(next.mode).toBe('ffa')
    expect(next.size).toBe(9)
    expect(next.players).toEqual(ffa.players)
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
  const board = createBoard(MODE.DUEL, mulberry32(1))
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

// Comprobaciones comunes a los dos modos.
function expectNeutralDefenses(board, expectedCount) {
  const neutral = board.cells.filter((cell) => cell.owner === OWNER.NEUTRAL)
  expect(neutral).toHaveLength(expectedCount)
  for (const cell of neutral) {
    expect(Number.isInteger(cell.energy)).toBe(true)
    expect(cell.energy).toBeGreaterThanOrEqual(1)
    expect(cell.energy).toBeLessThanOrEqual(5)
    expect(cell.lastTick).toBe(0)
    expect(cell.version).toBe(0)
  }
}

describe('createBoard: duel', () => {
  it('guarda el modo, el tamaño y los jugadores', () => {
    expect(duel.mode).toBe('duel')
    expect(duel.size).toBe(7)
    expect(duel.players).toEqual(['blue', 'orange'])
  })

  it('tiene 7 × 7 = 49 casillas', () => {
    expect(duel.cells).toHaveLength(49)
  })

  it('el azul empieza en (0,0) y el naranja en (6,6) con 10 de energía', () => {
    expect(getCell(duel, 0, 0)).toEqual({ owner: 'blue', energy: 10, lastTick: 0, version: 0 })
    expect(getCell(duel, 6, 6)).toEqual({ owner: 'orange', energy: 10, lastTick: 0, version: 0 })
  })

  it('las otras 47 casillas son neutrales con defensa entre 1 y 5', () => {
    expectNeutralDefenses(duel, 47)
  })

  it('es simétrico por rotación de 180°: (f, c) = (6 - f, 6 - c)', () => {
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 7; col++) {
        expect(getCell(duel, row, col).energy).toBe(getCell(duel, 6 - row, 6 - col).energy)
      }
    }
  })

  it('cada casilla es un objeto distinto (la simétrica no se comparte)', () => {
    expect(new Set(duel.cells).size).toBe(49)
  })

  it('solo sortea 24 defensas: 23 parejas neutrales y el centro', () => {
    const rng = vi.fn(mulberry32(5))
    createBoard(MODE.DUEL, rng)
    expect(rng).toHaveBeenCalledTimes(24)
  })

  it('la misma semilla da el mismo tablero', () => {
    expect(createBoard(MODE.DUEL, mulberry32(99))).toEqual(createBoard(MODE.DUEL, mulberry32(99)))
  })

  it('semillas distintas dan tableros distintos', () => {
    expect(createBoard(MODE.DUEL, mulberry32(1))).not.toEqual(createBoard(MODE.DUEL, mulberry32(2)))
  })

  it('usa todo el rango de defensas con los valores extremos del generador', () => {
    expect(getCell(createBoard(MODE.DUEL, () => 0), 3, 3).energy).toBe(1)
    expect(getCell(createBoard(MODE.DUEL, () => 0.999999), 3, 3).energy).toBe(5)
  })

  it('con la misma semilla genera el mismo tablero que la versión de 2 jugadores', () => {
    // Fila 0 del tablero de la semilla 2024 antes de generalizar a dos modos.
    expect(duel.cells.slice(0, 7).map((cell) => cell.energy)).toEqual([10, 5, 4, 4, 4, 3, 4])
  })
})

describe('createBoard: ffa (todos contra todos)', () => {
  it('guarda el modo, el tamaño y los jugadores', () => {
    expect(ffa.mode).toBe('ffa')
    expect(ffa.size).toBe(9)
    expect(ffa.players).toEqual(['blue', 'purple', 'orange', 'pink'])
  })

  it('tiene 9 × 9 = 81 casillas', () => {
    expect(ffa.cells).toHaveLength(81)
  })

  it('cada jugador empieza en su esquina con 10 de energía', () => {
    const start = (owner) => ({ owner, energy: 10, lastTick: 0, version: 0 })
    expect(getCell(ffa, 0, 0)).toEqual(start('blue'))
    expect(getCell(ffa, 0, 8)).toEqual(start('purple'))
    expect(getCell(ffa, 8, 8)).toEqual(start('orange'))
    expect(getCell(ffa, 8, 0)).toEqual(start('pink'))
  })

  it('las otras 77 casillas son neutrales con defensa entre 1 y 5', () => {
    expectNeutralDefenses(ffa, 77)
  })

  it('es simétrico por rotación de 90°: (f, c) = (c, 8 - f) = (8 - f, 8 - c) = (8 - c, f)', () => {
    for (let row = 0; row < 9; row++) {
      for (let col = 0; col < 9; col++) {
        const energy = getCell(ffa, row, col).energy
        expect(getCell(ffa, col, 8 - row).energy).toBe(energy)
        expect(getCell(ffa, 8 - row, 8 - col).energy).toBe(energy)
        expect(getCell(ffa, 8 - col, row).energy).toBe(energy)
      }
    }
  })

  it('cada casilla es un objeto distinto', () => {
    expect(new Set(ffa.cells).size).toBe(81)
  })

  it('solo sortea 20 defensas: 19 grupos de 4 neutrales y el centro', () => {
    const rng = vi.fn(mulberry32(5))
    createBoard(MODE.FFA, rng)
    expect(rng).toHaveBeenCalledTimes(20)
  })

  it('la misma semilla da el mismo tablero', () => {
    expect(createBoard(MODE.FFA, mulberry32(99))).toEqual(createBoard(MODE.FFA, mulberry32(99)))
  })

  it('semillas distintas dan tableros distintos', () => {
    expect(createBoard(MODE.FFA, mulberry32(1))).not.toEqual(createBoard(MODE.FFA, mulberry32(2)))
  })

  it('lanza RangeError con un modo desconocido', () => {
    expect(() => createBoard('solo', mulberry32(1))).toThrow(RangeError)
  })
})

describe('generadores (sección 6)', () => {
  const distance = (a, b) => Math.abs(a.row - b.row) + Math.abs(a.col - b.col)
  const key = ({ row, col }) => `${row},${col}`

  it('recuperan 2 por tick', () => {
    expect(GENERATOR_RATE).toBe(2)
  })

  it('duel tiene 2 y ffa 4, y la configuración no se puede modificar', () => {
    expect(getModeConfig(MODE.DUEL).generators).toHaveLength(2)
    expect(getModeConfig(MODE.FFA).generators).toHaveLength(4)
    expect(Object.isFrozen(getModeConfig(MODE.FFA).generators)).toBe(true)
    expect(Object.isFrozen(getModeConfig(MODE.FFA).generators[0])).toBe(true)
  })

  it('son simétricos: girar el tablero (180° o 90°) deja el mismo conjunto', () => {
    for (const mode of [MODE.DUEL, MODE.FFA]) {
      const { size, symmetry, generators } = getModeConfig(mode)
      const last = size - 1
      const rotate =
        symmetry === 90
          ? ({ row, col }) => ({ row: col, col: last - row })
          : ({ row, col }) => ({ row: last - row, col: last - col })
      expect(new Set(generators.map(rotate).map(key))).toEqual(new Set(generators.map(key)))
    }
  })

  it('duel: cada generador está a la misma distancia de azul y de naranja', () => {
    const { starts, generators } = getModeConfig(MODE.DUEL)
    for (const at of generators) {
      expect(distance(at, starts.blue)).toBe(6)
      expect(distance(at, starts.orange)).toBe(6)
    }
  })

  it('ffa: cada jugador tiene 2 generadores a 6 pasos, compartidos con sus vecinos', () => {
    const { starts, generators } = getModeConfig(MODE.FFA)
    for (const start of Object.values(starts)) {
      expect(generators.filter((at) => distance(at, start) === 6)).toHaveLength(2)
    }
  })

  it('empiezan neutrales y con la misma defensa (son un grupo de simetría)', () => {
    for (const mode of [MODE.DUEL, MODE.FFA]) {
      const board = createBoard(mode, mulberry32(7))
      const cells = getModeConfig(mode).generators.map(({ row, col }) => getCell(board, row, col))
      expect(cells.every((cell) => cell.owner === OWNER.NEUTRAL)).toBe(true)
      expect(new Set(cells.map((cell) => cell.energy)).size).toBe(1)
    }
  })

  it('isGenerator reconoce los generadores del modo del tablero', () => {
    const duel = createBoard(MODE.DUEL, mulberry32(1))
    const ffa = createBoard(MODE.FFA, mulberry32(1))
    expect(isGenerator(duel, 1, 5)).toBe(true)
    expect(isGenerator(duel, 5, 1)).toBe(true)
    expect(isGenerator(duel, 2, 4)).toBe(false)
    expect(isGenerator(duel, 0, 0)).toBe(false)
    expect(isGenerator(ffa, 2, 4)).toBe(true)
    expect(isGenerator(ffa, 4, 2)).toBe(true)
    expect(isGenerator(ffa, 1, 5)).toBe(false)
    expect(isGenerator(ffa, 4, 4)).toBe(false)
  })

  it('isGenerator lanza RangeError si el tablero no tiene un modo válido', () => {
    expect(() => isGenerator({ mode: 'solo', size: 7, cells: [] }, 1, 5)).toThrow(RangeError)
  })
})
