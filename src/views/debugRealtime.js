// Página TEMPORAL de depuración de Realtime (solo en desarrollo: /debug/realtime).
// Se suscribe a las casillas de una partida y muestra los eventos que llegan.
// Se quitará cuando Realtime esté integrado en la página de partida (fase 9).

import { realtime } from '../api/realtime.js'
import { escapeHtml } from './dom.js'
import '../styles/pages.css'

const MAX_EVENTS = 200
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const time = () => new Date().toLocaleTimeString('es-ES', { hour12: false }) + '.' + String(Date.now() % 1000).padStart(3, '0')

export function mountDebugRealtime(outlet, { query }) {
  outlet.innerHTML = `
    <section class="page debug">
      <header class="page__header">
        <div>
          <h1>Depuración de Realtime</h1>
          <p class="muted">Página temporal, solo en desarrollo. Tienes que ser jugador de la partida (RLS de <code>cells</code>).</p>
        </div>
      </header>

      <form class="card debug__form" novalidate>
        <div class="field">
          <label class="field__label" for="debug-game">Id de la partida</label>
          <input class="input" id="debug-game" name="game" autocomplete="off" spellcheck="false"
            placeholder="00000000-0000-0000-0000-000000000000" aria-describedby="debug-game-error"
            value="${escapeHtml(query.game ?? '')}" />
          <span class="field__error" id="debug-game-error"></span>
        </div>
        <div class="debug__actions">
          <button type="submit" class="btn btn--primary" data-subscribe>Suscribirse</button>
          <button type="button" class="btn btn--secondary" data-leave disabled>Salir del canal</button>
          <button type="button" class="btn btn--secondary" data-clear>Limpiar</button>
        </div>
        <p class="debug__status">Estado: <strong data-status>sin suscripción</strong>
          · Conexión: <strong data-connection>cerrada</strong>
          · Eventos: <strong data-count>0</strong></p>
      </form>

      <div class="card table-card">
        <table class="table debug__table">
          <caption class="visually-hidden">Eventos recibidos</caption>
          <thead>
            <tr>
              <th scope="col">Hora</th>
              <th scope="col">Tipo</th>
              <th scope="col">Detalle</th>
            </tr>
          </thead>
          <tbody data-log aria-live="polite"></tbody>
        </table>
      </div>

      <details class="card debug__help">
        <summary>Cómo probarlo</summary>
        <ol>
          <li>Copia el id de una partida en la que juegues (Table Editor → <code>games</code>).</li>
          <li>Pégalo arriba y pulsa «Suscribirse». Debe aparecer el estado <code>subscribed</code>.</li>
          <li>En Table Editor → <code>cells</code>, cambia la energía de una casilla de esa partida.</li>
          <li>El cambio debe aparecer aquí en uno o dos segundos.</li>
        </ol>
      </details>
    </section>`

  const form = outlet.querySelector('form')
  const input = form.elements.game
  const errorBox = outlet.querySelector('#debug-game-error')
  const statusEl = outlet.querySelector('[data-status]')
  const connectionEl = outlet.querySelector('[data-connection]')
  const countEl = outlet.querySelector('[data-count]')
  const log = outlet.querySelector('[data-log]')
  const leaveButton = outlet.querySelector('[data-leave]')

  let subscription = null
  let count = 0

  function addRow(kind, detail, { error = false } = {}) {
    log.insertAdjacentHTML(
      'afterbegin',
      `<tr${error ? ' class="debug__error"' : ''}>
        <td class="tabular">${time()}</td>
        <td>${escapeHtml(kind)}</td>
        <td><code>${escapeHtml(detail)}</code></td>
      </tr>`,
    )
    while (log.rows.length > MAX_EVENTS) log.deleteRow(-1)
  }

  const updateConnection = () => {
    connectionEl.textContent = realtime.isConnected() ? 'abierta' : 'cerrada'
  }
  const connectionTimer = setInterval(updateConnection, 1000)

  function leave() {
    if (!subscription) return
    subscription.unsubscribe()
    subscription = null
    leaveButton.disabled = true
    updateConnection()
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const gameId = input.value.trim()
    const valid = UUID.test(gameId)
    input.setAttribute('aria-invalid', String(!valid))
    errorBox.textContent = valid ? '' : 'Introduce un id de partida válido (UUID).'
    if (!valid) return input.focus()

    leave()
    // Solo cambia la URL (para poder recargar), sin volver a montar la página.
    history.replaceState(history.state, '', `/debug/realtime?game=${gameId}`)
    addRow('suscripción', `cells con game_id=eq.${gameId}`)
    subscription = realtime.subscribeToCells(gameId, {
      onStatus(status, error) {
        statusEl.textContent = status
        addRow(`estado: ${status}`, error?.message ?? '', { error: status === 'error' })
        updateConnection()
      },
      onChange(change) {
        count++
        countEl.textContent = String(count)
        const cell = change.cell
        const summary = cell
          ? `(${cell.row}, ${cell.col}) owner=${cell.cell.owner} energy=${cell.cell.energy} lastTick=${cell.cell.lastTick} version=${cell.cell.version}`
          : JSON.stringify(change.old)
        addRow(change.eventType, `${summary}  · commit ${change.commitTimestamp ?? '—'}`)
      },
    })
    leaveButton.disabled = false
  })

  leaveButton.addEventListener('click', () => {
    leave()
    statusEl.textContent = 'sin suscripción'
  })

  outlet.querySelector('[data-clear]').addEventListener('click', () => {
    log.innerHTML = ''
    count = 0
    countEl.textContent = '0'
  })

  // Con ?game=<id> se suscribe directamente.
  if (query.game) form.requestSubmit()

  return () => {
    clearInterval(connectionTimer)
    leave()
  }
}
