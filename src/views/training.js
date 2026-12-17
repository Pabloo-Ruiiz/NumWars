// Página de entrenamiento local: el jugador azul contra bots de nivel medio.
// Modo duel (1 rival, 7 × 7) o todos contra todos (3 rivales, 9 × 9).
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
  isGenerator,
} from '../game/board.js'
import { cellEnergy, currentTick, materializeCell, regenRate } from '../game/energy.js'
import { isAdjacent, validateMove, playMove } from '../game/moves.js'
import { calculateScore, rankPlayers, determineWinner } from '../game/score.js'
import { BOT_MOVE_MS, chooseBotMove } from '../game/bot.js'
import { BOLT_SVG, buildBoardGrid, bumpScore, cellAnimation, paintCell, pulse } from './boardGrid.js'
import '../styles/game.css'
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
const URGENT_SECONDS = 10 // últimos segundos: el reloj se pone en rojo
const BOT_START_MS = 2500 // margen inicial antes de que los bots empiecen a jugar
const BOT_JITTER_MS = 400 // variación aleatoria entre turnos de bot (no van al compás)

// Iconos de los botones (SVG propios, trazo de 2 px).
const ICON_RESTART =
  '<svg class="btn__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const ICON_RECHARGE =
  '<svg class="btn__icon" viewBox="26 24 12 16" aria-hidden="true" focusable="false"><path d="M34.2 24.5 26.8 33.4h4.6l-1.6 6.1 7.4-8.9h-4.6z" fill="currentColor"/></svg>'

const chip = (player) =>
  `<span class="faction-chip faction-chip--${player}" aria-hidden="true">${MARK[player]}</span>`

// Fila de estadística con un medidor opcional (fracción entre 0 y 1).
const statRow = (key, term, meter = false) => `
  <div class="stat stat--${key}">
    <dt>${term}</dt>
    <dd>
      <span class="stat__value tabular" data-stat="${key}">0</span>
      ${meter ? `<span class="stat__of tabular" data-of="${key}"></span><span class="meter" aria-hidden="true"><span class="meter__fill" data-meter="${key}"></span></span>` : ''}
    </dd>
  </div>`

const statBlock = () => statRow('points', 'Puntos') + statRow('energy', 'Energía', true) + statRow('territories', 'Territorios', true)

/**
 * Monta la página de entrenamiento dentro de `root`.
 * Devuelve una función que la desmonta (para el temporizador y los listeners).
 */
