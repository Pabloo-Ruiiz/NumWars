// Página principal / lobby (sección 8): crear partida, salas en espera y resumen del ranking.

import { auth } from '../api/auth.js'
import { games } from '../api/games.js'
import { realtime } from '../api/realtime.js'
import { getModeConfig } from '../game/board.js'
import { escapeHtml } from './dom.js'
import { mountTabs } from './tabs.js'
import '../styles/pages.css'
import '../styles/lobby.css'

// El lobby no usa Realtime: se actualiza solo cada cierto tiempo, más a menudo si tengo
// una sala esperando rivales (para entrar a la partida en cuanto se llene).
const POLL_MS = 10_000
const POLL_WAITING_MS = 3_000
const RANKING_SUMMARY = 5
// Varios eventos seguidos (entrar y empezar la partida) se agrupan en una sola recarga.
const REALTIME_DEBOUNCE_MS = 400

const MODE_SHORT = { duel: 'Duelo 1 vs 1', ffa: 'Todos contra todos' }
const MODE_PITCH = {
  duel: 'Azul contra naranja desde esquinas opuestas.',
  ffa: 'Cuatro facciones, una en cada esquina. Sobrevive y suma.',
}

// Minitablero decorativo del modo: sus esquinas de salida y sus generadores, a partir de
// la misma configuración que usa el juego (no se duplican posiciones aquí).
function miniBoard(mode) {
  const { size, starts, generators } = getModeConfig(mode)
  const owner = new Map(Object.entries(starts).map(([color, at]) => [`${at.row},${at.col}`, color]))
  const special = new Set(generators.map((at) => `${at.row},${at.col}`))
  let cells = ''
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const key = `${row},${col}`
      const kind = owner.get(key) ?? (special.has(key) ? 'generator' : 'neutral')
      cells += `<span class="mini-board__cell mini-board__cell--${kind}"></span>`
    }
  }
  return `<div class="mini-board" style="--size: ${size}" aria-hidden="true">${cells}</div>`
}

function modeTile(mode) {
  const { size, players, durationMs } = getModeConfig(mode)
  return `
    <article class="mode-tile mode-tile--${mode}" aria-labelledby="mode-${mode}-title">
      ${miniBoard(mode)}
      <div class="mode-tile__body">
        <h2 class="mode-tile__title" id="mode-${mode}-title">${MODE_SHORT[mode]}</h2>
        <p class="mode-tile__pitch">${MODE_PITCH[mode]}</p>
        <dl class="mode-tile__facts">
          <div><dt>Tablero</dt><dd class="tabular">${size} × ${size}</dd></div>
          <div><dt>Jugadores</dt><dd class="tabular">${players.length}</dd></div>
          <div><dt>Duración</dt><dd class="tabular">${durationMs / 1000} s</dd></div>
        </dl>
        <button type="button" class="btn btn--primary btn--block" data-create="${mode}"
          aria-describedby="mode-${mode}-title">Crear sala</button>
      </div>
    </article>`
}

// Asientos ocupados como puntos (visual) y como texto para los lectores de pantalla.
function seats(room) {
  const pips = Array.from(
    { length: room.maxPlayers },
    (_, i) => `<span class="seat${i < room.players ? ' is-taken' : ''}"></span>`,
  ).join('')
  return `
    <span class="room__seats" aria-label="${room.players} de ${room.maxPlayers} jugadores">
      <span class="room__pips" aria-hidden="true">${pips}</span>
      <span class="room__occupancy tabular" aria-hidden="true">${room.occupancy}</span>
    </span>`
}

function statusBlock(kind, text, { retry = false } = {}) {
  return `
    <div class="empty${kind === 'error' ? ' empty--error' : ''}" ${kind === 'error' ? 'role="alert"' : ''}>
      <p>${escapeHtml(text)}</p>
      ${retry ? '<button type="button" class="btn btn--secondary btn--small" data-retry>Reintentar</button>' : ''}
    </div>`
}

