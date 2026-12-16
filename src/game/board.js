// Tablero de NumWars: array plano de size × size casillas, índice = row * size + col.
// Dos modos: duel (7 × 7, 2 jugadores) y ffa, todos contra todos (9 × 9, 4 jugadores).
// Todas las funciones son puras: nunca mutan el tablero que reciben.
//
// board = { mode, size, players, cells }

export const INITIAL_ENERGY = 10
export const MAX_ENERGY = 15
export const MIN_DEFENSE = 1
export const MAX_DEFENSE = 5
/** Energía que recupera por tick un generador con dueño (el resto de casillas, 1). */
export const GENERATOR_RATE = 2

export const OWNER = Object.freeze({
  NEUTRAL: 'neutral',
  BLUE: 'blue',
  PURPLE: 'purple',
  ORANGE: 'orange',
  PINK: 'pink',
})

export const MODE = Object.freeze({ DUEL: 'duel', FFA: 'ffa' })

const freezeStarts = (starts) =>
  Object.freeze(
    Object.fromEntries(Object.entries(starts).map(([player, at]) => [player, Object.freeze(at)])),
  )

const freezePositions = (positions) => Object.freeze(positions.map((at) => Object.freeze(at)))

// Generadores (sección 6): casillas especiales que recuperan GENERATOR_RATE por tick.
// Forman un grupo de simetría del modo y están a la misma distancia de los jugadores
// que las rodean: en duel, a 6 pasos de azul y de naranja; en ffa, cada uno a 6 pasos
// de las dos esquinas vecinas. Son fijos por modo, así que no se guardan en la base de
// datos: todos los clientes los conocen.
const MODE_CONFIG = Object.freeze({
  [MODE.DUEL]: Object.freeze({
    mode: MODE.DUEL,
    size: 7,
    players: Object.freeze([OWNER.BLUE, OWNER.ORANGE]),
    starts: freezeStarts({
      [OWNER.BLUE]: { row: 0, col: 0 },
      [OWNER.ORANGE]: { row: 6, col: 6 },
    }),
    symmetry: 180,
    generators: freezePositions([
      { row: 1, col: 5 },
      { row: 5, col: 1 },
    ]),
    durationMs: 90_000,
  }),
  [MODE.FFA]: Object.freeze({
    mode: MODE.FFA,
    size: 9,
    // En sentido horario desde (0,0): azul y naranja siguen enfrentados en diagonal.
    players: Object.freeze([OWNER.BLUE, OWNER.PURPLE, OWNER.ORANGE, OWNER.PINK]),
    starts: freezeStarts({
      [OWNER.BLUE]: { row: 0, col: 0 },
      [OWNER.PURPLE]: { row: 0, col: 8 },
      [OWNER.ORANGE]: { row: 8, col: 8 },
      [OWNER.PINK]: { row: 8, col: 0 },
    }),
    symmetry: 90,
    generators: freezePositions([
      { row: 2, col: 4 },
      { row: 4, col: 6 },
      { row: 6, col: 4 },
      { row: 4, col: 2 },
    ]),
    durationMs: 120_000,
  }),
})

/**
 * Configuración del modo: { mode, size, players, starts, symmetry, generators, durationMs }.
 * Lanza RangeError si el modo no existe.
 */
export function getModeConfig(mode) {
  if (!Object.hasOwn(MODE_CONFIG, mode)) throw new RangeError(`Modo desconocido: ${mode}`)
  return MODE_CONFIG[mode]
}

/** true si (row, col) es un generador en el modo del tablero. */
export function isGenerator(board, row, col) {
  return getModeConfig(board.mode).generators.some((at) => at.row === row && at.col === col)
}

/** Devuelve true si (row, col) son enteros dentro del tablero. */
export function isInside(board, row, col) {
  return (
    Number.isInteger(row) &&
    Number.isInteger(col) &&
    row >= 0 &&
    row < board.size &&
    col >= 0 &&
    col < board.size
  )
}

/** (row, col) → índice del array. Lanza RangeError si está fuera del tablero. */
export function toIndex(board, row, col) {
  if (!isInside(board, row, col)) {
    throw new RangeError(`Coordenadas fuera del tablero: (${row}, ${col})`)
  }
  return row * board.size + col
}

/** Índice del array → { row, col }. Lanza RangeError si no es un índice válido. */
export function fromIndex(board, index) {
  if (!Number.isInteger(index) || index < 0 || index >= board.cells.length) {
    throw new RangeError(`Índice fuera del tablero: ${index}`)
  }
  return { row: Math.floor(index / board.size), col: index % board.size }
}

/** Devuelve la casilla de (row, col). */
export function getCell(board, row, col) {
  return board.cells[toIndex(board, row, col)]
}

/**
 * Devuelve un tablero nuevo con la casilla (row, col) combinada con `changes`.
 * El resto de casillas se reutilizan (copia superficial del array).
 */
export function setCell(board, row, col, changes) {
  const index = toIndex(board, row, col)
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
    cells[toIndex(board, row, col)] = cell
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

// Casillas del grupo de simetría de (row, col): todas las posiciones a las que llega
// girando el tablero 180° (2 casillas) o 90° (4 casillas). El centro es un grupo de 1.
function symmetryGroup(size, symmetry, row, col) {
  const last = size - 1
  const rotate =
    symmetry === 90 ? ({ r, c }) => ({ r: c, c: last - r }) : ({ r, c }) => ({ r: last - r, c: last - c })
  const group = [{ r: row, c: col }]
  for (let next = rotate(group[0]); next.r !== row || next.c !== col; next = rotate(next)) {
    group.push(next)
  }
  return group
}

/**
 * Crea el tablero inicial del modo con los jugadores en sus esquinas (10 de energía) y
 * defensas neutrales simétricas: rotación de 180° en duel y de 90° en ffa. Se sortea
 * una defensa por grupo de simetría y se copia al resto del grupo; el grupo que
 * contiene las esquinas de salida es el de los jugadores. `rng` devuelve números en [0, 1).
 */
export function createBoard(mode, rng) {
  const { size, players, starts, symmetry } = getModeConfig(mode)
  const cells = new Array(size * size)

  for (const player of players) {
    const { row, col } = starts[player]
    cells[row * size + col] = createCell(player, INITIAL_ENERGY)
  }

  for (let index = 0; index < cells.length; index++) {
    if (cells[index]) continue // ya asignada: jugador o parte de un grupo sorteado
    const group = symmetryGroup(size, symmetry, Math.floor(index / size), index % size)
    const defense = randomDefense(rng)
    for (const { r, c } of group) cells[r * size + c] = createCell(OWNER.NEUTRAL, defense)
  }

  return { mode, size, players: [...players], cells }
}