export function mountTraining(root) {
  root.innerHTML = `
    <section class="game game--training has-backdrop">
      <div class="page-backdrop" aria-hidden="true"></div>

      <header class="arena-head">
        <div class="arena-head__title">
          <h1 class="arena-head__heading">Entrenamiento</h1>
          <p class="arena-head__meta">Semilla <code class="tabular" data-seed></code></p>
        </div>
        <fieldset class="mode-switch arena-head__modes" data-mode>
          <legend class="visually-hidden">Modo de juego</legend>
          <label class="mode-switch__tab mode-switch__tab--duel">
            <input class="visually-hidden" type="radio" name="training-mode" value="${MODE.DUEL}" checked />
            <span class="mode-switch__swatch" aria-hidden="true"><i></i><i></i></span>
            <span class="mode-switch__text">Duelo <span class="mode-switch__meta">7 × 7</span></span>
          </label>
          <label class="mode-switch__tab mode-switch__tab--ffa">
            <input class="visually-hidden" type="radio" name="training-mode" value="${MODE.FFA}" />
            <span class="mode-switch__swatch" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
            <span class="mode-switch__text">Todos contra todos <span class="mode-switch__meta">9 × 9</span></span>
          </label>
        </fieldset>
        <div class="arena-head__actions">
          <button type="button" class="btn btn--secondary btn--tool" data-action="recharge" aria-label="Recarga manual (+1)" title="Recarga manual (+1)">
            ${ICON_RECHARGE}<span class="btn__label">Recarga manual</span><span class="btn__badge tabular">+1</span>
          </button>
          <button type="button" class="btn btn--primary btn--tool" data-action="restart" aria-label="Reiniciar con nueva semilla" title="Reiniciar con nueva semilla">
            ${ICON_RESTART}<span class="btn__label">Reiniciar</span>
          </button>
        </div>
      </header>

      <div class="arena">
        <aside class="arena-panel arena-panel--me" aria-labelledby="panel-me-title">
          <header class="arena-panel__head">
            ${chip(PLAYER)}
            <h2 class="arena-panel__title" id="panel-me-title">Tú <span class="arena-panel__sub">${LABEL[PLAYER]}</span></h2>
          </header>
          <dl class="stat-list" data-me>${statBlock()}</dl>
          <details class="help-box" data-help>
            <summary>Cómo se juega</summary>
            <ul class="help">
              <li>Juegas contra bots de nivel medio: atacan, defienden y van a por los generadores, pero a veces se equivocan.</li>
              <li>Selecciona una casilla tuya y después una adyacente.</li>
              <li>Si es tuya, la refuerzas; si no, la atacas.</li>
              <li>Cada 3 s tus territorios recuperan 1 de energía (máx. 15).</li>
              <li>${BOLT_SVG} Los generadores recuperan 2 en vez de 1 si son tuyos.</li>
              <li>Flechas para moverte por el tablero, <kbd>Enter</kbd> para elegir y <kbd>Esc</kbd> para cancelar.</li>
            </ul>
          </details>
        </aside>

        <div class="arena-board">
          <section class="hud" aria-label="Marcadores">
            <div class="hud__scores" data-scoreboard></div>
            <div class="territory-bar" data-territory aria-hidden="true"></div>
          </section>
          <div class="board-wrap">
            <div class="board" role="grid" aria-label="Tablero"></div>
          </div>
          <p class="arena-status" data-message role="status" aria-live="polite" aria-atomic="true"></p>
        </div>

        <aside class="arena-panel arena-panel--side" aria-labelledby="panel-side-title">
          <header class="arena-panel__head" data-side-head></header>
          <div class="arena-panel__body" data-side></div>
          <section class="legend" aria-labelledby="legend-title">
            <h3 class="legend__title" id="legend-title">Leyenda</h3>
            <ul class="legend__list">
              <li><span class="legend__swatch legend__swatch--mine" aria-hidden="true"></span>Tu territorio</li>
              <li><span class="legend__swatch legend__swatch--enemy" aria-hidden="true"></span>Territorio rival</li>
              <li><span class="legend__swatch legend__swatch--neutral" aria-hidden="true"></span>Neutral</li>
              <li><span class="legend__swatch legend__swatch--generator" aria-hidden="true">${BOLT_SVG}</span>Generador</li>
              <li><span class="legend__swatch legend__swatch--target" aria-hidden="true"></span>Destino válido</li>
            </ul>
          </section>
        </aside>
      </div>
    </section>
  `

  const $ = (selector) => root.querySelector(selector)
  const boardEl = $('.board')
  const scoreboardEl = $('[data-scoreboard]')
  const territoryEl = $('[data-territory]')
  const messageEl = $('[data-message]')
  const seedEl = $('[data-seed]')
  const meEl = $('[data-me]')
  const sideHeadEl = $('[data-side-head]')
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
  // Estado pintado en el render anterior, para animar solo lo que cambia.
  let previousCells = [] // [{ owner, energy }]
  let previousPoints = {} // { jugador: puntos }
  let movedFrom = new Set() // orígenes de movimientos (pierden energía, pero no es desgaste)
  let eliminationOrder = [] // jugadores en el orden en que se quedan sin territorios
  let nextBotAt = {} // { bot: instante de su próximo movimiento }
  let rng = Math.random
  let timerEl = null
  let clockEl = null
  let timeBarEl = null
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
  // El Tab entra en el tablero por la casilla inicial del jugador.
  function buildBoard() {
    boardEl.setAttribute('aria-label', `Tablero ${board.size} por ${board.size}`)
    const grid = buildBoardGrid(boardEl, board.size, onCellClick)
    cellEls = grid.cells
    const start = fromIndex(board, board.cells.findIndex((cell) => cell.owner === PLAYER))
    grid.setEntry(start.row, start.col)
    previousCells = []
    previousPoints = {}
  }

  // Marcadores: la mitad de los jugadores a cada lado del reloj (azul | tiempo | naranja).
  // Debajo, la barra de dominio: el reparto del tablero entre facciones y casillas neutrales.
  function buildScoreboard() {
    const half = Math.ceil(board.players.length / 2)
    const block = (player) => `
      <div class="score score--${player}" data-player="${player}">
        ${chip(player)}
        <div class="score__body">
          <span class="score__name">${LABEL[player]}${player === PLAYER ? ' <span class="score__you">Tú</span>' : ''}</span>
          <span class="score__detail" data-detail></span>
        </div>
        <span class="score__points tabular"><span data-points>0</span><span class="score__unit">pts</span></span>
      </div>`
    scoreboardEl.dataset.players = String(board.players.length)
    scoreboardEl.innerHTML = `
      ${board.players.slice(0, half).map(block).join('')}
      <div class="clock" data-clock>
        <span class="clock__label">Tiempo</span>
        <span class="clock__time tabular" data-timer>00:00</span>
        <span class="clock__bar"><span class="clock__fill" data-time-bar></span></span>
      </div>
      ${board.players.slice(half).map(block).join('')}`
    const order = [...board.players.slice(0, half), OWNER.NEUTRAL, ...board.players.slice(half)]
    territoryEl.innerHTML = order
      .map((player) => `<span class="territory-bar__part territory-bar__part--${player}" data-share="${player}"></span>`)
      .join('')
    timerEl = scoreboardEl.querySelector('[data-timer]')
    clockEl = scoreboardEl.querySelector('[data-clock]')
    timeBarEl = scoreboardEl.querySelector('[data-time-bar]')
    shownTime = ''
  }

  // Cabecera y cuerpo del panel derecho: el rival (duelo) o la clasificación (4 jugadores).
  function buildSidePanel() {
    if (board.players.length === 2) {
      const rival = board.players.find((player) => player !== PLAYER)
      sideHeadEl.innerHTML = `${chip(rival)}<h2 class="arena-panel__title" id="panel-side-title">Rival <span class="arena-panel__sub">${LABEL[rival]}</span></h2>
        <span class="arena-panel__badge" data-rival-state></span>`
      sideEl.innerHTML = `<dl class="stat-list" data-rival>${statBlock()}</dl>`
      sideEl.parentElement.style.setProperty('--side-faction', `var(--color-${rival})`)
    } else {
      sideHeadEl.innerHTML = `<h2 class="arena-panel__title" id="panel-side-title">Clasificación <span class="arena-panel__sub">en directo</span></h2>`
      sideEl.innerHTML = '<ol class="standings" data-standings></ol>'
    }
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
    eliminationOrder = []
    movedFrom = new Set()
    rng = mulberry32(seed ^ 0x9e3779b9)
    // Los bots arrancan escalonados para no decidir todos en el mismo instante.
    nextBotAt = {}
    board.players
      .filter((player) => player !== PLAYER)
      .forEach((bot, i) => {
        nextBotAt[bot] = startsAt + BOT_START_MS + (i * BOT_MOVE_MS) / 3
      })
    seedEl.textContent = String(seed)
    rechargeEl.disabled = false
    buildBoard()
    buildScoreboard()
    buildSidePanel()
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
    // Registra a los jugadores que se acaban de quedar sin territorios (orden de eliminación).
    for (const player of board.players) {
      if (!eliminationOrder.includes(player) && !board.cells.some((cell) => cell.owner === player)) {
        eliminationOrder.push(player)
      }
    }
    result = determineWinner(board, Date.now(), startsAt, endsAt, eliminationOrder)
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
      // Barra de tiempo restante (transform: no provoca reflow) y aviso en los últimos segundos.
      timeBarEl.style.transform = `scaleX(${remaining / (endsAt - startsAt)})`
      clockEl.classList.toggle('is-urgent', !result.finished && seconds <= URGENT_SECONDS)
      clockEl.classList.toggle('is-over', result.finished)
    }
  }

  // Turno de los bots: cada uno juega cuando le toca (como mucho un movimiento por bot).
  function playBots() {
    const now = Date.now()
    let moved = false
    for (const bot of Object.keys(nextBotAt)) {
      if (result.finished || now < nextBotAt[bot]) continue
      nextBotAt[bot] = now + BOT_MOVE_MS + Math.round((rng() - 0.5) * 2 * BOT_JITTER_MS)
      if (eliminationOrder.includes(bot)) continue
      const move = chooseBotMove(board, bot, clock(), rng)
      if (!move) continue
      board = applyChanges(board, move.changes)
      movedFrom.add(move.from.row * board.size + move.from.col)
      moved = true
      // Si el bot conquista mi origen seleccionado, la selección deja de valer.
      if (selected && getCell(board, selected.row, selected.col).owner !== PLAYER) {
        selected = null
        setMessage('Te han conquistado la casilla seleccionada.', 'error')
      }
      checkEnd()
    }
    return moved
  }

  function onTimer() {
    const botMoved = playBots()
    checkEnd()
    updateTimer()
    // El tablero solo se repinta cuando cambia el tick (regeneración) o al acabar.
    if (botMoved || tickNow() !== renderedTick || result.finished) render()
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
        movedFrom.add(selected.row * board.size + selected.col)
        selected = null
        setMessage(describeMove(move), 'success')
        checkEnd()
        render()
        // El refuerzo sube la energía (no cambia de dueño): se marca con su propio pulso.
        if (move.type !== 'conquest' && move.type !== 'wear') pulse(cellEls[row * board.size + col], 'is-boosted')
        return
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
      const { row, col } = fromIndex(board, index)
      const rate = regenRate(board, row, col) // los generadores, +2
      const current = materializeCell(cell, tick, rate)
      changes.push({
        row,
        col,
        cell: { ...current, energy: Math.min(MAX_ENERGY, current.energy + rate) },
      })
    })
    board = applyChanges(board, changes)
    setMessage('Recarga manual: +1 de energía en todos los territorios (+2 en los generadores).')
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
      const energy = cellEnergy(board, row, col, tick)
      const el = cellEls[index]
      const target = isTarget(row, col)
      paintCell(el, {
        row,
        col,
        owner: cell.owner,
        energy,
        mark: MARK[cell.owner],
        label: LABEL[cell.owner],
        selected: selected?.row === row && selected?.col === col,
        target,
        disabled: result.finished,
        generator: isGenerator(board, row, col),
        mine: cell.owner === PLAYER,
      })
      // Conquista o desgaste: una bajada de energía que no sea un origen es un ataque.
      const animation = cellAnimation(previousCells[index], { owner: cell.owner, energy }, !movedFrom.has(index))
      if (animation) pulse(el, animation)
      previousCells[index] = { owner: cell.owner, energy }
    })
    movedFrom.clear()
  }

  function renderScores(scores) {
    for (const player of board.players) {
      const { territories, points } = scores[player]
      const el = scoreboardEl.querySelector(`[data-player="${player}"]`)
      el.querySelector('[data-points]').textContent = String(points)
      bumpScore(el.querySelector('.score__points'), previousPoints[player], points)
      previousPoints[player] = points
      el.querySelector('[data-detail]').textContent =
        territories === 0 ? 'Eliminado' : `${territories} ${territories === 1 ? 'territorio' : 'territorios'}`
      el.classList.toggle('is-eliminated', territories === 0)
    }
    // Barra de dominio: cada parte crece según sus casillas (las neutrales, en el centro).
    const total = board.cells.length
    const owned = board.players.reduce((sum, player) => sum + scores[player].territories, 0)
    for (const part of territoryEl.children) {
      const player = part.dataset.share
      const count = player === OWNER.NEUTRAL ? total - owned : scores[player].territories
      part.style.flexGrow = String(count)
    }
  }

  // Rellena un bloque de estadísticas (Puntos, Energía, Territorios) sin recrearlo, para que
  // los medidores se animen. Energía sobre el máximo posible; territorios sobre el tablero.
  function fillStats(container, { points, energy, territories }) {
    const total = board.cells.length
    const maxEnergy = territories * MAX_ENERGY
    const values = {
      points: [points],
      energy: [energy, `/ ${maxEnergy}`, maxEnergy ? energy / maxEnergy : 0],
      territories: [territories, `/ ${total}`, territories / total],
    }
    for (const [key, [value, of, fraction]] of Object.entries(values)) {
      container.querySelector(`[data-stat="${key}"]`).textContent = String(value)
      if (of === undefined) continue
      container.querySelector(`[data-of="${key}"]`).textContent = of
      container.querySelector(`[data-meter="${key}"]`).style.transform = `scaleX(${fraction})`
    }
  }

  function renderPanels(scores) {
    fillStats(meEl, scores[PLAYER])

    if (board.players.length === 2) {
      const rival = board.players.find((player) => player !== PLAYER)
      fillStats(sideEl.querySelector('[data-rival]'), scores[rival])
      const state = sideHeadEl.querySelector('[data-rival-state]')
      state.textContent = scores[rival].territories === 0 ? 'Eliminado' : 'Bot medio'
      state.title = scores[rival].territories === 0 ? '' : 'Rival controlado por la máquina (nivel medio)'
      return
    }

    // Clasificación en directo: supervivientes por puntos y eliminados tachados al final.
    const ranking = result.finished ? result.ranking : rankPlayers(scores, eliminationOrder)
    sideEl.querySelector('[data-standings]').innerHTML = ranking
      .map(
        ({ player, position, points, eliminated }) => `
          <li class="standings__row${player === PLAYER ? ' is-me' : ''}${eliminated ? ' is-eliminated' : ''}">
            <span class="standings__pos tabular">${position}</span>
            ${chip(player)}
            <span class="standings__name">${LABEL[player]}${player === PLAYER ? ' <span class="score__you">Tú</span>' : ''}</span>
            <span class="standings__points tabular">${eliminated ? 'Eliminado' : `${points}<span class="score__unit">pts</span>`}</span>
          </li>`,
      )
      .join('')
  }

  function render() {
    const tick = tickNow()
    renderedTick = tick
    renderBoard(tick)
    const scores = result.finished ? result.scores : calculateScore(board, tick)
    renderScores(scores)
    renderPanels(scores)
    // Región aria-live: solo se escribe si el mensaje cambia, para no repetirlo en cada recarga.
    if (messageEl.textContent !== message) messageEl.textContent = message
    messageEl.dataset.kind = messageKind
  }

  modeEl.addEventListener('change', (event) => {
    mode = event.target.value
    newGame()
  })
  rechargeEl.addEventListener('click', manualRecharge)
  restartEl.addEventListener('click', newGame)
  // Ayuda abierta solo si hay sitio: plegada en móvil y en ventanas bajas (para que en
  // ordenador quepa todo sin desplazarse).
  $('[data-help]').open = matchMedia('(min-width: 640px) and (min-height: 860px)').matches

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