export function mountLobby(outlet, { navigate }) {
  const user = auth.getUser()
  outlet.innerHTML = `
    <section class="page lobby has-backdrop">
      <div class="page-backdrop" aria-hidden="true"></div>

      <header class="lobby__hero">
        <h1 class="lobby__title">Juega ahora</h1>
        <p class="lobby__lead">Hola, <strong>${escapeHtml(user.username)}</strong>. Crea una sala o únete a una que espere rivales.</p>
      </header>

      <div class="lobby__modes">
        ${modeTile('duel')}
        ${modeTile('ffa')}
      </div>

      <p class="page__notice lobby__notice" data-notice role="status" aria-live="polite"></p>

      <section class="card lobby__mine" aria-labelledby="mine-title" data-mine-card hidden>
        <div class="card__header">
          <h2 class="card__title" id="mine-title"><span class="live-dot" aria-hidden="true"></span>Tus salas</h2>
        </div>
        <ul class="rooms" data-mine></ul>
      </section>

      <div class="lobby__grid">
        <section class="card lobby__panel" aria-labelledby="rooms-title">
          <div class="card__header">
            <h2 class="card__title" id="rooms-title">Salas disponibles</h2>
            <button type="button" class="btn btn--secondary btn--small" data-refresh>Actualizar</button>
          </div>
          <div class="lobby__panel-body" data-rooms aria-busy="true"></div>
        </section>

        <section class="card lobby__panel" aria-labelledby="ranking-title">
          <div class="card__header">
            <h2 class="card__title" id="ranking-title">Ranking</h2>
            <div class="tabs" role="tablist" aria-label="Modo del ranking">
              <button type="button" role="tab" class="tabs__tab" aria-selected="true"
                aria-controls="lobby-ranking" data-tab="duel">1vs1</button>
              <button type="button" role="tab" class="tabs__tab" aria-selected="false"
                aria-controls="lobby-ranking" data-tab="ffa">4J</button>
            </div>
          </div>
          <div class="lobby__panel-body" id="lobby-ranking" role="tabpanel" aria-labelledby="ranking-title" data-ranking></div>
          <a class="btn btn--secondary btn--block" href="/ranking">Ver ranking completo</a>
        </section>
      </div>
    </section>`

  const notice = outlet.querySelector('[data-notice]')
  const roomsBox = outlet.querySelector('[data-rooms]')
  const mineCard = outlet.querySelector('[data-mine-card]')
  const mineList = outlet.querySelector('[data-mine]')
  const rankingBox = outlet.querySelector('[data-ranking]')
  const refreshButton = outlet.querySelector('[data-refresh]')

  let alive = true
  let busy = false // creando, uniéndose o saliendo: no se repinta encima
  let rankingMode = 'duel'
  let myRooms = new Map() // id → sala, para detectar cuándo empieza
  let pollTimer = null

  const say = (text) => {
    notice.textContent = text
  }

  // ---- Salas disponibles -------------------------------------------------

  function renderRooms(rooms) {
    if (!rooms.length) {
      roomsBox.innerHTML = `
        <div class="empty">
          <p class="empty__title">No hay salas esperando rivales.</p>
          <p class="muted">Crea una arriba y espera a que alguien se una.</p>
        </div>`
      return
    }
    roomsBox.innerHTML = `
      <ul class="rooms">
        ${rooms
          .map(
            (room) => `
          <li class="room room--${room.mode}">
            <span class="room__info">
              <span class="room__host">${escapeHtml(room.hostName ?? 'Jugador')}</span>
              <span class="room__mode">${MODE_SHORT[room.mode]}</span>
            </span>
            ${seats(room)}
            <button type="button" class="btn btn--primary btn--small" data-join="${escapeHtml(room.id)}"
              aria-label="Unirse a la sala de ${escapeHtml(room.hostName ?? 'Jugador')}">Unirse</button>
          </li>`,
          )
          .join('')}
      </ul>`
  }

  function renderMine(rooms) {
    mineCard.hidden = rooms.length === 0
    mineList.innerHTML = rooms
      .map(
        (room) => `
        <li class="room room--${room.mode} room--mine">
          <span class="room__info">
            <span class="room__host">Esperando rivales…</span>
            <span class="room__mode">${MODE_SHORT[room.mode]}</span>
          </span>
          ${seats(room)}
          <button type="button" class="btn btn--secondary btn--small" data-leave="${escapeHtml(room.id)}">Salir</button>
        </li>`,
      )
      .join('')
  }

  // Si una de mis salas deja de estar en espera es que se ha llenado: a la partida.
  async function checkStarted(previous, current) {
    for (const id of previous.keys()) {
      if (current.has(id)) continue
      try {
        const game = await games.getGame(id)
        if (alive && game.status === 'playing') {
          navigate(`/partida/${game.id}`)
          return true
        }
      } catch {
        // Ya no es visible (la he abandonado): nada que hacer.
      }
    }
    return false
  }

  async function loadRooms({ quiet = false } = {}) {
    if (!quiet) {
      roomsBox.setAttribute('aria-busy', 'true')
      roomsBox.innerHTML = statusBlock('loading', 'Cargando salas…')
    }
    refreshButton.disabled = true
    try {
      const [rooms, mine] = await Promise.all([games.listWaitingGames(), games.listMyWaitingGames()])
      if (!alive || busy) return
      const current = new Map(mine.map((room) => [room.id, room]))
      if (await checkStarted(myRooms, current)) return
      myRooms = current
      renderMine(mine)
      renderRooms(rooms)
    } catch (error) {
      if (!alive) return
      if (!quiet) roomsBox.innerHTML = statusBlock('error', `No se han podido cargar las salas. ${error.message}`, { retry: true })
    } finally {
      if (alive) {
        roomsBox.setAttribute('aria-busy', 'false')
        refreshButton.disabled = false
      }
    }
  }

  // ---- Ranking resumido --------------------------------------------------

  let rankingRequest = 0
  async function loadRanking(mode) {
    const request = ++rankingRequest
    rankingBox.setAttribute('aria-busy', 'true')
    rankingBox.innerHTML = statusBlock('loading', 'Cargando ranking…')
    try {
      const entries = await games.getRanking(mode, { limit: RANKING_SUMMARY })
      if (!alive || request !== rankingRequest) return
      rankingBox.innerHTML = entries.length
        ? `<ol class="ranking-mini">
            ${entries
              .map(
                (entry) => `
              <li class="ranking-mini__item${entry.userId === user.id ? ' is-me' : ''}${entry.position <= 3 ? ` is-podium is-top${entry.position}` : ''}">
                <span class="ranking-mini__pos">${entry.position}.</span>
                <span class="ranking-mini__name">${escapeHtml(entry.username)}${entry.userId === user.id ? ' <span class="muted">(tú)</span>' : ''}</span>
                <span class="ranking-mini__wins" aria-label="${entry.wins} victorias">${entry.wins}</span>
              </li>`,
              )
              .join('')}
          </ol>`
        : statusBlock('empty', `Todavía no hay partidas de ${MODE_SHORT[mode]}.`)
    } catch (error) {
      if (!alive || request !== rankingRequest) return
      rankingBox.innerHTML = statusBlock('error', `No se ha podido cargar el ranking. ${error.message}`, { retry: true })
    } finally {
      if (alive && request === rankingRequest) rankingBox.setAttribute('aria-busy', 'false')
    }
  }

  // ---- Acciones ------------------------------------------------------------

  // Bloquea un botón mientras dura la acción y muestra el texto de carga.
  async function withButton(button, loadingText, action) {
    const label = button.textContent
    busy = true
    button.disabled = true
    button.textContent = loadingText
    try {
      return await action()
    } finally {
      busy = false
      if (button.isConnected) {
        button.disabled = false
        button.textContent = label
      }
    }
  }

  async function createRoom(event) {
    const button = event.currentTarget
    say('')
    try {
      await withButton(button, 'Creando…', () => games.createGame(button.dataset.create))
      if (!alive) return
      say('Sala creada. Esperando rivales: la partida empezará en cuanto se llene.')
      await loadRooms({ quiet: true })
    } catch (error) {
      if (alive) say(`No se ha podido crear la sala. ${error.message}`)
    }
  }
  outlet.querySelectorAll('[data-create]').forEach((button) => button.addEventListener('click', createRoom))

  // Ocupación en tiempo real: cada vez que alguien entra o sale de una sala llega un
  // evento de game_players y se recargan las salas (la actualización periódica queda
  // como respaldo si Realtime no está disponible).
  let realtimeTimer = null
  const lobbyChannel = realtime.channel('lobby', {
    postgresChanges: [{ event: '*', schema: 'public', table: 'game_players' }],
    onChange() {
      clearTimeout(realtimeTimer)
      realtimeTimer = setTimeout(() => {
        if (alive && !busy) loadRooms({ quiet: true })
      }, REALTIME_DEBOUNCE_MS)
    },
  })

  roomsBox.addEventListener('click', async (event) => {
    if (event.target.closest('[data-retry]')) return loadRooms()
    const button = event.target.closest('[data-join]')
    if (!button) return
    say('')
    try {
      const result = await withButton(button, 'Uniéndote…', () => games.joinGame(button.dataset.join))
      if (!alive) return
      if (result.game.status === 'playing') return navigate(`/partida/${result.game.id}`)
      say('Te has unido a la sala. La partida empezará en cuanto se llene.')
    } catch (error) {
      if (alive) say(error.message)
    }
    if (alive) loadRooms({ quiet: true })
  })

  mineList.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-leave]')
    if (!button) return
    say('')
    try {
      await withButton(button, 'Saliendo…', () => games.leaveGame(button.dataset.leave))
      if (!alive) return
      myRooms.delete(button.dataset.leave)
      say('Has salido de la sala.')
    } catch (error) {
      if (alive) say(error.message)
    }
    if (alive) loadRooms({ quiet: true })
  })

  refreshButton.addEventListener('click', () => loadRooms())
  rankingBox.addEventListener('click', (event) => {
    if (event.target.closest('[data-retry]')) loadRanking(rankingMode)
  })

  mountTabs(outlet.querySelector('.tabs'), (mode) => {
    rankingMode = mode
    loadRanking(mode)
  })

  function poll() {
    pollTimer = setTimeout(async () => {
      if (!document.hidden && !busy) await loadRooms({ quiet: true })
      if (alive) poll()
    }, myRooms.size ? POLL_WAITING_MS : POLL_MS)
  }

  loadRooms()
  loadRanking(rankingMode)
  poll()

  return () => {
    alive = false
    clearTimeout(pollTimer)
    clearTimeout(realtimeTimer)
    lobbyChannel.unsubscribe()
  }
}
