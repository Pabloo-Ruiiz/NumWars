import { describe, it, expect, vi, afterEach } from 'vitest'
import { createBoard, getCell, setCell, mulberry32, OWNER, MODE } from '../../src/game/board.js'
import { playMove } from '../../src/game/moves.js'
import { TICK_MS } from '../../src/game/energy.js'
import {
  createSync,
  viewBoard,
  expectedVersion,
  applyOptimistic,
  sendableMoves,
  markSent,
  confirmMove,
  rejectMove,
  loadOfficial,
  applyRemoteChange,
  REMOTE,
  estimateClockOffset,
  medianOffset,
  serverNow,
  DATE_RESOLUTION_MS,
} from '../../src/game/sync.js'

const { BLUE, ORANGE, NEUTRAL } = OWNER
const START = 1_000_000
const clock = (tick) => ({ now: START + tick * TICK_MS, startsAt: START, endsAt: START + 90_000 })
const at = (row, col) => ({ row, col })

// Tablero oficial de duel con versiones distintas de 0 para que se noten.
function officialBoard() {
  let board = createBoard(MODE.DUEL, mulberry32(2024))
  board = setCell(board, 0, 0, { owner: BLUE, energy: 10, version: 3 })
  board = setCell(board, 0, 1, { owner: NEUTRAL, energy: 2, version: 0 })
  board = setCell(board, 1, 0, { owner: NEUTRAL, energy: 2, version: 0 })
  board = setCell(board, 6, 6, { owner: ORANGE, energy: 10, version: 1 })
  return board
}

// Movimiento de playMove sobre lo que ve el jugador, aplicado de forma optimista.
function play(state, from, to, tick = 0, player = BLUE) {
  const result = playMove(viewBoard(state), player, from, to, clock(tick))
  expect(result.ok).toBe(true)
  return applyOptimistic(state, result.changes)
}

// Lo que devolvería applyMove: el estado `after` de cada casilla.
const savedOf = (move) => move.changes.map(({ row, col, after }) => ({ row, col, cell: after }))

afterEach(() => {
  vi.useRealTimers()
})

describe('estado inicial', () => {
  it('sin pendientes, la vista es el tablero oficial', () => {
    const board = officialBoard()
    const state = createSync(board)
    expect(state).toEqual({ official: board, pending: [], nextId: 1 })
    expect(viewBoard(state)).toBe(board)
    expect(expectedVersion(state, 0, 0)).toBe(3)
  })
})

describe('aplicación optimista', () => {
  it('guarda before (estado y versión esperada) y after (versión + 1) y lo muestra al momento', () => {
    const initial = createSync(officialBoard())
    const { state, move } = play(initial, at(0, 0), at(0, 1))

    expect(move.id).toBe(1)
    expect(move.dependsOn).toEqual([])
    expect(move.sent).toBe(false)
    expect(move.changes.map(({ row, col, before, after }) => [row, col, before.version, after.version])).toEqual([
      [0, 0, 3, 4],
      [0, 1, 0, 1],
    ])
    expect(move.changes[0].before).toEqual(getCell(initial.official, 0, 0))
    expect(getCell(viewBoard(state), 0, 1).owner).toBe(BLUE)
    expect(getCell(state.official, 0, 1).owner).toBe(NEUTRAL)
    expect(expectedVersion(state, 0, 0)).toBe(4)
    expect(state.nextId).toBe(2)
    // No modifica el estado anterior.
    expect(initial.pending).toEqual([])
  })

  it('movimientos sobre casillas distintas no dependen entre sí y se envían a la vez', () => {
    let state = createSync(officialBoard())
    const first = play(state, at(0, 0), at(0, 1))
    state = first.state
    const second = play(state, at(6, 6), at(6, 5), 0, ORANGE)
    state = second.state
    expect(second.move.dependsOn).toEqual([])
    expect(sendableMoves(state).map((m) => m.id)).toEqual([1, 2])
  })
})

