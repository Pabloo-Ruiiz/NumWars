// Tablero de NumWars: array plano de 49 casillas, índice = row * 7 + col.
// Todas las funciones son puras: nunca mutan el tablero que reciben.

export const BOARD_SIZE = 7
export const CELL_COUNT = BOARD_SIZE * BOARD_SIZE
export const INITIAL_ENERGY = 10
export const MAX_ENERGY = 15
export const MIN_DEFENSE = 1
export const MAX_DEFENSE = 5

export const OWNER = Object.freeze({
  NEUTRAL: 'neutral',
  BLUE: 'blue',
  ORANGE: 'orange',
})

export const BLUE_START = Object.freeze({ row: 0, col: 0 })
export const ORANGE_START = Object.freeze({ row: BOARD_SIZE - 1, col: BOARD_SIZE - 1 })

/** Devuelve true si (row, col) son enteros dentro del tablero. */
export function isInside(row, col) {
  return (
    Number.isInteger(row) &&
    Number.isInteger(col) &&
    row >= 0 &&
    row < BOARD_SIZE &&
    col >= 0 &&
    col < BOARD_SIZE
  )
}

/** (row, col) → índice del array. Lanza RangeError si está fuera del tablero. */
export function toIndex(row, col) {
  if (!isInside(row, col)) {
    throw new RangeError(`Coordenadas fuera del tablero: (${row}, ${col})`)
  }
  return row * BOARD_SIZE + col
}

/** Índice del array → { row, col }. Lanza RangeError si no es un índice válido. */
export function fromIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= CELL_COUNT) {
    throw new RangeError(`Índice fuera del tablero: ${index}`)
  }
  return { row: Math.floor(index / BOARD_SIZE), col: index % BOARD_SIZE }
}

/** Devuelve la casilla de (row, col). */
export function getCell(board, row, col) {
  return board.cells[toIndex(row, col)]
}

/**
 * Devuelve un tablero nuevo con la casilla (row, col) combinada con `changes`.
 * El resto de casillas se reutilizan (copia superficial del array).
 */
export function setCell(board, row, col, changes) {
  const index = toIndex(row, col)
  const cells = board.cells.slice()
  cells[index] = { ...cells[index], ...changes }
  return { ...board, cells }
}

/**
 * Devuelve un tablero nuevo con las casillas de `changes` sustituidas.
 * `changes` es una lista de { row, col, cell }, el formato que devuelven los movimientos.
 */
export function applyChanges(board, changes) {
  const cells = board.cells.slice()
  for (const { row, col, cell } of changes) {
    cells[toIndex(row, col)] = cell
  }
  return { ...board, cells }
}

/** Generador pseudoaleatorio con semilla (mulberry32). Devuelve números en [0, 1). */
export function mulberry32(seed) {
  let state = seed >>> 0
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function createCell(owner, energy) {
  return { owner, energy, lastTick: 0, version: 0 }
}

function randomDefense(rng) {
  return MIN_DEFENSE + Math.floor(rng() * (MAX_DEFENSE - MIN_DEFENSE + 1))
}

/**
 * Crea el tablero inicial con defensas neutrales simétricas por rotación de 180°:
 * (row, col) y (6 - row, 6 - col) tienen la misma defensa. Como esa casilla está en
 * el índice 48 - i, basta con sortear la primera mitad (índices 1..24: 23 parejas y
 * el centro) y copiarla. `rng` es una función que devuelve números en [0, 1).
 */
export function createBoard(rng) {
  const last = CELL_COUNT - 1
  const center = Math.floor(last / 2)
  const cells = new Array(CELL_COUNT)

  for (let i = 1; i <= center; i++) {
    const defense = randomDefense(rng)
    cells[i] = createCell(OWNER.NEUTRAL, defense)
    cells[last - i] = createCell(OWNER.NEUTRAL, defense)
  }

  cells[toIndex(BLUE_START.row, BLUE_START.col)] = createCell(OWNER.BLUE, INITIAL_ENERGY)
  cells[toIndex(ORANGE_START.row, ORANGE_START.col)] = createCell(OWNER.ORANGE, INITIAL_ENERGY)

  return { cells }
}
