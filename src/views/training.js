// Página de entrenamiento local: el jugador azul contra rivales que no se mueven.
// Modo duel (1 rival, 7 × 7) o tots contra tots (3 rivales, 9 × 9).
// Solo usa la lógica de src/game/; aquí no hay reglas del juego, solo DOM y estado de la vista.

import {
  MAX_ENERGY,
  OWNER,
  MODE,
  getModeConfig,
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

const PLAYER = OWNER.BLUE
const DIRECTIONS = [[-1, 0], [1, 0], [0, -1], [0, 1]]
const LABEL = {
  blue: 'Azul',
  purple: 'Violeta',
  orange: 'Naranja',
  pink: 'Rosa',
  neutral: 'Neutral',
}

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
        Los rivales no se mueven.
      </p>

      <label class="training__mode">
        Modo:
        <select data-mode>
          <option value="${MODE.DUEL}">Duel: 1 rival en 7 × 7 (90 s)</option>
          <option value="${MODE.FFA}">Tots contra tots: 3 rivales en 9 × 9 (120 s)</option>
        </select>
      </label>

      <section class="training__status">
        <div class="timer">Tiempo: <strong data-timer>0.0</strong> s</div>
        <ul class="scores" data-scores aria-live="polite"></ul>
      </section>

      <div class="board" role="grid"></div>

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
  const scoresEl = root.querySelector('[data-scores]')
  const modeEl = root.querySelector('[data-mode]')

  let mode = MODE.DUEL
  let board
  let seed
  let startsAt
  let endsAt
  let cellEls = []
  let selected = null // { row, col } del origen seleccionado
  let message = ''
  let result = { finished: false }
  let renderedTick = -1
  let timerId = null

  const clock = () => ({ now: Date.now(), startsAt, endsAt })
  const tickNow = () => currentTick(Date.now(), startsAt, endsAt)

  // Crea las casillas del tablero (7 × 7 o 9 × 9); en cada render solo se actualizan.
  function buildBoard() {
    boardEl.replaceChildren()
    boardEl.style.setProperty('--size', board.size)
    boardEl.setAttribute('aria-label', `Tablero ${board.size} por ${board.size}`)
    cellEls = board.cells.map((_, index) => {
      const { row, col } = fromIndex(board, index)
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'cell'
      button.addEventListener('click', () => onCellClick(row, col))
      boardEl.append(button)
      return button
    })
  }

  function newGame() {
    const config = getModeConfig(mode)
    seed = (Math.random() * 2 ** 32) >>> 0
    board = createBoard(mode, mulberry32(seed))
    startsAt = Date.now()
    endsAt = startsAt + config.durationMs
    selected = null
    message = ''
    result = { finished: false }
    seedEl.textContent = String(seed)
    buildBoard()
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
    // Los rivales no se mueven, así que el único que puede eliminar es el azul; el
    // orden de eliminación no se guarda en el entrenamiento (cuentan como simultáneos).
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
      const { row, col } = fromIndex(board, index)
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

  function renderScores(tick) {
    const scores = result.finished ? result.scores : calculateScore(board, tick)
    const position = Object.fromEntries(
      (result.ranking ?? []).map(({ player, position: p }) => [player, p]),
    )
    scoresEl.replaceChildren(
      ...board.players.map((player) => {
        const { territories, energy, points } = scores[player]
        const li = document.createElement('li')
        li.className = `score score--${player}`
        if (territories === 0) li.classList.add('is-eliminated')
        const place = position[player] ? `${position[player]}º · ` : ''
        li.innerHTML = `${place}${LABEL[player]}: <strong>${points}</strong>
          <small>${territories} terr. · ${energy} energía${territories === 0 ? ' · eliminado' : ''}</small>`
        return li
      }),
    )
  }

  function render() {
    const tick = tickNow()
    renderedTick = tick
    const targets = validTargets()
    const isTarget = (row, col) => targets.some((t) => t.row === row && t.col === col)

    board.cells.forEach((cell, index) => {
      const { row, col } = fromIndex(board, index)
      const energy = effectiveEnergy(cell, tick)
      const el = cellEls[index]
      el.textContent = String(energy)
      el.className = `cell cell--${cell.owner}`
      el.classList.toggle('is-selected', selected?.row === row && selected?.col === col)
      el.classList.toggle('is-target', isTarget(row, col))
      el.disabled = result.finished
      el.setAttribute('aria-label', `Fila ${row + 1}, columna ${col + 1}: ${LABEL[cell.owner]}, ${energy}`)
    })

    renderScores(tick)
    if (result.finished) timerEl.textContent = '0.0'
    messageEl.textContent = message
  }

  modeEl.addEventListener('change', () => {
    mode = modeEl.value
    newGame()
  })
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

function describeResult({ reason, winner, winners }) {
  const prefix = reason === 'elimination' ? '¡Último superviviente!' : 'Fin del tiempo:'
  if (winner === PLAYER) return `${prefix} has ganado.`
  if (winner) return `${prefix} gana ${LABEL[winner].toLowerCase()}.`
  const names = winners.map((player) => LABEL[player].toLowerCase()).join(' y ')
  return `${prefix} empate en la 1ª posición entre ${names}.`
}
