import { describe, it, expect } from 'vitest'
import { createBoard, getCell, setCell, applyChanges, OWNER, MODE } from '../../src/game/board.js'
import {
  MOVE_ERROR,
  isAdjacent,
  validateMove,
  attackCell,
  transferEnergy,
  playMove,
} from '../../src/game/moves.js'
import { effectiveEnergy, TICK_MS } from '../../src/game/energy.js'

const { BLUE, ORANGE, NEUTRAL } = OWNER

// Reloj de la partida: empieza en START y dura 90 s. t(tick) es el instante de ese tick.
const START = 1_000_000
const END = START + 90_000
const t = (tick) => ({ now: START + tick * TICK_MS, startsAt: START, endsAt: END })

// Tablero de pruebas: todo neutral con defensa 1, azul y naranja con 1 en sus
// esquinas (para que nadie esté eliminado), más las casillas indicadas.
// cells: [[row, col, owner, energy], ...]
function boardWith(cells) {
  const board = createBoard(MODE.DUEL, () => 0)
  return cells.reduce(
    (current, [row, col, owner, energy]) => setCell(current, row, col, { owner, energy }),
    setCell(setCell(board, 0, 0, { energy: 1 }), 6, 6, { energy: 1 }),
  )
}

const at = (row, col) => ({ row, col })

// Energía y propietario de una casilla tras aplicar los cambios.
function after(board, result, row, col) {
  const { owner, energy } = getCell(applyChanges(board, result.changes), row, col)
  return { owner, energy }
}

describe('isAdjacent', () => {
  it('acepta arriba, abajo, izquierda y derecha', () => {
    expect(isAdjacent(at(3, 3), at(2, 3))).toBe(true)
    expect(isAdjacent(at(3, 3), at(4, 3))).toBe(true)
    expect(isAdjacent(at(3, 3), at(3, 2))).toBe(true)
    expect(isAdjacent(at(3, 3), at(3, 4))).toBe(true)
  })

  it('rechaza diagonales, la misma casilla y casillas lejanas', () => {
    expect(isAdjacent(at(3, 3), at(4, 4))).toBe(false)
    expect(isAdjacent(at(3, 3), at(2, 2))).toBe(false)
    expect(isAdjacent(at(3, 3), at(3, 3))).toBe(false)
    expect(isAdjacent(at(3, 3), at(3, 5))).toBe(false)
    expect(isAdjacent(at(0, 0), at(6, 6))).toBe(false)
  })
})

