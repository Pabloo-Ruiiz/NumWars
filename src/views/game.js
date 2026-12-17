// Pantalla de partida /partida/:id (sección 9) con el panel de resultado (sección 10).
//
// Carga la partida y las casillas por REST, se suscribe a los cambios de cells por
// Realtime y juega con la lógica testeada de src/game/: moves.js valida y calcula cada
// movimiento, sync.js lo aplica de forma optimista y gestiona las versiones, y
// games.applyMove lo guarda. Aquí no hay reglas del juego: solo red, estado de la vista y DOM.

import { auth } from '../api/auth.js'
import { measureClockOffset } from '../api/clock.js'
import { eliminationOrder, games, GAME_ERROR } from '../api/games.js'
import { realtime } from '../api/realtime.js'
import { applyChanges, createBoard, fromIndex, getCell, isGenerator, OWNER } from '../game/board.js'
import { cellEnergy, currentTick } from '../game/energy.js'
import { isAdjacent, playMove, validateMove } from '../game/moves.js'
import { calculateScore, determineWinner, rankPlayers, TERRITORY_POINTS } from '../game/score.js'
import {
  applyOptimistic,
  applyRemoteChange,
  confirmMove,
  createSync,
  loadOfficial,
  rejectMove,
  REMOTE,
  sendableMoves,
  markSent,
  serverNow,
  viewBoard,
} from '../game/sync.js'
import { escapeHtml } from './dom.js'
import { BOLT_SVG, buildBoardGrid, bumpScore, cellAnimation, paintCell, pulse } from './boardGrid.js'
import '../styles/game.css'

const LOOP_MS = 200
const WAITING_POLL_MS = 3000
const DIRECTIONS = [[-1, 0], [1, 0], [0, -1], [0, 1]]
const LABEL = { blue: 'Azul', purple: 'Violeta', orange: 'Naranja', pink: 'Rosa', neutral: 'Neutral' }
// Inicial de cada facción en la casilla (sección 7): la propiedad no depende solo del color.
const MARK = { blue: 'B', purple: 'V', orange: 'T', pink: 'R', neutral: 'N' }