describe('dos movimientos rápidos seguidos sobre la misma casilla', () => {
  it('encadena la versión esperada (+1) y envía el segundo cuando se confirma el primero', () => {
    let state = createSync(officialBoard())
    // 1º: (0,0) conquista (0,1). 2º, sin esperar: (0,1), ya azul, refuerza (0,0) con 1.
    const first = play(state, at(0, 0), at(0, 1), 0)
    state = first.state
    const second = play(state, at(0, 1), at(0, 0), 0)
    state = second.state

    const [origin, target] = second.move.changes
    expect([origin.row, origin.col, origin.before.version, origin.after.version]).toEqual([0, 1, 1, 2])
    expect([target.row, target.col, target.before.version, target.after.version]).toEqual([0, 0, 4, 5])
    expect(second.move.dependsOn).toEqual([first.move.id])
    expect(expectedVersion(state, 0, 0)).toBe(5)

    // Solo el primero se puede enviar.
    expect(sendableMoves(state).map((m) => m.id)).toEqual([1])
    state = markSent(state, 1)
    expect(sendableMoves(state)).toEqual([])

    // Se confirma el primero: el segundo ya se puede enviar, con la versión que esperaba.
    state = confirmMove(state, 1, savedOf(first.move))
    expect(getCell(state.official, 0, 0).version).toBe(4)
    const [next] = sendableMoves(state)
    expect(next.id).toBe(2)
    expect(next.changes.find((c) => c.col === 0).before.version).toBe(getCell(state.official, 0, 0).version)

    state = confirmMove(markSent(state, 2), 2, savedOf(second.move))
    expect(state.pending).toEqual([])
    expect(viewBoard(state)).toBe(state.official)
    expect([getCell(state.official, 0, 0).version, getCell(state.official, 0, 1).version]).toEqual([5, 2])
  })

  it('si el primero se rechaza, el segundo se descarta sin enviarse y vuelve el estado oficial', () => {
    let state = createSync(officialBoard())
    const official = state.official
    state = play(state, at(0, 0), at(0, 1)).state
    state = play(state, at(0, 1), at(0, 0)).state
    state = markSent(state, 1)

    const result = rejectMove(state, 1)
    expect(result.dropped).toEqual([1, 2])
    expect(result.cells).toEqual([at(0, 0), at(0, 1)])
    expect(result.state.pending).toEqual([])
    expect(viewBoard(result.state)).toBe(official)
  })
})

describe('confirmar', () => {
  it('un id desconocido no cambia nada', () => {
    const state = createSync(officialBoard())
    expect(confirmMove(state, 99, [])).toBe(state)
  })

  it('si Realtime ya trajo las casillas (eco del movimiento propio), no las pisa', () => {
    let state = createSync(officialBoard())
    const { state: withMove, move } = play(state, at(0, 0), at(0, 1))
    state = withMove
    for (const cell of savedOf(move)) state = applyRemoteChange(state, cell).state
    const official = state.official
    state = confirmMove(state, move.id, savedOf(move))
    expect(state.official).toBe(official)
    expect(state.pending).toEqual([])
  })
})

describe('rechazar y recuperar el estado oficial', () => {
  it('deshace el movimiento y sus dependientes indirectos, pero no los independientes', () => {
    let state = createSync(officialBoard())
    state = play(state, at(0, 0), at(0, 1)).state // 1
    state = play(state, at(6, 6), at(6, 5), 0, ORANGE).state // 2, independiente
    state = play(state, at(0, 1), at(1, 1)).state // 3, depende de 1
    state = play(state, at(1, 1), at(1, 2)).state // 4, depende de 3
    expect(state.pending.map((m) => m.dependsOn)).toEqual([[], [], [1], [3]])

    const result = rejectMove(state, 1)
    expect(result.dropped).toEqual([1, 3, 4])
    expect(result.state.pending.map((m) => m.id)).toEqual([2])
    expect(result.cells).toEqual([at(0, 0), at(0, 1), at(1, 1), at(1, 2)])
    expect(getCell(viewBoard(result.state), 6, 5).owner).toBe(ORANGE)
    expect(getCell(viewBoard(result.state), 0, 1).owner).toBe(NEUTRAL)
  })

  it('un id desconocido no descarta nada', () => {
    const state = createSync(officialBoard())
    expect(rejectMove(state, 99)).toEqual({ state, dropped: [], cells: [] })
  })

  it('loadOfficial aplica las casillas recargadas iguales o más nuevas e ignora las antiguas', () => {
    let state = createSync(officialBoard())
    state = applyRemoteChange(state, { row: 6, col: 6, cell: { owner: ORANGE, energy: 3, lastTick: 1, version: 2 } }).state
    state = loadOfficial(state, [
      { row: 0, col: 0, cell: { owner: BLUE, energy: 1, lastTick: 2, version: 5 } }, // más nueva
      { row: 0, col: 1, cell: { owner: NEUTRAL, energy: 2, lastTick: 0, version: 0 } }, // igual
      { row: 6, col: 6, cell: { owner: ORANGE, energy: 10, lastTick: 0, version: 1 } }, // antigua
    ])
    expect(getCell(state.official, 0, 0)).toEqual({ owner: BLUE, energy: 1, lastTick: 2, version: 5 })
    expect(getCell(state.official, 0, 1).version).toBe(0)
    expect(getCell(state.official, 6, 6)).toMatchObject({ energy: 3, version: 2 })

    const unchanged = loadOfficial(state, [{ row: 6, col: 6, cell: { owner: ORANGE, energy: 9, lastTick: 0, version: 1 } }])
    expect(unchanged.official).toBe(state.official)
  })
})

