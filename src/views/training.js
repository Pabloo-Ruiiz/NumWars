// Página de entrenamiento local: el jugador azul contra un rival naranja que no se mueve.
// Solo usa la lógica de src/game/; aquí no hay reglas del juego, solo DOM y estado de la vista.

import {
  BOARD_SIZE,
  MAX_ENERGY,
  OWNER,
  createBoard,
  mulberry32,
  fromIndex,
  getCell,
  applyChanges,
} from '../game/board.js'
import { currentTick, effectiveEnergy, materializeCell } from '../game/energy.js'
import { isAdjacent, validateMove, playMove } from '../game/moves.js'
import { calculateScore, determineWinner } from '../game/score.js'
import '../styles/training.css'

const GAME_MS = 90_000
const PLAYER = OWNER.BLUE
const DIRECTIONS = [[-1, 0], [1, 0], [0, -1], [0, 1]]
const OWNER_LABEL = { blue: 'azul', orange: 'naranja', neutral: 'neutral' }

/**
 * Monta la página de entrenamiento dentro de `root`.
 * Devuelve una función que la desmonta (para el temporizador y los listeners).
 */
export function mountTraining(root) {
  root.innerHTML = `
    <main class="training">
      <h1>NumWars · Entrenamiento</h1>
      <p class="training__help">
        Eres el <strong class="blue">azul</strong>. Selecciona una casilla tuya y después una
        adyacente: si es tuya la refuerzas, si no la atacas. Esc cancela la selección.
      </p>

      <section class="training__status" aria-live="polite">
        <div class="score score--blue">Azul: <strong data-score="blue">0</strong>
          <small data-detail="blue"></small></div>
        <div class="timer">Tiempo: <strong data-timer>90.0</strong> s</div>
        <div class="score score--orange">Naranja: <strong data-score="orange">0</strong>
          <small data-detail="orange"></small></div>
      </section>

      <div class="board" role="grid" aria-label="Tablero 7 por 7"></div>

      <p class="training__message" data-message aria-live="assertive"></p>

      <div class="training__actions">
        <button type="button" data-action="recharge">Recarga manual (+1)</button>
        <button type="button" data-action="restart">Reiniciar con nueva semilla</button>
        <span class="training__seed">Semilla: <code data-seed></code></span>
      </div>
    </main>
  `

  const boardEl = root.querySelector('.board')
  const timerEl = root.querySelector('[data-timer]')
  const messageEl = root.querySelector('[data-message]')
  const seedEl = root.querySelector('[data-seed]')
  const scoreEls = {
    blue: root.querySelector('[data-score="blue"]'),
    orange: root.querySelector('[data-score="orange"]'),
  }
  const detailEls = {
    blue: root.querySelector('[data-detail="blue"]'),
    orange: root.querySelector('[data-detail="orange"]'),
  }

  // Las 49 casillas se crean una vez; en cada render solo se actualizan.
  const cellEls = []
  for (let row = 0; row < BOARD_SIZE; row++) {
    for (let col = 0; col < BOARD_SIZE; col++) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'cell'
      button.addEventListener('click', () => onCellClick(row, col))
      boardEl.append(button)
      cellEls.push(button)
    }
  }

  let board
  let seed
  let startsAt
  let endsAt
  let selected = null // { row, col } del origen seleccionado
  let message = ''
  let result = { finished: false }
  let renderedTick = -1
  let timerId = null

  const clock = () => ({ now: Date.now(), startsAt, endsAt })
  const tickNow = () => currentTick(Date.now(), startsAt, endsAt)

  function newGame() {
    seed = (Math.random() * 2 ** 32) >>> 0
    board = createBoard(mulberry32(seed))
    startsAt = Date.now()
    endsAt = startsAt + GAME_MS
    selected = null
    message = ''
    result = { finished: false }
    seedEl.textContent = String(seed)
    clearInterval(timerId)
    timerId = setInterval(onTimer, 100)
    render()
  }

  // Destinos adyacentes a los que el movimiento sería válido.
  function validTargets() {
    if (!selected) return []
    const now = clock()
    return DIRECTIONS.map(([dr, dc]) => ({ row: selected.row + dr, col: selected.col + dc })).filter(
      (to) => validateMove(board, PLAYER, selected, to, now).ok,
    )
  }

  function checkEnd() {
    result = determineWinner(board, Date.now(), startsAt, endsAt)
    if (result.finished) {
      clearInterval(timerId)
      selected = null
      message = describeResult(result)
    }
  }

  function onTimer() {
    checkEnd()
    const remaining = Math.max(0, endsAt - Date.now())
    timerEl.textContent = (remaining / 1000).toFixed(1)
    // El tablero solo se repinta cuando cambia el tick (regeneración) o al acabar.
    if (tickNow() !== renderedTick || result.finished) render()
  }

  function onCellClick(row, col) {
    if (result.finished) return
    const target = { row, col }

    // Clic en el origen seleccionado: cancelar.
    if (selected && selected.row === row && selected.col === col) {
      selected = null
      message = ''
      return render()
    }

    if (selected) {
      const move = playMove(board, PLAYER, selected, target, clock())
      if (move.ok) {
        board = applyChanges(board, move.changes)
        selected = null
        message = describeMove(move)
        checkEnd()
        return render()
      }
      // Otra casilla propia que no es destino: cambiar de origen.
      if (getCell(board, row, col).owner === PLAYER && !isAdjacent(selected, target)) {
        selected = target
        message = ''
        return render()
      }
      message = move.reason
      return render()
    }

    if (getCell(board, row, col).owner !== PLAYER) {
      message = 'Selecciona primero una casilla tuya (azul).'
      return render()
    }
    selected = target
    message = ''
    render()
  }

  // Recarga manual: +1 a todas las casillas con dueño (máximo 15), como un tick extra.
  function manualRecharge() {
    if (result.finished) return
    const tick = tickNow()
    const changes = []
    board.cells.forEach((cell, index) => {
      if (cell.owner === OWNER.NEUTRAL) return
      const current = materializeCell(cell, tick)
      const { row, col } = fromIndex(index)
      changes.push({
        row,
        col,
        cell: { ...current, energy: Math.min(MAX_ENERGY, current.energy + 1) },
      })
    })
    board = applyChanges(board, changes)
    message = 'Recarga manual: +1 de energía en todos los territorios.'
    render()
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && selected) {
      selected = null
      message = ''
      render()
    }
  }

  function render() {
    const tick = tickNow()
    renderedTick = tick
    const targets = validTargets()
    const isTarget = (row, col) => targets.some((t) => t.row === row && t.col === col)

    board.cells.forEach((cell, index) => {
      const { row, col } = fromIndex(index)
      const energy = effectiveEnergy(cell, tick)
      const el = cellEls[index]
      el.textContent = String(energy)
      el.className = `cell cell--${cell.owner}`
      el.classList.toggle('is-selected', selected?.row === row && selected?.col === col)
      el.classList.toggle('is-target', isTarget(row, col))
      el.disabled = result.finished
      el.setAttribute(
        'aria-label',
        `Fila ${row + 1}, columna ${col + 1}: ${OWNER_LABEL[cell.owner]}, ${energy}`,
      )
    })

    const scores = result.finished ? result.scores : calculateScore(board, tick)
    for (const player of ['blue', 'orange']) {
      scoreEls[player].textContent = String(scores[player].points)
      detailEls[player].textContent =
        `(${scores[player].territories} territorios, ${scores[player].energy} de energía)`
    }
    if (result.finished) timerEl.textContent = '0.0'
    messageEl.textContent = message
  }

  root.querySelector('[data-action="recharge"]').addEventListener('click', manualRecharge)
  root.querySelector('[data-action="restart"]').addEventListener('click', newGame)
  document.addEventListener('keydown', onKeyDown)

  newGame()

  return function unmount() {
    clearInterval(timerId)
    document.removeEventListener('keydown', onKeyDown)
    root.innerHTML = ''
  }
}

function describeMove(move) {
  if (move.type === 'conquest') return '¡Casilla conquistada!'
  if (move.type === 'wear') return 'Desgaste: la casilla resiste, pero pierde energía.'
  return `Refuerzo: +${move.amount} de energía.`
}

function describeResult({ reason, winner }) {
  if (reason === 'elimination') {
    return winner === PLAYER ? '¡Has eliminado al rival! Has ganado.' : 'Te han eliminado.'
  }
  if (winner === null) return 'Fin del tiempo: empate.'
  return winner === PLAYER ? 'Fin del tiempo: ¡has ganado!' : 'Fin del tiempo: gana el naranja.'
}