describe('validateMove: movimiento', () => {
  const board = boardWith([
    [3, 3, BLUE, 10],
    [3, 4, ORANGE, 5],
    [0, 0, BLUE, 10],
  ])

  it('acepta un ataque a una casilla adyacente', () => {
    expect(validateMove(board, BLUE, at(3, 3), at(2, 3), t(0))).toEqual({ ok: true, type: 'attack' })
    expect(validateMove(board, BLUE, at(3, 3), at(3, 4), t(0))).toEqual({ ok: true, type: 'attack' })
  })

  it('acepta un refuerzo a una casilla propia adyacente', () => {
    const own = setCell(board, 2, 3, { owner: BLUE, energy: 4 })
    expect(validateMove(own, BLUE, at(3, 3), at(2, 3), t(0))).toEqual({ ok: true, type: 'transfer' })
  })

  it('rechaza una diagonal', () => {
    const result = validateMove(board, BLUE, at(3, 3), at(4, 4), t(0))
    expect(result.ok).toBe(false)
    expect(result.code).toBe(MOVE_ERROR.NOT_ADJACENT)
    expect(result.reason).toMatch(/adyacente/)
  })

  it('rechaza mover a la misma casilla', () => {
    expect(validateMove(board, BLUE, at(3, 3), at(3, 3), t(0)).code).toBe(MOVE_ERROR.NOT_ADJACENT)
  })

  it('rechaza coordenadas fuera de límites en origen o destino', () => {
    const fromOutside = validateMove(board, BLUE, at(-1, 0), at(0, 0), t(0))
    expect(fromOutside).toMatchObject({ ok: false, code: MOVE_ERROR.OUT_OF_BOUNDS })
    expect(fromOutside.reason).toMatch(/fuera del tablero/)
    expect(validateMove(board, BLUE, at(0, 6), at(0, 7), t(0)).code).toBe(MOVE_ERROR.OUT_OF_BOUNDS)
    expect(validateMove(board, BLUE, at(6, 0), at(7, 0), t(0)).code).toBe(MOVE_ERROR.OUT_OF_BOUNDS)
  })

  it('rechaza un origen neutral', () => {
    const result = validateMove(board, BLUE, at(2, 3), at(3, 3), t(0))
    expect(result).toMatchObject({ ok: false, code: MOVE_ERROR.NOT_OWNER })
    expect(result.reason).toMatch(/tuya/)
  })

  it('rechaza un origen rival', () => {
    expect(validateMove(board, BLUE, at(3, 4), at(2, 4), t(0)).code).toBe(MOVE_ERROR.NOT_OWNER)
    expect(validateMove(board, ORANGE, at(3, 3), at(2, 3), t(0)).code).toBe(MOVE_ERROR.NOT_OWNER)
  })

  it('rechaza un jugador que no es de la partida', () => {
    const result = validateMove(board, NEUTRAL, at(2, 3), at(1, 3), t(0))
    expect(result).toMatchObject({ ok: false, code: MOVE_ERROR.INVALID_PLAYER })
    expect(result.reason).toMatch(/Jugador/)
    // En duel solo juegan azul y naranja.
    expect(validateMove(board, OWNER.PURPLE, at(2, 3), at(1, 3), t(0)).code).toBe(
      MOVE_ERROR.INVALID_PLAYER,
    )
    expect(validateMove(board, OWNER.PINK, at(2, 3), at(1, 3), t(0)).code).toBe(
      MOVE_ERROR.INVALID_PLAYER,
    )
  })

  it('no modifica el tablero', () => {
    const before = structuredClone(board)
    validateMove(board, BLUE, at(3, 3), at(3, 4), t(0))
    expect(board).toEqual(before)
  })
})

describe('attackCell: conquista', () => {
  it('conquista una neutral: origen queda con 1 y destino con el sobrante', () => {
    // Ejemplo de la propuesta: [B 10] [N 3] → [B 1] [B 6]
    const board = boardWith([[3, 3, BLUE, 10], [3, 4, NEUTRAL, 3]])
    const result = attackCell(board, at(3, 3), at(3, 4), t(0))
    expect(result.type).toBe('conquest')
    expect(after(board, result, 3, 3)).toEqual({ owner: BLUE, energy: 1 })
    expect(after(board, result, 3, 4)).toEqual({ owner: BLUE, energy: 6 })
  })

  it('conquista una casilla rival', () => {
    const board = boardWith([[3, 3, ORANGE, 12], [2, 3, BLUE, 4]])
    const result = attackCell(board, at(3, 3), at(2, 3), t(0))
    expect(result.type).toBe('conquest')
    expect(after(board, result, 3, 3)).toEqual({ owner: ORANGE, energy: 1 })
    expect(after(board, result, 2, 3)).toEqual({ owner: ORANGE, energy: 7 })
  })

  it('conquista con el mínimo: ataque = defensa + 1 deja 1 de energía', () => {
    const board = boardWith([[3, 3, BLUE, 3], [3, 4, NEUTRAL, 1]])
    const result = attackCell(board, at(3, 3), at(3, 4), t(0))
    expect(result.type).toBe('conquest')
    expect(after(board, result, 3, 4)).toEqual({ owner: BLUE, energy: 1 })
  })

  it('devuelve solo las dos casillas que cambian, con el resto de campos intactos', () => {
    let board = boardWith([[3, 3, BLUE, 10], [3, 4, NEUTRAL, 3]])
    board = setCell(board, 3, 4, { version: 4, lastTick: 2 })
    const { changes } = attackCell(board, at(3, 3), at(3, 4), t(0))
    expect(changes).toEqual([
      { row: 3, col: 3, cell: { owner: BLUE, energy: 1, lastTick: 0, version: 0 } },
      { row: 3, col: 4, cell: { owner: BLUE, energy: 6, lastTick: 2, version: 4 } },
    ])
  })

  it('no modifica el tablero original', () => {
    const board = boardWith([[3, 3, BLUE, 10], [3, 4, NEUTRAL, 3]])
    const before = structuredClone(board)
    attackCell(board, at(3, 3), at(3, 4), t(0))
    expect(board).toEqual(before)
  })
})

