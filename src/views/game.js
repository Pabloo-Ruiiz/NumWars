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
import { applyChanges, createBoard, fromIndex, getCell, getModeConfig, isGenerator, MODE, OWNER } from '../game/board.js'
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
import { LABEL, MARK, chip, fillStats, statBlock } from './arena.js'
import '../styles/game.css'
import '../styles/arena.css'

const LOOP_MS = 200
const WAITING_POLL_MS = 3000
const DIRECTIONS = [[-1, 0], [1, 0], [0, -1], [0, 1]]
const URGENT_SECONDS = 10 // últimos segundos: el reloj se pone en rojo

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
    <section class="game game--arena game--live has-backdrop" data-live>
      <div class="page-backdrop" aria-hidden="true"></div>

      <header class="arena-head match-head">
        <h1 class="visually-hidden">Partida en directo</h1>
        <p class="match-mode" data-mode-label hidden></p>
        <p class="live-pill" data-connection data-state="connecting">
          <span class="live-pill__dot" aria-hidden="true"></span><span data-connection-text>Conectando…</span>
        </p>
      </header>

      <div class="arena">
        <div class="arena-col arena-col--left" data-col="left">
          <p class="arena-panel arena-note" data-note>Cargando la partida…</p>
          <div class="arena-panel arena-panel--aux">
            <details class="help-box" data-help>
              <summary>Cómo se juega</summary>
              <ul class="help">
                <li>Selecciona una casilla tuya y después una adyacente.</li>
                <li>Si es tuya, la refuerzas; si no, la atacas.</li>
                <li>Cada 3 s tus territorios recuperan 1 de energía (máx. 15).</li>
                <li>${BOLT_SVG} Los generadores recuperan 2 en vez de 1 si son tuyos.</li>
                <li>Flechas para moverte por el tablero, <kbd>Enter</kbd> para elegir y <kbd>Esc</kbd> para cancelar.</li>
              </ul>
            </details>
          </div>
        </div>

        <div class="arena-board">
          <section class="hud" aria-label="Marcadores">
            <div class="hud__scores" data-scoreboard></div>
            <div class="territory-bar" data-territory aria-hidden="true"></div>
          </section>
          <div class="board-wrap">
            <div class="board board--loading" role="grid" aria-busy="true" aria-label="Tablero"></div>
            <div class="countdown" data-countdown hidden>
              <span class="countdown__label">La partida empieza en</span>
              <span class="countdown__value tabular" data-countdown-value role="timer"></span>
            </div>
          </div>
          <p class="arena-status" data-message role="status" aria-live="polite" aria-atomic="true">Cargando la partida…</p>

          <section class="result" data-result hidden aria-labelledby="result-title" tabindex="-1">
            <div class="result__card">
              <span class="result__medal tabular" data-result-medal aria-hidden="true"></span>
              <h2 class="result__title" id="result-title" data-result-title></h2>
              <p class="result__reason" data-result-reason></p>
              <h3 class="visually-hidden">Clasificación final</h3>
              <ol class="result__list" data-result-rows></ol>
              <div class="result__actions">
                <a class="btn btn--secondary" href="/">Volver al lobby</a>
                <button type="button" class="btn btn--primary" data-new-game>Nueva partida</button>
              </div>
            </div>
          </section>
        </div>

        <div class="arena-col arena-col--right" data-col="right">
          <div class="arena-panel arena-panel--aux">
            <details class="help-box legend" data-legend>
              <summary>Leyenda</summary>
              <ul class="legend__list">
                <li><span class="legend__swatch legend__swatch--mine" aria-hidden="true"></span>Tu territorio</li>
                <li><span class="legend__swatch legend__swatch--enemy" aria-hidden="true"></span>Territorio rival</li>
                <li><span class="legend__swatch legend__swatch--neutral" aria-hidden="true"></span>Neutral</li>
                <li><span class="legend__swatch legend__swatch--generator" aria-hidden="true">${BOLT_SVG}</span>Generador</li>
                <li><span class="legend__swatch legend__swatch--target" aria-hidden="true"></span>Destino válido</li>
              </ul>
            </details>
          </div>
        </div>
      </div>
    </section>`

  const $ = (selector) => outlet.querySelector(selector)
  const boardEl = $('.board')
  const rootEl = $('[data-live]')
  const scoreboardEl = $('[data-scoreboard]')
  const territoryEl = $('[data-territory]')
  const columnEls = { left: $('[data-col="left"]'), right: $('[data-col="right"]') }
  const noteEl = $('[data-note]')
  const modeLabelEl = $('[data-mode-label]')
  const messageEl = $('[data-message]')
  const connectionEl = $('[data-connection]')
  const connectionTextEl = $('[data-connection-text]')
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
  let timerEl = null
  let clockEl = null
  let timeBarEl = null
  let cardEls = {} // { color: tarjeta del jugador }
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

  // Estado de la conexión en la cabecera: el punto cambia de color según `state`
  // (connecting | live | over | none) y el texto se anuncia como el resto de la página.
  function setConnection(text, state) {
    if (connectionTextEl.textContent !== text) connectionTextEl.textContent = text
    connectionEl.dataset.state = state
  }

  function fail(text) {
    phase = 'error'
    stopTimers()
    boardEl.classList.remove('board--loading')
    boardEl.setAttribute('aria-busy', 'false')
    noteEl.textContent = text
    noteEl.hidden = false
    setMessage(text, 'error')
    setConnection('', 'none')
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
    showMode()
    setConnection('En espera', 'connecting')
    noteEl.textContent = `Sala en espera: ${players.length} de ${game.maxPlayers} jugadores.`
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
    buildPanels()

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
      setConnection('En directo', 'live')
      // Tras unirse (también al reconectar) se recarga: los eventos perdidos no se reenvían.
      resync()
    } else if (status === 'error' || status === 'joining') {
      setConnection(everSubscribed ? 'Reconectando…' : 'Conectando…', 'connecting')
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
    if (!timerEl) return
    const duration = game.endsAt - game.startsAt
    const remaining = phase === 'finished' ? 0 : Math.max(0, Math.min(game.endsAt - now(), duration))
    const text = formatTime(remaining)
    if (text !== shownTime) {
      timerEl.textContent = text
      shownTime = text
      // Barra de tiempo restante (transform: no provoca reflow) y aviso en los últimos segundos.
      timeBarEl.style.transform = `scaleX(${remaining / duration})`
      const seconds = Math.ceil(remaining / 1000)
      clockEl.classList.toggle('is-urgent', phase === 'playing' && seconds <= URGENT_SECONDS)
      clockEl.classList.toggle('is-over', phase === 'finished')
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
    setConnection('Partida terminada', 'over')
    render()

    const me = rows.find((row) => row.color === myColor)
    const shared = rows.filter((row) => row.position === 1).length > 1
    const title =
      me.position === 1 ? (shared ? 'Empate' : 'Victoria') : players.length === 2 ? 'Derrota' : `Posición ${me.position}`
    resultEl.dataset.outcome = title === 'Victoria' ? 'win' : title === 'Empate' ? 'draw' : 'loss'
    $('[data-result-medal]').textContent = `${me.position}º`
    $('[data-result-title]').textContent = title
    const ending =
      reason === 'elimination' ? 'Fin por eliminación' : reason === 'time' ? 'Fin del tiempo' : 'Resultado registrado'
    const { size } = getModeConfig(game.mode)
    $('[data-result-reason]').textContent =
      `${ending} · ${game.mode === MODE.FFA ? 'Todos contra todos' : 'Duelo'} ${size} × ${size}`

    // Duelo: cara a cara en el orden de los asientos (azul a la izquierda, como el marcador).
    // Todos contra todos: clasificación por posición.
    const duel = rows.length === 2
    const ordered = duel ? sync.official.players.map((color) => rows.find((row) => row.color === color)) : rows
    const listEl = $('[data-result-rows]')
    listEl.classList.toggle('result__list--duel', duel)
    listEl.innerHTML = ordered
      .map(
        (row) => `
        <li class="result__entry result__entry--${row.color}${row.color === myColor ? ' is-me' : ''}${row.position === 1 ? ' is-first' : ''}${row.eliminated ? ' is-eliminated' : ''}">
          <span class="result__pos tabular">${row.position}º</span>
          ${chip(row.color)}
          <span class="result__who">
            <span class="result__name"><span class="result__name-text">${username(row.color)}</span>${row.color === myColor ? '<span class="result__you">Tú</span>' : ''}</span>
            <span class="result__detail">${LABEL[row.color]}${row.eliminated ? ' · Eliminado' : `<span class="result__extra"> · ${row.territories} terr. · ${row.energy} energía</span>`}</span>
          </span>
          <span class="result__points tabular">${row.eliminated ? '—' : row.points}<span class="result__unit">pts</span></span>
        </li>`,
      )
      .join('')
    resultEl.hidden = false
    setMessage(`${title}.`, title === 'Victoria' ? 'success' : 'info')
    resultEl.focus()
  }

  // ---- Pintado -----------------------------------------------------------------

  const username = (color) => escapeHtml(byColor[color]?.username ?? '—')

  // Modalidad en la cabecera (Duelo 7 × 7 o Todos contra todos 9 × 9).
  function showMode() {
    const { size } = getModeConfig(game.mode)
    const ffa = game.mode === MODE.FFA
    const colors = ffa ? ['blue', 'purple', 'orange', 'pink'] : ['blue', 'orange']
    modeLabelEl.innerHTML = `<span class="match-mode__swatch" aria-hidden="true">${colors.map((color) => `<i class="match-mode__dot--${color}"></i>`).join('')}</span>
      <span>${ffa ? 'Todos contra todos' : 'Duelo'}</span> <span class="match-mode__meta">${size} × ${size}</span>`
    modeLabelEl.hidden = false
  }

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

  // Marcadores: la mitad de los jugadores a cada lado del reloj (azul | tiempo | naranja).
  // Debajo, la barra de dominio: el reparto del tablero entre facciones y casillas neutrales.
  function buildScoreboard() {
    const colors = sync.official.players
    const half = Math.ceil(colors.length / 2)
    const block = (color) => `
      <div class="score score--${color}" data-player="${color}">
        ${chip(color)}
        <div class="score__body">
          <span class="score__name">${username(color)}</span>
          <span class="score__detail" data-detail></span>
        </div>
        <span class="score__points tabular"><span data-points>0</span><span class="score__unit">pts</span></span>
      </div>`
    scoreboardEl.dataset.players = String(colors.length)
    scoreboardEl.innerHTML = `
      ${colors.slice(0, half).map(block).join('')}
      <div class="clock" data-clock>
        <span class="clock__time tabular" data-timer>--:--</span>
        <span class="clock__bar"><span class="clock__fill" data-time-bar></span></span>
      </div>
      ${colors.slice(half).map(block).join('')}`
    const order = [...colors.slice(0, half), OWNER.NEUTRAL, ...colors.slice(half)]
    territoryEl.innerHTML = order
      .map((color) => `<span class="territory-bar__part territory-bar__part--${color}" data-share="${color}"></span>`)
      .join('')
    timerEl = scoreboardEl.querySelector('[data-timer]')
    clockEl = scoreboardEl.querySelector('[data-clock]')
    timeBarEl = scoreboardEl.querySelector('[data-time-bar]')
    shownTime = ''
    previousPoints = {}
  }

  // Tarjetas de los jugadores, todas iguales: la mitad a la izquierda del tablero y la otra
  // mitad a la derecha, en el mismo orden que el marcador. La mía lleva el borde de mi color.
  function buildPanels() {
    const colors = sync.official.players
    const half = Math.ceil(colors.length / 2)
    const ffa = colors.length > 2
    const card = (color) => `
      <article class="arena-panel player-card player-card--${color}${color === myColor ? ' is-me' : ''}" data-card="${color}" aria-labelledby="card-${color}">
        <header class="arena-panel__head">
          ${chip(color)}
          <h2 class="player-card__title" id="card-${color}">
            <span class="player-card__name">${username(color)}</span>
            <span class="arena-panel__sub">${LABEL[color]}${ffa && color === myColor ? ' · Tú' : ''}</span>
          </h2>
          <span class="arena-panel__badge" data-badge>${ffa ? '' : color === myColor ? 'Tú' : 'Rival'}</span>
        </header>
        <dl class="stat-list">${statBlock()}</dl>
      </article>`
    noteEl.hidden = true
    for (const el of Object.values(cardEls)) el.remove()
    columnEls.left.insertAdjacentHTML('afterbegin', colors.slice(0, half).map(card).join(''))
    columnEls.right.insertAdjacentHTML('afterbegin', colors.slice(half).map(card).join(''))
    cardEls = Object.fromEntries(colors.map((color) => [color, $(`[data-card="${color}"]`)]))
    rootEl.dataset.players = String(colors.length)
    showMode()
    // Ayuda y leyenda abiertas solo si sobra sitio (duelo en ventanas altas); así en
    // ordenador cabe todo sin desplazarse.
    const roomy = !ffa && matchMedia('(min-width: 640px) and (min-height: 860px)').matches
    $('[data-help]').open = roomy
    $('[data-legend]').open = roomy
  }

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
    const total = board.cells.length
    for (const color of board.players) {
      const { territories, points } = scores[color]
      const el = scoreboardEl.querySelector(`[data-player="${color}"]`)
      el.querySelector('[data-points]').textContent = String(points)
      bumpScore(el.querySelector('.score__points'), previousPoints[color], points)
      previousPoints[color] = points
      el.querySelector('[data-detail]').textContent =
        territories === 0 ? 'Eliminado' : `${territories} ${territories === 1 ? 'territorio' : 'territorios'}`
      el.classList.toggle('is-eliminated', territories === 0)
      fillStats(cardEls[color], scores[color], total)
      cardEls[color].classList.toggle('is-eliminated', territories === 0)
    }
    // Barra de dominio: cada parte crece según sus casillas (las neutrales, en el centro).
    const owned = board.players.reduce((sum, color) => sum + scores[color].territories, 0)
    for (const part of territoryEl.children) {
      const color = part.dataset.share
      part.style.flexGrow = String(color === OWNER.NEUTRAL ? total - owned : scores[color].territories)
    }
    if (board.players.length > 2) {
      // Clasificación en directo en la insignia de cada tarjeta (los eliminados, al final).
      for (const { player, position, eliminated } of rankPlayers(scores, currentEliminationOrder())) {
        const badge = cardEls[player].querySelector('[data-badge]')
        const text = eliminated ? 'Eliminado' : `${position}º`
        if (badge.textContent !== text) badge.textContent = text
        badge.dataset.position = eliminated ? '' : String(position)
      }
    } else {
      for (const color of board.players) {
        const badge = cardEls[color].querySelector('[data-badge]')
        const text = scores[color].territories === 0 ? 'Eliminado' : color === myColor ? 'Tú' : 'Rival'
        if (badge.textContent !== text) badge.textContent = text
      }
    }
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