describe('applyRemoteChange', () => {
  const remote = (version, energy = 7) => ({ row: 6, col: 6, cell: { owner: ORANGE, energy, lastTick: 2, version } })

  it('aplica la versión siguiente', () => {
    const state = createSync(officialBoard())
    const result = applyRemoteChange(state, remote(2))
    expect(result.status).toBe(REMOTE.APPLIED)
    expect(getCell(result.state.official, 6, 6)).toEqual(remote(2).cell)
  })

  it('ignora versiones iguales o anteriores (duplicados o desordenados)', () => {
    const state = createSync(officialBoard())
    expect(applyRemoteChange(state, remote(1, 99))).toEqual({ state, status: REMOTE.IGNORED })
    expect(applyRemoteChange(state, remote(0, 99))).toEqual({ state, status: REMOTE.IGNORED })
  })

  it('detecta un salto de versión: lo aplica y avisa para recargar', () => {
    const state = createSync(officialBoard())
    const result = applyRemoteChange(state, remote(4))
    expect(result.status).toBe(REMOTE.GAP)
    expect(getCell(result.state.official, 6, 6).version).toBe(4)
  })

  it('con un movimiento propio pendiente, la vista sigue mostrando el optimista', () => {
    let state = createSync(officialBoard())
    state = play(state, at(0, 0), at(0, 1)).state
    const result = applyRemoteChange(state, { row: 0, col: 1, cell: { owner: ORANGE, energy: 3, lastTick: 2, version: 1 } })
    expect(result.status).toBe(REMOTE.APPLIED)
    expect(getCell(result.state.official, 0, 1).owner).toBe(ORANGE)
    expect(getCell(viewBoard(result.state), 0, 1).owner).toBe(BLUE)
    // Cuando el servidor rechace el movimiento (versión 0 ya no coincide), se ve el oficial.
    expect(getCell(viewBoard(rejectMove(result.state, 1).state), 0, 1).owner).toBe(ORANGE)
  })
})

describe('desfase del reloj', () => {
  it('compara la hora del servidor con el punto medio del viaje y suma media resolución', () => {
    // Servidor 10:00:05 (truncado), petición enviada a las 10:00:00.000 locales y recibida a las .200.
    expect(estimateClockOffset({ serverTime: 5_000, sentAt: 0, receivedAt: 200 })).toBe(5_400)
    expect(estimateClockOffset({ serverTime: 1_000, sentAt: 1_000, receivedAt: 1_001 })).toBe(500)
    expect(DATE_RESOLUTION_MS).toBe(1000)
  })

  it('sin hora del servidor no hay estimación', () => {
    expect(estimateClockOffset({ serverTime: null, sentAt: 0, receivedAt: 1 })).toBeNull()
    expect(estimateClockOffset({ sentAt: 0, receivedAt: 1 })).toBeNull()
  })

  it('medianOffset: mediana con número impar o par de muestras; 0 sin muestras', () => {
    expect(medianOffset([300, -50, 9000])).toBe(300)
    expect(medianOffset([100, 200, 400, 1000])).toBe(300)
    expect(medianOffset([1, 2])).toBe(2)
    expect(medianOffset([])).toBe(0)
    const samples = [3, 1, 2]
    medianOffset(samples)
    expect(samples).toEqual([3, 1, 2])
  })

  it('serverNow suma el desfase a la hora local', () => {
    expect(serverNow(1500, 10_000)).toBe(11_500)
    vi.useFakeTimers()
    vi.setSystemTime(20_000)
    expect(serverNow(-500)).toBe(19_500)
  })
})