describe('attackCell: desgaste', () => {
  it('ataque igual a la defensa: el destino queda con 1 y no cambia de dueño', () => {
    const board = boardWith([[3, 3, BLUE, 4], [3, 4, NEUTRAL, 3]])
    const result = attackCell(board, at(3, 3), at(3, 4), t(0))
    expect(result.type).toBe('wear')
    expect(after(board, result, 3, 3)).toEqual({ owner: BLUE, energy: 1 })
    expect(after(board, result, 3, 4)).toEqual({ owner: NEUTRAL, energy: 1 })
  })

  it('ataque inferior a la defensa: el destino pierde la energía del ataque', () => {
    const board = boardWith([[3, 3, BLUE, 3], [3, 4, ORANGE, 5]])
    const result = attackCell(board, at(3, 3), at(3, 4), t(0))
    expect(result.type).toBe('wear')
    expect(after(board, result, 3, 3)).toEqual({ owner: BLUE, energy: 1 })
    expect(after(board, result, 3, 4)).toEqual({ owner: ORANGE, energy: 3 })
  })

  it('15 contra 15: ataque 14, el rival queda con 1', () => {
    const board = boardWith([[3, 3, BLUE, 15], [3, 4, ORANGE, 15]])
    const result = attackCell(board, at(3, 3), at(3, 4), t(0))
    expect(result.type).toBe('wear')
    expect(after(board, result, 3, 3)).toEqual({ owner: BLUE, energy: 1 })
    expect(after(board, result, 3, 4)).toEqual({ owner: ORANGE, energy: 1 })
  })

  it('una defensa fuerte cae con dos ataques seguidos', () => {
    let board = boardWith([[3, 3, BLUE, 15], [3, 5, BLUE, 3], [3, 4, ORANGE, 15]])
    board = applyChanges(board, attackCell(board, at(3, 3), at(3, 4), t(0)).changes)
    const second = attackCell(board, at(3, 5), at(3, 4), t(0))
    expect(second.type).toBe('conquest')
    expect(after(board, second, 3, 4)).toEqual({ owner: BLUE, energy: 1 })
  })

  it('validateMove rechaza el ataque si el destino ya tiene 1 y no se conquista', () => {
    const board = boardWith([[3, 3, BLUE, 2], [3, 4, ORANGE, 1]])
    const result = validateMove(board, BLUE, at(3, 3), at(3, 4), t(0))
    expect(result).toMatchObject({ ok: false, code: MOVE_ERROR.NO_EFFECT })
    expect(result.reason).toMatch(/no tendría efecto/)
  })

  it('validateMove rechaza el ataque si el origen tiene 1', () => {
    const board = boardWith([[3, 3, BLUE, 1], [3, 4, NEUTRAL, 3]])
    const result = validateMove(board, BLUE, at(3, 3), at(3, 4), t(0))
    expect(result).toMatchObject({ ok: false, code: MOVE_ERROR.NOT_ENOUGH_ENERGY })
    expect(result.reason).toMatch(/al menos 2/)
  })

  it('attackCell lanza un error si el ataque no es válido', () => {
    const board = boardWith([[3, 3, BLUE, 1], [3, 4, NEUTRAL, 3]])
    expect(() => attackCell(board, at(3, 3), at(3, 4), t(0))).toThrow(/al menos 2/)
  })

  it('attackCell lanza un error si el destino es propio', () => {
    const board = boardWith([[3, 3, BLUE, 8], [3, 4, BLUE, 4]])
    expect(() => attackCell(board, at(3, 3), at(3, 4), t(0))).toThrow(/no es un ataque/)
  })
})

