// Ranking global /ranking (sección 10): una pestaña por modo, con datos de la vista ranking.

import { auth } from '../api/auth.js'
import { games } from '../api/games.js'
import { escapeHtml } from './dom.js'
import { mountTabs } from './tabs.js'
import '../styles/pages.css'

const MODE_LABEL = { duel: 'Duelo 1 vs 1', ffa: 'Todos contra todos' }
const RANKING_LIMIT = 100

function messageRow(text, { error = false } = {}) {
  return `
    <tr><td colspan="6" class="table__empty${error ? ' table__empty--error' : ' muted'}" ${error ? 'role="alert"' : ''}>
      ${escapeHtml(text)}
      ${error ? '<br><button type="button" class="btn btn--secondary btn--small" data-retry>Reintentar</button>' : ''}
    </td></tr>`
}

export function mountRanking(outlet) {
  const user = auth.getUser()
  outlet.innerHTML = `
    <section class="page">
      <header class="page__header ranking-page__header">
        <h1>Ranking global</h1>
        <div class="tabs" role="tablist" aria-label="Modo de juego">
          <button type="button" role="tab" class="tabs__tab" aria-selected="true"
            aria-controls="ranking-panel" data-tab="duel">${MODE_LABEL.duel}</button>
          <button type="button" role="tab" class="tabs__tab" aria-selected="false"
            aria-controls="ranking-panel" data-tab="ffa">${MODE_LABEL.ffa}</button>
        </div>
      </header>

      <div class="card table-card" id="ranking-panel" role="tabpanel">
        <table class="table">
          <caption class="visually-hidden" data-caption>Ranking de ${MODE_LABEL.duel}</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Jugador</th>
              <th scope="col" class="num"><span class="th-long">Victorias</span><abbr class="th-short" title="Victorias">V</abbr></th>
              <th scope="col" class="num"><span class="th-long">Derrotas</span><abbr class="th-short" title="Derrotas">D</abbr></th>
              <th scope="col" class="num"><span class="th-long">Empates</span><abbr class="th-short" title="Empates">E</abbr></th>
              <th scope="col" class="num"><span class="th-long">Partidas</span><abbr class="th-short" title="Partidas">PJ</abbr></th>
            </tr>
          </thead>
          <tbody data-body></tbody>
        </table>
      </div>
      <p class="muted page__note">
        Orden: victorias y, con empate, mejor proporción de victorias. En todos contra todos,
        ganar es acabar 1º en solitario y empatar es compartir la 1ª posición.
      </p>
    </section>`

  const caption = outlet.querySelector('[data-caption]')
  const body = outlet.querySelector('[data-body]')
  let alive = true
  let currentMode = 'duel'
  let lastRequest = 0

  async function load(mode) {
    const request = ++lastRequest
    caption.textContent = `Ranking de ${MODE_LABEL[mode]}`
    body.setAttribute('aria-busy', 'true')
    body.innerHTML = messageRow('Cargando ranking…')
    try {
      const entries = await games.getRanking(mode, { limit: RANKING_LIMIT })
      if (!alive || request !== lastRequest) return
      body.innerHTML = entries.length
        ? entries
            .map((entry) => {
              const me = entry.userId === user?.id
              return `
              <tr${me ? ' class="is-me" aria-current="true"' : ''}>
                <td>${entry.position}</td>
                <th scope="row">${escapeHtml(entry.username)}${me ? ' <span class="muted">(tú)</span>' : ''}</th>
                <td class="num">${entry.wins}</td>
                <td class="num">${entry.losses}</td>
                <td class="num">${entry.draws}</td>
                <td class="num">${entry.played}</td>
              </tr>`
            })
            .join('')
        : messageRow(`Todavía no hay partidas de ${MODE_LABEL[mode]}.`)
    } catch (error) {
      if (!alive || request !== lastRequest) return
      body.innerHTML = messageRow(`No se ha podido cargar el ranking. ${error.message}`, { error: true })
    } finally {
      if (alive && request === lastRequest) body.setAttribute('aria-busy', 'false')
    }
  }

  body.addEventListener('click', (event) => {
    if (event.target.closest('[data-retry]')) load(currentMode)
  })

  mountTabs(outlet.querySelector('.tabs'), (mode) => {
    currentMode = mode
    load(mode)
  })
  load(currentMode)

  return () => {
    alive = false
  }
}
