// Página de entrenamiento local: el jugador azul contra rivales que no se mueven.
// Modo duel (1 rival, 7 × 7) o tots contra tots (3 rivales, 9 × 9).
// Solo usa la lógica de src/game/; aquí no hay reglas del juego, solo DOM y estado de la vista.
// Estructura según el mockup de escritorio de la sección 9 de la propuesta.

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
import { calculateScore, rankPlayers, determineWinner } from '../game/score.js'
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
// Inicial de cada facción en la casilla (sección 7): la propiedad no depende solo del color.
const MARK = { blue: 'B', purple: 'V', orange: 'T', pink: 'R', neutral: 'N' }

/**
 * Monta la página de entrenamiento dentro de `root`.
 * Devuelve una función que la desmonta (para el temporizador y los listeners).
 */
export function mountTraining(root) {
  root.innerHTML = `
    <div class="game">
      <header class="topbar">
        <span class="brand">NUMWARS</span>
        <span class="topbar__title muted">Entrenamiento local</span>
        <label class="topbar__mode">
          <span class="visually-hidden">Modo de juego</span>
          <select class="select" data-mode>
            <option value="${MODE.DUEL}">Duel · 1 rival · 7 × 7</option>
            <option value="${MODE.FFA}">Tots contra tots · 3 rivales · 9 × 9</option>
          </select>
        </label>
      </header>

      <section class="scoreboard" data-scoreboard aria-label="Marcadores"></section>

      <div class="game__layout">
        <aside class="card panel" aria-labelledby="panel-me-title">
          <h2 class="card__title" id="panel-me-title">Tú</h2>
          <dl class="stats" data-me></dl>
          <h3 class="panel__subtitle">Ayuda</h3>
          <ul class="help">
            <li>Selecciona una casilla tuya y después una adyacente.</li>
            <li>Si es tuya, la refuerzas; si no, la atacas.</li>
            <li>Cada 3 s tus territorios recuperan 1 de energía (máx. 15).</li>
            <li><kbd>Esc</kbd> cancela la selección.</li>
          </ul>
          <div class="panel__actions">
            <button type="button" class="btn btn--primary btn--block" data-action="restart">
              Reiniciar con nueva semilla
            </button>
            <button type="button" class="btn btn--secondary btn--block" data-action="recharge">
              Recarga manual (+1)
            </button>
          </div>
          <p class="panel__seed muted">Semilla: <code data-seed></code></p>
        </aside>

        <div class="board-wrap">
          <div class="board" role="grid"></div>
        </div>

        <aside class="card panel" aria-labelledby="panel-side-title">
          <h2 class="card__title" id="panel-side-title" data-side-title></h2>
          <div data-side></div>
        </aside>
      </div>

      <p class="game__status" data-message aria-live="polite"></p>
    </div>
  `

  const $ = (selector) => root.querySelector(selector)
  const boardEl = $('.board')
  const scoreboardEl = $('[data-scoreboard]')
  const messageEl = $('[data-message]')
  const seedEl = $('[data-seed]')
  const meEl = $('[data-me]')
  const sideTitleEl = $('[data-side-title]')
  const sideEl = $('[data-side]')
  const modeEl = $('[data-mode]')
  const restartEl = $('[data-action="restart"]')
  const rechargeEl = $('[data-action="recharge"]')

  let mode = MODE.DUEL
  let board
  let seed
  let startsAt
  let endsAt
  let cellEls = []
  let previousOwners = []
  let timerEl = null
  let shownTime = ''
  let selected = null // { row, col } del origen seleccionado
  let message = ''
  let messageKind = 'info' // 'info' | 'error' | 'success'
  let result = { finished: false }
  let renderedTick = -1
  let timerId = null

  const clock = () => ({ now: Date.now(), startsAt, endsAt })
  const tickNow = () => currentTick(Date.now(), startsAt, endsAt)

  function setMessage(text, kind = 'info') {
    message = text
    messageKind = kind
  }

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
      button.innerHTML = '<span class="cell__mark" aria-hidden="true"></span><span class="cell__value tabular"></span>'
      button.addEventListener('click', () => onCellClick(row, col))
      boardEl.append(button)
      return button
    })
    previousOwners = board.cells.map((cell) => cell.owner)
  }

  // Marcadores: la mitad de los jugadores a cada lado del reloj (blau | temps | taronja).
  function buildScoreboard() {
    const half = Math.ceil(board.players.length / 2)
    const block = (player) => `
      <div class="scoreboard__player scoreboard__player--${player}" data-player="${player}">
        <span class="scoreboard__name">${LABEL[player]}</span>
        <span class="scoreboard__points tabular"><span data-points>0</span> pts</span>
        <span class="scoreboard__detail muted" data-detail></span>
      </div>`
    scoreboardEl.dataset.players = String(board.players.length)
    scoreboardEl.innerHTML = `
      ${board.players.slice(0, half).map(block).join('')}
      <div class="scoreboard__clock">
        <span class="scoreboard__name">Tiempo restante</span>
        <span class="scoreboard__time tabular" data-timer>00:00</span>
      </div>
      ${board.players.slice(half).map(block).join('')}`
    timerEl = scoreboardEl.querySelector('[data-timer]')
    shownTime = ''
  }

  function newGame() {
    const config = getModeConfig(mode)
    seed = (Math.random() * 2 ** 32) >>> 0
    board = createBoard(mode, mulberry32(seed))
    startsAt = Date.now()
    endsAt = startsAt + config.durationMs
    selected = null
    setMessage('Selecciona una casilla propia y una adyacente.')
    result = { finished: false }
    seedEl.textContent = String(seed)
    sideTitleEl.textContent = board.players.length > 2 ? 'Clasificación' : 'Rival'
    rechargeEl.disabled = false
    buildBoard()
    buildScoreboard()
    clearInterval(timerId)
    timerId = setInterval(onTimer, 100)
    updateTimer()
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
    // Los rivales no se mueven, así que solo elimina el azul; el orden de eliminación
    // no se guarda en el entrenamiento (los eliminados cuentan como simultáneos).
    result = determineWinner(board, Date.now(), startsAt, endsAt)
    if (result.finished) {
      clearInterval(timerId)
      selected = null
      rechargeEl.disabled = true
      setMessage(describeResult(result), result.winner === PLAYER ? 'success' : 'info')
    }
  }

  function updateTimer() {
    const remaining = result.finished ? 0 : Math.max(0, endsAt - Date.now())
    const seconds = Math.ceil(remaining / 1000)
    const text = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
    if (text !== shownTime) {
      timerEl.textContent = text
      shownTime = text
    }
  }

  function onTimer() {
    checkEnd()
    updateTimer()
    // El tablero solo se repinta cuando cambia el tick (regeneración) o al acabar.
    if (tickNow() !== renderedTick || result.finished) render()
  }

  function onCellClick(row, col) {
    if (result.finished) return
    const target = { row, col }

    // Clic en el origen seleccionado: cancelar.
    if (selected && selected.row === row && selected.col === col) {
      selected = null
      setMessage('Selección cancelada.')
      return render()
    }

    if (selected) {
      const move = playMove(board, PLAYER, selected, target, clock())
      if (move.ok) {
        board = applyChanges(board, move.changes)
        selected = null
        setMessage(describeMove(move), 'success')
        checkEnd()
        return render()
      }
      // Otra casilla propia que no es destino: cambiar de origen.
      if (getCell(board, row, col).owner === PLAYER && !isAdjacent(selected, target)) {
        selected = target
        setMessage('Origen seleccionado. Elige una casilla adyacente.')
        return render()
      }
      setMessage(move.reason, 'error')
      return render()
    }

    if (getCell(board, row, col).owner !== PLAYER) {
      setMessage('Selecciona primero una casilla tuya (azul).', 'error')
      return render()
    }
    selected = target
    setMessage('Origen seleccionado. Elige una casilla adyacente.')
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
    setMessage('Recarga manual: +1 de energía en todos los territorios.')
    render()
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && selected) {
      selected = null
      setMessage('Selección cancelada.')
      render()
    }
  }

  function renderBoard(tick) {
    const targets = validTargets()
    const isTarget = (row, col) => targets.some((t) => t.row === row && t.col === col)

    board.cells.forEach((cell, index) => {
      const { row, col } = fromIndex(board, index)
      const energy = effectiveEnergy(cell, tick)
      const el = cellEls[index]
      const target = isTarget(row, col)
      el.querySelector('.cell__mark').textContent = MARK[cell.owner]
      el.querySelector('.cell__value').textContent = String(energy)
      el.className = `cell cell--${cell.owner}`
      el.classList.toggle('is-selected', selected?.row === row && selected?.col === col)
      el.classList.toggle('is-target', target)
      // Animación breve cuando la casilla cambia de dueño.
      if (previousOwners[index] !== cell.owner) {
        el.classList.add('is-changed')
        el.addEventListener('animationend', () => el.classList.remove('is-changed'), { once: true })
      }
      el.disabled = result.finished
      el.setAttribute(
        'aria-label',
        `Fila ${row + 1}, columna ${col + 1}: ${LABEL[cell.owner]}, ${energy}${target ? ', destino válido' : ''}`,
      )
    })
    previousOwners = board.cells.map((cell) => cell.owner)
  }

  function renderScores(scores) {
    for (const player of board.players) {
      const { territories, points } = scores[player]
      const el = scoreboardEl.querySelector(`[data-player="${player}"]`)
      el.querySelector('[data-points]').textContent = String(points)
      el.querySelector('[data-detail]').textContent =
        territories === 0 ? 'eliminado' : `${territories} ${territories === 1 ? 'territorio' : 'territorios'}`
      el.classList.toggle('is-eliminated', territories === 0)
    }
  }

  const statsList = (items) =>
    items.map(([term, value]) => `<div><dt>${term}</dt><dd class="tabular">${value}</dd></div>`).join('')

  function renderPanels(scores) {
    const me = scores[PLAYER]
    meEl.innerHTML = statsList([
      ['Puntos', me.points],
      ['Energía', me.energy],
      ['Territorios', me.territories],
    ])

    if (board.players.length === 2) {
      const rival = board.players.find((player) => player !== PLAYER)
      const { points, energy, territories } = scores[rival]
      sideEl.innerHTML = `
        <p class="rival rival--${rival}">${LABEL[rival]}</p>
        <dl class="stats">${statsList([
          ['Puntos', points],
          ['Energía', energy],
          ['Territorios', territories],
        ])}</dl>
        <p class="muted panel__note">Estado: ${territories === 0 ? 'eliminado' : 'estático (no se mueve)'}</p>`
      return
    }

    // Clasificación en directo: supervivientes por puntos y eliminados tachados al final.
    const ranking = result.finished ? result.ranking : rankPlayers(scores)
    sideEl.innerHTML = `<ol class="ranking">${ranking
      .map(
        ({ player, position, points, eliminated }) => `
          <li class="ranking__row ranking__row--${player}${eliminated ? ' is-eliminated' : ''}">
            <span class="ranking__pos tabular">${position}.</span>
            <span class="ranking__name">${LABEL[player]}</span>
            <span class="ranking__points tabular">${points}</span>
          </li>`,
      )
      .join('')}</ol>`
  }

  function render() {
    const tick = tickNow()
    renderedTick = tick
    renderBoard(tick)
    const scores = result.finished ? result.scores : calculateScore(board, tick)
    renderScores(scores)
    renderPanels(scores)
    messageEl.textContent = message
    messageEl.dataset.kind = messageKind
  }

  modeEl.addEventListener('change', () => {
    mode = modeEl.value
    newGame()
  })
  rechargeEl.addEventListener('click', manualRecharge)
  restartEl.addEventListener('click', newGame)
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