describe('transferEnergy', () => {
  it('transfiere la máxima energía posible dejando 1 en el origen', () => {
    // Ejemplo de la propuesta: [B 8] [B 4] → [B 1] [B 11]
    const board = boardWith([[3, 3, BLUE, 8], [3, 4, BLUE, 4]])
    const result = transferEnergy(board, at(3, 3), at(3, 4), t(0))
    expect(result).toMatchObject({ type: 'transfer', amount: 7 })
    expect(after(board, result, 3, 3)).toEqual({ owner: BLUE, energy: 1 })
    expect(after(board, result, 3, 4)).toEqual({ owner: BLUE, energy: 11 })
  })

  it('no supera el límite de 15', () => {
    // Ejemplo de la propuesta: origen 8 y destino 13 → solo pasan 2
    const board = boardWith([[3, 3, ORANGE, 8], [2, 3, ORANGE, 13]])
    const result = transferEnergy(board, at(3, 3), at(2, 3), t(0))
    expect(result.amount).toBe(2)
    expect(after(board, result, 3, 3)).toEqual({ owner: ORANGE, energy: 6 })
    expect(after(board, result, 2, 3)).toEqual({ owner: ORANGE, energy: 15 })
  })

  it('conserva la energía total', () => {
    const cases = [[8, 4], [8, 13], [15, 1], [2, 14], [10, 10]]
    for (const [origin, target] of cases) {
      const board = boardWith([[3, 3, BLUE, origin], [3, 4, BLUE, target]])
      const result = transferEnergy(board, at(3, 3), at(3, 4), t(0))
      const total = after(board, result, 3, 3).energy + after(board, result, 3, 4).energy
      expect(total).toBe(origin + target)
    }
  })

  it('validateMove la rechaza si el origen tiene 1', () => {
    const board = boardWith([[3, 3, BLUE, 1], [3, 4, BLUE, 4]])
    expect(validateMove(board, BLUE, at(3, 3), at(3, 4), t(0)).code).toBe(MOVE_ERROR.NOT_ENOUGH_ENERGY)
  })

  it('validateMove la rechaza si el destino está lleno', () => {
    const board = boardWith([[3, 3, BLUE, 8], [3, 4, BLUE, 15]])
    const result = validateMove(board, BLUE, at(3, 3), at(3, 4), t(0))
    expect(result).toMatchObject({ ok: false, code: MOVE_ERROR.TARGET_FULL })
    expect(result.reason).toMatch(/máximo/)
  })

  it('devuelve solo las dos casillas que cambian y no modifica el tablero', () => {
    const board = boardWith([[3, 3, BLUE, 8], [3, 4, BLUE, 4]])
    const before = structuredClone(board)
    const { changes } = transferEnergy(board, at(3, 3), at(3, 4), t(0))
    expect(changes.map(({ row, col }) => [row, col])).toEqual([[3, 3], [3, 4]])
    expect(board).toEqual(before)
  })

  it('lanza un error si la transferencia no es válida', () => {
    const board = boardWith([[3, 3, BLUE, 8], [3, 4, BLUE, 15]])
    expect(() => transferEnergy(board, at(3, 3), at(3, 4), t(0))).toThrow(/máximo/)
  })

  it('lanza un error si el destino no es propio', () => {
    const board = boardWith([[3, 3, BLUE, 8], [3, 4, NEUTRAL, 2]])
    expect(() => transferEnergy(board, at(3, 3), at(3, 4), t(0))).toThrow(/no es un refuerzo/)
  })
})