const formatTime = (ms) => {
  const seconds = Math.ceil(Math.max(0, ms) / 1000)
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

// Tablero a partir de las casillas descargadas ([{ row, col, cell }]).
function boardFromCells(mode, cells) {
  return applyChanges(createBoard(mode, () => 0), cells)
}

export function mountGame(outlet, { params, navigate }) {
  const gameId = params.id
  const user = auth.getUser()

  outlet.innerHTML = `
    <div class="game">
      <header class="topbar">
        <h1 class="topbar__heading">Partida en directo</h1>
        <span class="muted topbar__title" data-connection>Conectando…</span>
      </header>

      <section class="scoreboard" data-scoreboard aria-label="Marcadores"></section>

      <div class="game__layout">
        <aside class="card panel" aria-labelledby="game-me-title">
          <h2 class="card__title" id="game-me-title">Tú</h2>
          <dl class="stats" data-me></dl>
          <details class="help-box" data-help>
            <summary class="panel__subtitle">Ayuda</summary>
          <ul class="help">
            <li>Selecciona una casilla tuya y después una adyacente.</li>
            <li>Si es tuya, la refuerzas; si no, la atacas.</li>
            <li>Cada 3 s tus territorios recuperan 1 de energía (máx. 15).</li>
            <li>${BOLT_SVG} Los generadores recuperan 2 en vez de 1 si son tuyos.</li>
            <li>Flechas para moverte por el tablero, <kbd>Enter</kbd> para elegir y <kbd>Esc</kbd> para cancelar.</li>
          </ul>
          </details>
        </aside>

        <div class="board-wrap">
          <div class="board board--loading" role="grid" aria-busy="true" aria-label="Tablero"></div>
          <div class="countdown" data-countdown hidden>
            <span class="countdown__label">La partida empieza en</span>
            <span class="countdown__value tabular" data-countdown-value role="timer"></span>
          </div>
        </div>

        <aside class="card panel" aria-labelledby="game-side-title">
          <h2 class="card__title" id="game-side-title">Rival</h2>
          <div data-side><p class="muted panel__note">Cargando la partida…</p></div>
        </aside>
      </div>

      <p class="game__status" data-message role="status" aria-live="polite" aria-atomic="true">Cargando la partida…</p>

      <section class="card result" data-result hidden aria-labelledby="result-title" tabindex="-1">
        <h2 class="result__title" id="result-title" data-result-title></h2>
        <p class="muted" data-result-reason></p>
        <table class="table result__table">
          <caption class="visually-hidden">Clasificación final</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Jugador</th>
              <th scope="col" class="num">Puntos</th>
              <th scope="col" class="num">Territorios</th>
              <th scope="col" class="num">Energía</th>
            </tr>
          </thead>
          <tbody data-result-rows></tbody>
        </table>
        <div class="result__actions">
          <a class="btn btn--secondary" href="/">Volver al lobby</a>
          <button type="button" class="btn btn--primary" data-new-game>Nueva partida</button>
        </div>
      </section>
    </div>`

  const $ = (selector) => outlet.querySelector(selector)
  const boardEl = $('.board')
  const scoreboardEl = $('[data-scoreboard]')
  const meEl = $('[data-me]')
  const sideEl = $('[data-side]')
  const messageEl = $('[data-message]')
  const connectionEl = $('[data-connection]')
  const countdownEl = $('[data-countdown]')
  const countdownValueEl = $('[data-countdown-value]')
  const resultEl = $('[data-result]')

  // ---- Estado --------------------------------------------------------------
  let alive = true
  let phase = 'loading' // loading | waiting | countdown | playing | finishing | finished | error
  let game = null
  let players = []
  let myColor = null
  let byColor = {}
  let sync = null
  let offset = 0
  let selected = null
  let cellEls = []
  // Estado pintado en el render anterior, para animar solo lo que cambia.
  let previousCells = [] // [{ owner, energy }]
  let previousPoints = {} // { color: puntos }
  let movedFrom = -1 // origen de mi último movimiento local (pierde energía, pero no es desgaste)
  let woreAt = -1 // casilla rival que acabo de desgastar
  let renderedTick = -1
  let shownTime = ''
  let shownCountdown = ''
  let loopTimer = null
  let waitTimer = null
  let subscription = null
  let resyncing = null
  let resyncAgain = false
  let everSubscribed = false
  // Todos contra todos: colores eliminados en el orden en que se han detectado aquí. El
  // orden oficial es el de eliminated_at en game_players (lo guarda el primer cliente).
  let localEliminations = []

  const now = () => serverNow(offset)
  const clock = () => ({ now: now(), startsAt: game.startsAt, endsAt: game.endsAt })
  const tickNow = () => currentTick(now(), game.startsAt, game.endsAt)
  const territoriesOf = (board, color) => board.cells.filter((cell) => cell.owner === color).length
  const amEliminated = () => territoriesOf(sync.official, myColor) === 0

  // Orden de eliminación: el guardado en el servidor y, detrás, los detectados aquí que
  // todavía no se han guardado.
  function currentEliminationOrder() {
    const saved = eliminationOrder(players)
    return [...saved, ...localEliminations.filter((color) => !saved.includes(color))]
  }

  // Todos contra todos: cada jugador que se queda sin territorios queda eliminado. Cada
  // cliente que lo ve envía el PATCH; el filtro eliminated_at=is.null guarda solo el primero.
  function checkEliminations() {
    if (sync.official.players.length <= 2) return // en duel, la eliminación acaba la partida
    for (const color of sync.official.players) {
      if (localEliminations.includes(color) || territoriesOf(sync.official, color) > 0) continue
      localEliminations.push(color)
      if (color === myColor) {
        selected = null
        setMessage('Te has quedado sin territorios: estás eliminado. Puedes seguir mirando la partida.', 'error')
      }
      const player = byColor[color]
      if (player && player.eliminatedAt === null) {
        games.markEliminated(gameId, player.userId, now()).catch(() => {
          // Sin red: lo guardará otro cliente o se usará el orden local al cerrar.
        })
      }
    }
  }

  // Región aria-live: errores, cambios importantes y resultado. Las recargas de energía no
  // pasan por aquí, y un mensaje igual al anterior no se vuelve a escribir (ni a anunciar).
  function setMessage(text, kind = 'info') {
    if (messageEl.textContent !== text) messageEl.textContent = text
    messageEl.dataset.kind = kind
  }

  function fail(text) {
    phase = 'error'
    stopTimers()
    boardEl.classList.remove('board--loading')
    boardEl.setAttribute('aria-busy', 'false')
    sideEl.innerHTML = `<p class="muted panel__note">${escapeHtml(text)}</p>`
    setMessage(text, 'error')
    connectionEl.textContent = ''
  }

  function stopTimers() {
    clearInterval(loopTimer)
    clearTimeout(waitTimer)
  }

  // ---- Carga ---------------------------------------------------------------

  async function load() {
    try {
      const [loadedGame, loadedPlayers, measured] = await Promise.all([
        games.getGame(gameId),
        games.getPlayers(gameId),
        measureClockOffset().catch(() => null),
      ])
      if (!alive) return
      game = loadedGame
      players = loadedPlayers
      offset = measured ?? 0
    } catch (error) {
      if (!alive) return
      return fail(
        error.code === GAME_ERROR.GAME_NOT_FOUND
          ? 'La partida no existe o no juegas en ella.'
          : `No se ha podido cargar la partida. ${error.message}`,
      )
    }

    const mine = players.find((player) => player.userId === user.id)
    if (!mine) return fail('No juegas en esta partida.')
    myColor = mine.color
    byColor = Object.fromEntries(players.map((player) => [player.color, player]))

    if (game.status === 'waiting') return waitForPlayers()
    await startGame()
  }

  // Sala todavía en espera (se ha entrado por el enlace): se comprueba cada 3 s.
  function waitForPlayers() {
    phase = 'waiting'
    connectionEl.textContent = ''
    setMessage(`Esperando rivales (${players.length}/${game.maxPlayers}). La partida empezará en cuanto se llene.`)
    waitTimer = setTimeout(async () => {
      try {
        const [loadedGame, loadedPlayers] = await Promise.all([games.getGame(gameId), games.getPlayers(gameId)])
        if (!alive) return
        game = loadedGame
        players = loadedPlayers
        byColor = Object.fromEntries(players.map((player) => [player.color, player]))
        if (game.status === 'waiting') return waitForPlayers()
        await startGame()
      } catch (error) {
        if (alive) fail(`No se ha podido cargar la partida. ${error.message}`)
      }
    }, WAITING_POLL_MS)
  }

  async function startGame() {
    let cells
    try {
      cells = await games.getCells(gameId)
    } catch (error) {
      if (alive) fail(`No se han podido cargar las casillas. ${error.message}`)
      return
    }
    if (!alive) return
    sync = createSync(boardFromCells(game.mode, cells))
    buildBoard()
    buildScoreboard()

    if (game.status === 'finished') return showFinishedFromServer()

    subscription = realtime.subscribeToCells(gameId, { onChange: onRemoteChange, onStatus: onRealtimeStatus })
    phase = now() < game.startsAt ? 'countdown' : 'playing'
    setMessage(phase === 'countdown' ? 'Prepárate…' : 'Selecciona una casilla tuya y una adyacente.')
    loopTimer = setInterval(loop, LOOP_MS)
    loop()
    render()
  }

  // ---- Realtime y recuperación del estado oficial ----------------------------

  function onRealtimeStatus(status) {
    if (!alive) return
    if (status === 'subscribed') {
      everSubscribed = true
      connectionEl.textContent = 'En directo'
      // Tras unirse (también al reconectar) se recarga: los eventos perdidos no se reenvían.
      resync()
    } else if (status === 'error' || status === 'joining') {
      connectionEl.textContent = everSubscribed ? 'Reconectando…' : 'Conectando…'
    }
  }

  function onRemoteChange(change) {
    if (!alive || !sync || !change.cell) return
    const result = applyRemoteChange(sync, change.cell)
    sync = result.state
    if (result.status === REMOTE.GAP) resync()
    if (result.status !== REMOTE.IGNORED) render()
  }

  // Vuelve a leer las casillas. Si ya hay una recarga en curso, se repite al acabar.
  async function resync() {
    if (resyncing) {
      resyncAgain = true
      return resyncing
    }
    resyncing = (async () => {
      do {
        resyncAgain = false
        try {
          const cells = await games.getCells(gameId)
          if (!alive) return
          sync = loadOfficial(sync, cells)
          render()
        } catch (error) {
          if (alive) setMessage(`No se ha podido recuperar el tablero. ${error.message}`, 'error')
        }
      } while (resyncAgain && alive)
    })()
    try {
      await resyncing
    } finally {
      resyncing = null
    }
  }

  // ---- Movimientos -----------------------------------------------------------

  // Envía los movimientos que ya se pueden enviar (los que dependen de otro esperan).
  function pump() {
    for (const move of sendableMoves(sync)) {
      sync = markSent(sync, move.id)
      games
        .applyMove(gameId, move.changes)
        .then(({ cells }) => {
          if (!alive) return
          sync = confirmMove(sync, move.id, cells)
        })
        .catch((error) => {
          if (!alive) return
          sync = rejectMove(sync, move.id).state
          setMessage(
            error.code === GAME_ERROR.MOVE_CONFLICT
              ? 'Un rival se ha adelantado en esa casilla: se ha deshecho tu movimiento.'
              : `No se ha podido guardar el movimiento. ${error.message}`,
            'error',
          )
          resync()
        })
        .finally(() => {
          if (!alive) return
          pump()
          render()
        })
    }
  }

  function canPlay() {
    return phase === 'playing' && now() >= game.startsAt && !amEliminated()
  }

  function validTargets(board) {
    if (!selected) return []
    const moveClock = clock()
    return DIRECTIONS.map(([dr, dc]) => ({ row: selected.row + dr, col: selected.col + dc })).filter(
      (to) => validateMove(board, myColor, selected, to, moveClock).ok,
    )
  }

  function onCellClick(row, col) {
    if (!canPlay()) return
    const board = viewBoard(sync)
    const target = { row, col }

    if (selected && selected.row === row && selected.col === col) {
      selected = null
      setMessage('Selección cancelada.')
      return render()
    }

    if (selected) {
      const result = playMove(board, myColor, selected, target, clock())
      if (result.ok) {
        sync = applyOptimistic(sync, result.changes).state
        movedFrom = selected.row * board.size + selected.col
        woreAt = result.type === 'wear' ? row * board.size + col : -1
        selected = null
        setMessage(describeMove(result), 'success')
        pump()
        return render()
      }
      if (getCell(board, row, col).owner === myColor && !isAdjacent(selected, target)) {
        selected = target
        setMessage('Origen seleccionado. Elige una casilla adyacente.')
        return render()
      }
      setMessage(result.reason, 'error')
      return render()
    }

    if (getCell(board, row, col).owner !== myColor) {
      setMessage(`Selecciona primero una casilla tuya (${LABEL[myColor].toLowerCase()}).`, 'error')
      return render()
    }
    selected = target
    setMessage('Origen seleccionado. Elige una casilla adyacente.')
    render()
  }

  // Esc cancela la selección; las flechas las gestiona el propio tablero (boardGrid.js).
  function onKeyDown(event) {
    if (event.key === 'Escape' && selected) {
      selected = null
      setMessage('Selección cancelada.')
      render()
    }
  }

  // ---- Bucle: cuenta atrás, reloj, regeneración y final -----------------------

  function loop() {
    if (phase === 'countdown') {
      const remaining = game.startsAt - now()
      if (remaining > 0) {
        countdownEl.hidden = false
        const text = String(Math.ceil(remaining / 1000))
        if (text !== shownCountdown) {
          countdownValueEl.textContent = text
          shownCountdown = text
        }
      } else {
        countdownEl.hidden = true
        phase = 'playing'
        setMessage('¡Empieza! Selecciona una casilla tuya y una adyacente.', 'success')
        render()
      }
    }
    if (phase !== 'playing' && phase !== 'countdown') return

    updateTimer()
    if (phase === 'playing') {
      checkEliminations()
      const result = determineWinner(sync.official, now(), game.startsAt, game.endsAt, currentEliminationOrder())
      if (result.finished) return finish()
    }
    if (tickNow() !== renderedTick) render()
  }

  function updateTimer() {
    const text = formatTime(phase === 'finished' ? 0 : Math.min(game.endsAt - now(), game.endsAt - game.startsAt))
    if (text !== shownTime) {
      scoreboardEl.querySelector('[data-timer]').textContent = text
      shownTime = text
    }
  }

  // Fin por tiempo o por eliminación: se recarga el tablero oficial, se calcula el
  // resultado con la lógica pura y se intenta cerrar la partida (solo gana uno).
  async function finish() {
    phase = 'finishing'
    selected = null
    setMessage('Partida terminada. Calculando el resultado…')
    render()
    try {
      const cells = await games.getCells(gameId)
      if (!alive) return
      sync = loadOfficial(sync, cells)
    } catch {
      // Sin red: se usa el último tablero conocido.
    }
    try {
      // Orden de eliminación oficial (eliminated_at) para la clasificación.
      players = await games.getPlayers(gameId)
      if (!alive) return
    } catch {
      // Sin red: se usa el orden detectado aquí.
    }
    checkEliminations()
    // currentTick ya limita el tiempo a endsAt.
    const result = determineWinner(sync.official, now(), game.startsAt, game.endsAt, currentEliminationOrder())
    if (!result.finished) {
      // Al recargar, la eliminación no era tal (había un movimiento en camino).
      phase = 'playing'
      setMessage('La partida sigue.')
      return render()
    }

    let finalPlayers = null
    try {
      const { closed } = await games.finishGame(gameId, toResults(result.ranking))
      if (!alive) return
      if (!closed) {
        // Otro jugador la ha cerrado: si ya ha escrito el resultado, se usa el suyo.
        const saved = await games.getPlayers(gameId)
        if (saved.every((player) => player.finalPosition !== null)) finalPlayers = saved
      }
    } catch (error) {
      if (alive) setMessage(`No se ha podido guardar el resultado. ${error.message}`, 'error')
    }
    if (!alive) return
    showResult(result.reason, finalPlayers ? rowsFromServer(finalPlayers) : rowsFromResult(result))
  }

  const toResults = (ranking) =>
    ranking.map(({ player, position, points }) => ({ userId: byColor[player].userId, position, score: points }))

  function rowsFromResult(result) {
    return result.ranking.map(({ player, position, points, eliminated }) => ({
      color: player,
      position,
      points,
      territories: result.scores[player].territories,
      energy: result.scores[player].energy,
      eliminated,
    }))
  }

  // Resultado guardado en game_players; territorios y energía salen del tablero final.
  function rowsFromServer(saved) {
    const scores = calculateScore(sync.official, currentTick(game.endsAt, game.startsAt, game.endsAt))
    return saved
      .map((player) => {
        const territories = scores[player.color].territories
        return {
          color: player.color,
          position: player.finalPosition,
          points: player.finalScore,
          territories,
          energy: player.finalScore - territories * TERRITORY_POINTS,
          eliminated: territories === 0,
        }
      })
      .sort((a, b) => a.position - b.position)
  }

  // Partida ya terminada al entrar: resultado de game_players; si falta (quien la cerró
  // se desconectó a medias), se calcula al final del tiempo y se completa.
  async function showFinishedFromServer() {
    if (players.every((player) => player.finalPosition !== null)) {
      return showResult(null, rowsFromServer(players))
    }
    const result = determineWinner(sync.official, game.endsAt, game.startsAt, game.endsAt, eliminationOrder(players))
    try {
      await games.saveResults(gameId, toResults(result.ranking))
    } catch {
      // Se muestra igualmente; otro jugador podrá completarlo.
    }
    if (alive) showResult(result.reason, rowsFromResult(result))
  }

  function showResult(reason, rows) {
    phase = 'finished'
    stopTimers()
    subscription?.unsubscribe()
    subscription = null
    countdownEl.hidden = true
    connectionEl.textContent = 'Partida terminada'
    render()

    const me = rows.find((row) => row.color === myColor)
    const shared = rows.filter((row) => row.position === 1).length > 1
    const title =
      me.position === 1 ? (shared ? 'Empate' : 'Victoria') : players.length === 2 ? 'Derrota' : `Posición ${me.position}`
    resultEl.dataset.outcome = title === 'Victoria' ? 'win' : title === 'Empate' ? 'draw' : 'loss'
    $('[data-result-title]').textContent = title
    $('[data-result-reason]').textContent =
      reason === 'elimination' ? 'Fin por eliminación.' : reason === 'time' ? 'Fin del tiempo.' : 'Resultado registrado.'
    $('[data-result-rows]').innerHTML = rows
      .map(
        (row) => `
        <tr class="result__row result__row--${row.color}${row.color === myColor ? ' is-me' : ''}">
          <td>${row.position}</td>
          <th scope="row">${playerName(row.color)}${row.color === myColor ? ' <span class="muted">(tú)</span>' : ''}</th>
          <td class="num">${row.eliminated ? '—' : row.points}</td>
          <td class="num">${row.eliminated ? 'Eliminado' : row.territories}</td>
          <td class="num">${row.eliminated ? '—' : row.energy}</td>
        </tr>`,
      )
      .join('')
    resultEl.hidden = false
    setMessage(`${title}.`, title === 'Victoria' ? 'success' : 'info')
    resultEl.focus()
  }

  // ---- Pintado -----------------------------------------------------------------

  const playerName = (color) =>
    `<span class="faction faction--${color}">${LABEL[color]}</span> ${escapeHtml(byColor[color]?.username ?? '')}`

  // El Tab entra en el tablero por la casilla inicial del jugador (o la primera si ya no tiene).
  function buildBoard() {
    const board = sync.official
    boardEl.classList.remove('board--loading')
    boardEl.setAttribute('aria-busy', 'false')
    boardEl.setAttribute('aria-label', `Tablero ${board.size} por ${board.size}`)
    const grid = buildBoardGrid(boardEl, board.size, onCellClick)
    cellEls = grid.cells
    const mine = Math.max(0, board.cells.findIndex((cell) => cell.owner === myColor))
    const start = fromIndex(board, mine)
    grid.setEntry(start.row, start.col)
    previousCells = []
  }

  function buildScoreboard() {
    const colors = sync.official.players
    const half = Math.ceil(colors.length / 2)
    const block = (color) => `
      <div class="scoreboard__player scoreboard__player--${color}" data-player="${color}">
        <span class="scoreboard__name">${LABEL[color]} · ${escapeHtml(byColor[color]?.username ?? '—')}${color === myColor ? ' (tú)' : ''}</span>
        <span class="scoreboard__points tabular"><span data-points>0</span> pts</span>
        <span class="scoreboard__detail muted" data-detail></span>
      </div>`
    scoreboardEl.dataset.players = String(colors.length)
    scoreboardEl.innerHTML = `
      ${colors.slice(0, half).map(block).join('')}
      <div class="scoreboard__clock">
        <span class="scoreboard__name">Tiempo restante</span>
        <span class="scoreboard__time tabular" data-timer>--:--</span>
      </div>
      ${colors.slice(half).map(block).join('')}`
    shownTime = ''
    previousPoints = {}
  }

  const statsList = (items) =>
    items.map(([term, value]) => `<div><dt>${term}</dt><dd class="tabular">${value}</dd></div>`).join('')

  function render() {
    if (!sync) return
    const board = viewBoard(sync)
    const tick = tickNow()
    renderedTick = tick
    const playable = canPlay()
    const targets = playable ? validTargets(board) : []

    board.cells.forEach((cell, index) => {
      const { row, col } = fromIndex(board, index)
      const energy = cellEnergy(board, row, col, tick)
      const el = cellEls[index]
      const isTarget = targets.some((t) => t.row === row && t.col === col)
      paintCell(el, {
        row,
        col,
        owner: cell.owner,
        energy,
        mark: MARK[cell.owner],
        label: LABEL[cell.owner],
        selected: selected?.row === row && selected?.col === col,
        target: isTarget,
        disabled: !playable,
        generator: isGenerator(board, row, col),
        mine: cell.owner === myColor,
      })
      // Una bajada de energía es desgaste si la he causado yo o si la casilla es neutral o mía
      // (y no es el origen de mi movimiento): los rivales solo bajan sus casillas moviendo.
      const wasAttacked =
        index === woreAt ||
        (index !== movedFrom && (cell.owner === OWNER.NEUTRAL || cell.owner === myColor))
      const animation = cellAnimation(previousCells[index], { owner: cell.owner, energy }, wasAttacked)
      if (animation) pulse(el, animation)
      previousCells[index] = { owner: cell.owner, energy }
    })
    movedFrom = -1
    woreAt = -1

    const scores = calculateScore(board, tick)
    for (const color of board.players) {
      const { territories, points } = scores[color]
      const el = scoreboardEl.querySelector(`[data-player="${color}"]`)
      el.querySelector('[data-points]').textContent = String(points)
      bumpScore(el.querySelector('.scoreboard__points'), previousPoints[color], points)
      previousPoints[color] = points
      el.querySelector('[data-detail]').textContent =
        territories === 0 ? 'eliminado' : `${territories} ${territories === 1 ? 'territorio' : 'territorios'}`
      el.classList.toggle('is-eliminated', territories === 0)
    }

    const me = scores[myColor]
    meEl.innerHTML = statsList([
      ['Puntos', me.points],
      ['Energía', me.energy],
      ['Territorios', me.territories],
    ])
    if (board.players.length > 2) {
      // Clasificación en directo: supervivientes por puntos y eliminados tachados al final.
      $('#game-side-title').textContent = 'Clasificación'
      sideEl.innerHTML = `<ol class="ranking">${rankPlayers(scores, currentEliminationOrder())
        .map(
          ({ player, position, points, eliminated }) => `
            <li class="ranking__row ranking__row--${player}${eliminated ? ' is-eliminated' : ''}">
              <span class="ranking__pos tabular">${position}.</span>
              <span class="ranking__name">${LABEL[player]} · ${escapeHtml(byColor[player]?.username ?? '—')}${player === myColor ? ' (tú)' : ''}</span>
              <span class="ranking__points tabular">${eliminated ? 'Eliminado' : points}</span>
            </li>`,
        )
        .join('')}</ol>`
      if (game) updateTimer()
      return
    }
    const rivals = board.players.filter((color) => color !== myColor)
    sideEl.innerHTML = rivals
      .map((color) => {
        const { points, energy, territories } = scores[color]
        return `
          <p class="rival rival--${color}">${LABEL[color]} · ${escapeHtml(byColor[color]?.username ?? '—')}</p>
          <dl class="stats">${statsList([
            ['Puntos', points],
            ['Energía', energy],
            ['Territorios', territories],
          ])}</dl>`
      })
      .join('')
    if (game) updateTimer()
  }

  // ---- Acciones del panel de resultado -------------------------------------------

  $('[data-new-game]').addEventListener('click', async (event) => {
    const button = event.currentTarget
    button.disabled = true
    button.textContent = 'Creando…'
    try {
      await games.createGame(game.mode)
      if (alive) navigate('/')
    } catch (error) {
      if (!alive) return
      button.disabled = false
      button.textContent = 'Nueva partida'
      setMessage(`No se ha podido crear la sala. ${error.message}`, 'error')
    }
  })

  // Ayuda plegada en móvil (menos de 640 px) y abierta en el resto.
  $('[data-help]').open = !matchMedia('(max-width: 639px)').matches

  document.addEventListener('keydown', onKeyDown)
  load()

  return () => {
    alive = false
    stopTimers()
    subscription?.unsubscribe()
    document.removeEventListener('keydown', onKeyDown)
  }
}

function describeMove(move) {
  if (move.type === 'conquest') return '¡Casilla conquistada!'
  if (move.type === 'wear') return 'Desgaste: la casilla resiste, pero pierde energía.'
  return `Refuerzo: +${move.amount} de energía.`
}