describe('playMove', () => {
  it('ataca si el destino es neutral o rival', () => {
    const board = boardWith([[3, 3, BLUE, 10], [3, 4, NEUTRAL, 3]])
    const result = playMove(board, BLUE, at(3, 3), at(3, 4), t(0))
    expect(result.ok).toBe(true)
    expect(result.type).toBe('conquest')
    expect(result.changes).toHaveLength(2)
  })

  it('refuerza si el destino es propio', () => {
    const board = boardWith([[3, 3, BLUE, 8], [3, 4, BLUE, 4]])
    expect(playMove(board, BLUE, at(3, 3), at(3, 4), t(0))).toMatchObject({
      ok: true,
      type: 'transfer',
      amount: 7,
    })
  })

  it('devuelve el error de validación sin cambios si no es válido', () => {
    const board = boardWith([[3, 3, BLUE, 10], [3, 4, NEUTRAL, 3]])
    const result = playMove(board, ORANGE, at(3, 3), at(3, 4), t(0))
    expect(result).toMatchObject({ ok: false, code: MOVE_ERROR.NOT_OWNER })
    expect(result.changes).toBeUndefined()
  })
})

describe('movimientos con regeneración (tick)', () => {
  it('un origen con 1 que ya ha regenerado puede atacar', () => {
    const board = boardWith([[3, 3, BLUE, 1], [3, 4, NEUTRAL, 1]])
    expect(validateMove(board, BLUE, at(3, 3), at(3, 4), t(0)).code).toBe(MOVE_ERROR.NOT_ENOUGH_ENERGY)
    expect(validateMove(board, BLUE, at(3, 3), at(3, 4), t(2))).toEqual({ ok: true, type: 'attack' })
  })

  it('la defensa de un rival incluye su regeneración', () => {
    // Rival con 5 en el tick 0 → 8 en el tick 3. Origen 10 → 13: ataque 12 > 8.
    const board = boardWith([[3, 3, BLUE, 10], [3, 4, ORANGE, 5]])
    const result = attackCell(board, at(3, 3), at(3, 4), t(3))
    expect(result.type).toBe('conquest')
    expect(after(board, result, 3, 4)).toEqual({ owner: BLUE, energy: 4 })
  })

  it('una neutral atacada no regenera', () => {
    const board = boardWith([[3, 3, BLUE, 4], [3, 4, NEUTRAL, 5]])
    // Origen 4 → 6 en el tick 2: ataque 5 = defensa 5 → desgaste.
    const result = attackCell(board, at(3, 3), at(3, 4), t(2))
    expect(result.type).toBe('wear')
    expect(after(board, result, 3, 4)).toEqual({ owner: NEUTRAL, energy: 1 })
  })

  it('las dos casillas cambiadas guardan el tick del movimiento', () => {
    const board = boardWith([[3, 3, BLUE, 10], [3, 4, NEUTRAL, 3]])
    const { changes } = attackCell(board, at(3, 3), at(3, 4), t(7))
    expect(changes.map(({ cell }) => cell.lastTick)).toEqual([7, 7])
  })

  it('una casilla recién conquistada regenera desde el tick de la conquista', () => {
    const board = boardWith([[3, 3, BLUE, 10], [3, 4, NEUTRAL, 3]])
    const { changes } = attackCell(board, at(3, 3), at(3, 4), t(4))
    // Tick 4: origen 10 + 4 = 14, ataque 13 - defensa 3 = 10. En el tick 6 tiene 12.
    const conquered = changes[1].cell
    expect(conquered).toMatchObject({ owner: BLUE, energy: 10, lastTick: 4 })
    expect(effectiveEnergy(conquered, 6)).toBe(12)
  })

  it('el refuerzo usa la energía regenerada de las dos casillas', () => {
    // Tick 2: origen 8 → 10, destino 4 → 6. Pasan min(9, 9) = 9.
    const board = boardWith([[3, 3, BLUE, 8], [3, 4, BLUE, 4]])
    const result = transferEnergy(board, at(3, 3), at(3, 4), t(2))
    expect(result.amount).toBe(9)
    expect(after(board, result, 3, 3)).toEqual({ owner: BLUE, energy: 1 })
    expect(after(board, result, 3, 4)).toEqual({ owner: BLUE, energy: 15 })
    expect(result.changes.map(({ cell }) => cell.lastTick)).toEqual([2, 2])
  })

  it('un destino que ha llegado a 15 regenerando ya está lleno', () => {
    const board = boardWith([[3, 3, BLUE, 8], [3, 4, BLUE, 13]])
    expect(validateMove(board, BLUE, at(3, 3), at(3, 4), t(1))).toEqual({ ok: true, type: 'transfer' })
    expect(validateMove(board, BLUE, at(3, 3), at(3, 4), t(2)).code).toBe(MOVE_ERROR.TARGET_FULL)
  })

  it('playMove pasa el tick a la resolución', () => {
    const board = boardWith([[3, 3, BLUE, 1], [3, 4, NEUTRAL, 1]])
    expect(playMove(board, BLUE, at(3, 3), at(3, 4), t(3))).toMatchObject({ ok: true, type: 'conquest' })
  })

  it('lanza TypeError si falta el reloj o no es válido', () => {
    const board = boardWith([[3, 3, BLUE, 10], [3, 4, NEUTRAL, 3]])
    expect(() => validateMove(board, BLUE, at(3, 3), at(3, 4))).toThrow(TypeError)
    expect(() => attackCell(board, at(3, 3), at(3, 4))).toThrow(TypeError)
    expect(() => playMove(board, BLUE, at(3, 3), at(3, 4), { now: START })).toThrow(TypeError)
    const badClock = { now: NaN, startsAt: START, endsAt: END }
    expect(() => validateMove(board, BLUE, at(3, 3), at(3, 4), badClock)).toThrow(/reloj/)
  })

  it('no modifica el tablero original', () => {
    const board = boardWith([[3, 3, BLUE, 8], [3, 4, BLUE, 4]])
    const before = structuredClone(board)
    playMove(board, BLUE, at(3, 3), at(3, 4), t(5))
    expect(board).toEqual(before)
  })
})

describe('partida terminada', () => {
  const board = boardWith([[3, 3, BLUE, 10], [3, 4, NEUTRAL, 3]])
  const clock = (now) => ({ now, startsAt: START, endsAt: END })

  it('se puede mover hasta el último milisegundo', () => {
    expect(validateMove(board, BLUE, at(3, 3), at(3, 4), clock(END - 1))).toEqual({
      ok: true,
      type: 'attack',
    })
  })

  it('al llegar a endsAt se rechaza cualquier movimiento', () => {
    const result = validateMove(board, BLUE, at(3, 3), at(3, 4), clock(END))
    expect(result).toMatchObject({ ok: false, code: MOVE_ERROR.GAME_OVER })
    expect(result.reason).toMatch(/terminado/)
  })

  it('también se rechaza mucho después del final', () => {
    expect(validateMove(board, BLUE, at(3, 3), at(3, 4), clock(END + 60_000)).code).toBe(
      MOVE_ERROR.GAME_OVER,
    )
  })

  it('el fin de partida se comprueba antes que el resto de reglas', () => {
    // Movimiento diagonal y fuera de tiempo: el motivo es que la partida ha terminado.
    expect(validateMove(board, BLUE, at(3, 3), at(4, 4), clock(END)).code).toBe(MOVE_ERROR.GAME_OVER)
  })

  it('tras una eliminación el ganador ya no puede mover aunque quede tiempo', () => {
    // El naranja no tiene territorios: la partida ha terminado por eliminación.
    const eliminated = setCell(board, 6, 6, { owner: NEUTRAL })
    expect(validateMove(eliminated, BLUE, at(3, 3), at(3, 4), t(5)).code).toBe(MOVE_ERROR.GAME_OVER)
  })

  it('el último ataque que elimina al rival se acepta y el siguiente se bloquea', () => {
    const lastStand = boardWith([[6, 5, BLUE, 15], [5, 5, BLUE, 4]])
    // (6,6) es el único territorio naranja, con 1 de energía.
    const move = playMove(lastStand, BLUE, at(6, 5), at(6, 6), t(0))
    expect(move).toMatchObject({ ok: true, type: 'conquest' })
    const next = applyChanges(lastStand, move.changes)
    expect(playMove(next, BLUE, at(5, 5), at(5, 6), t(0)).code).toBe(MOVE_ERROR.GAME_OVER)
  })

  it('playMove devuelve el error sin cambios', () => {
    const result = playMove(board, BLUE, at(3, 3), at(3, 4), clock(END))
    expect(result).toMatchObject({ ok: false, code: MOVE_ERROR.GAME_OVER })
    expect(result.changes).toBeUndefined()
  })

  it('attackCell y transferEnergy lanzan un error', () => {
    const own = setCell(board, 3, 4, { owner: BLUE, energy: 4 })
    expect(() => attackCell(board, at(3, 3), at(3, 4), clock(END))).toThrow(/terminado/)
    expect(() => transferEnergy(own, at(3, 3), at(3, 4), clock(END))).toThrow(/terminado/)
  })
})

describe('modo todos contra todos (9 × 9)', () => {
  const { PURPLE, PINK } = OWNER
  const END_FFA = START + 120_000
  const tf = (tick) => ({ now: START + tick * TICK_MS, startsAt: START, endsAt: END_FFA })

  // Tablero 9 × 9 todo neutral (defensa 1), con los 4 jugadores en sus esquinas con 1.
  function ffaWith(cells) {
    const board = createBoard(MODE.FFA, () => 0)
    return cells.reduce(
      (current, [row, col, owner, energy]) => setCell(current, row, col, { owner, energy }),
      [[0, 0], [0, 8], [8, 8], [8, 0]].reduce(
        (current, [row, col]) => setCell(current, row, col, { energy: 1 }),
        board,
      ),
    )
  }

  it('acepta movimientos en los bordes del 9 × 9', () => {
    const board = ffaWith([[8, 7, PINK, 10], [7, 8, ORANGE, 10]])
    expect(validateMove(board, PINK, at(8, 7), at(8, 6), tf(0)).ok).toBe(true)
    expect(validateMove(board, ORANGE, at(7, 8), at(6, 8), tf(0)).ok).toBe(true)
  })

  it('rechaza coordenadas fuera de los bordes del 9 × 9', () => {
    const board = ffaWith([[8, 4, BLUE, 10], [4, 8, BLUE, 10]])
    expect(validateMove(board, BLUE, at(8, 4), at(9, 4), tf(0)).code).toBe(MOVE_ERROR.OUT_OF_BOUNDS)
    expect(validateMove(board, BLUE, at(4, 8), at(4, 9), tf(0)).code).toBe(MOVE_ERROR.OUT_OF_BOUNDS)
  })

  it('violeta y rosa son jugadores válidos', () => {
    const board = ffaWith([[0, 7, PURPLE, 10], [8, 1, PINK, 10]])
    expect(validateMove(board, PURPLE, at(0, 7), at(0, 6), tf(0)).ok).toBe(true)
    expect(validateMove(board, PINK, at(8, 1), at(8, 2), tf(0)).ok).toBe(true)
  })

  it('el azul puede atacar a cualquiera de los tres rivales', () => {
    for (const rival of [PURPLE, ORANGE, PINK]) {
      const board = ffaWith([[4, 4, BLUE, 10], [4, 5, rival, 3]])
      const move = playMove(board, BLUE, at(4, 4), at(4, 5), tf(0))
      expect(move).toMatchObject({ ok: true, type: 'conquest' })
      expect(after(board, move, 4, 5)).toEqual({ owner: BLUE, energy: 6 })
    }
  })

  it('un jugador no puede mover desde la casilla de otro rival', () => {
    const board = ffaWith([[4, 4, PURPLE, 10]])
    expect(validateMove(board, PINK, at(4, 4), at(4, 5), tf(0)).code).toBe(MOVE_ERROR.NOT_OWNER)
  })

  it('el refuerzo funciona igual que en duel', () => {
    const board = ffaWith([[4, 4, PURPLE, 8], [4, 5, PURPLE, 4]])
    const move = playMove(board, PURPLE, at(4, 4), at(4, 5), tf(0))
    expect(move).toMatchObject({ ok: true, type: 'transfer', amount: 7 })
  })

  it('un jugador eliminado no puede mover, pero la partida continúa para los demás', () => {
    // El rosa ya no tiene territorios; quedan tres jugadores.
    const board = setCell(ffaWith([[4, 4, BLUE, 10]]), 8, 0, { owner: NEUTRAL })
    expect(validateMove(board, PINK, at(8, 0), at(7, 0), tf(0)).code).toBe(MOVE_ERROR.NOT_OWNER)
    expect(validateMove(board, BLUE, at(4, 4), at(4, 5), tf(0)).ok).toBe(true)
  })

  it('la partida dura 120 s: se puede mover a los 100 s y no a los 120 s', () => {
    const board = ffaWith([[4, 4, BLUE, 10]])
    const at100 = { now: START + 100_000, startsAt: START, endsAt: END_FFA }
    const at120 = { now: END_FFA, startsAt: START, endsAt: END_FFA }
    expect(validateMove(board, BLUE, at(4, 4), at(4, 5), at100).ok).toBe(true)
    expect(validateMove(board, BLUE, at(4, 4), at(4, 5), at120).code).toBe(MOVE_ERROR.GAME_OVER)
  })

  it('cuando solo queda un jugador con territorios nadie puede mover', () => {
    let board = ffaWith([[4, 4, BLUE, 10]])
    for (const [row, col] of [[0, 8], [8, 8], [8, 0]]) {
      board = setCell(board, row, col, { owner: NEUTRAL })
    }
    expect(validateMove(board, BLUE, at(4, 4), at(4, 5), tf(0)).code).toBe(MOVE_ERROR.GAME_OVER)
  })
})

describe('generadores en los movimientos', () => {
  // En duel, (1,5) es un generador y (1,4) una casilla normal.
  it('el ataque desde un generador usa la energía recargada a 2 por tick', () => {
    const board = boardWith([[1, 5, BLUE, 2], [1, 4, ORANGE, 1], [0, 5, NEUTRAL, 6]])
    // Tick 3: el generador tiene 2 + 2 × 3 = 8, ataque 7 contra defensa 6 → conquista con 1.
    const result = playMove(board, BLUE, at(1, 5), at(0, 5), t(3))
    expect(result.type).toBe('conquest')
    expect(after(board, result, 0, 5)).toEqual({ owner: BLUE, energy: 1 })
    expect(after(board, result, 1, 5)).toEqual({ owner: BLUE, energy: 1 })
  })

  it('un generador rival se defiende con su energía recargada a 2 por tick', () => {
    const board = boardWith([[1, 4, BLUE, 9], [1, 5, ORANGE, 2]])
    // Tick 2: el generador naranja tiene 2 + 2 × 2 = 6 y la casilla azul 9 + 2 = 11.
    const result = playMove(board, BLUE, at(1, 4), at(1, 5), t(2))
    expect(after(board, result, 1, 5)).toEqual({ owner: BLUE, energy: 4 })
  })

  it('el refuerzo hacia un generador tiene en cuenta su recarga', () => {
    const board = boardWith([[1, 4, BLUE, 10], [1, 5, BLUE, 5]])
    // Tick 2: origen 12, generador 9 → caben 6 hasta 15.
    const result = playMove(board, BLUE, at(1, 4), at(1, 5), t(2))
    expect(result.amount).toBe(6)
    expect(after(board, result, 1, 5)).toEqual({ owner: BLUE, energy: 15 })
    expect(after(board, result, 1, 4)).toEqual({ owner: BLUE, energy: 6 })
  })
})
