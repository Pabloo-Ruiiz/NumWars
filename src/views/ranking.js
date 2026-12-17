// Ranking global /ranking (sección 10): una pestaña por modo, con datos de la vista ranking.
// Diseño: portada centrada con el selector de modo, podio de los tres primeros, tu posición
// y la tabla completa. La clasificación (orden y posiciones) viene tal cual de games.js.

import { auth } from '../api/auth.js'
import { games } from '../api/games.js'
import { escapeHtml } from './dom.js'
import { mountTabs } from './tabs.js'
import '../styles/pages.css'
import '../styles/ranking.css'

const MODE_LABEL = { duel: 'Duelo 1 vs 1', ffa: 'Todos contra todos' }
const RANKING_LIMIT = 100
const COLUMNS = 7
const MEDAL = { 1: 'gold', 2: 'silver', 3: 'bronze' }

const percent = (rate) => `${Math.round(rate * 100)} %`
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

function messageRow(text, { error = false } = {}) {
  return `
    <tr><td colspan="${COLUMNS}" class="table__empty${error ? ' table__empty--error' : ' muted'}" ${error ? 'role="alert"' : ''}>
      ${escapeHtml(text)}
      ${error ? '<br><button type="button" class="btn btn--secondary btn--small" data-retry>Reintentar</button>' : ''}
    </td></tr>`
}

// Número de posición; en el podio, dentro de una medalla de su color.
function positionMark(position) {
  const medal = MEDAL[position]
  return medal
    ? `<span class="rank-pos rank-pos--${medal}">${position}</span>`
    : `<span class="rank-pos">${position}</span>`
}

// Podio visual de los tres primeros (orden 2-1-3). Es decorativo: los mismos datos están
// en la tabla, que es lo que leen los lectores de pantalla.
function podium(entries, userId) {
  return entries
    .slice(0, 3)
    .map((entry, index) => {
      const medal = MEDAL[entry.position] ?? 'bronze'
      const me = entry.userId === userId
      return `
        <div class="podium__slot podium__slot--${index + 1} podium__slot--${medal}${me ? ' is-me' : ''}">
          <span class="podium__medal">${entry.position}</span>
          <span class="podium__name">${escapeHtml(entry.username)}</span>
          ${me ? '<span class="tag-me">Tú</span>' : ''}
          <span class="podium__wins tabular">${entry.wins}</span>
          <span class="podium__label">${entry.wins === 1 ? 'victoria' : 'victorias'} · ${percent(entry.winRate)}</span>
        </div>`
    })
    .join('')
}

export function mountRanking(outlet) {
  const user = auth.getUser()
  outlet.innerHTML = `
    <section class="page ranking-page has-backdrop">
      <div class="page-backdrop" aria-hidden="true"></div>

      <header class="ranking-hero">
        <h1 class="ranking-hero__title">Ranking global</h1>
        <p class="ranking-hero__lead">Manda quien más victorias tiene; con empate, la mejor proporción de victorias.</p>
        <div class="mode-switch" role="tablist" aria-label="Modo de juego">
          <button type="button" role="tab" class="mode-switch__tab mode-switch__tab--duel" aria-selected="true"
            aria-controls="ranking-panel" data-tab="duel">
            <span class="mode-switch__swatch" aria-hidden="true"><i></i><i></i></span>${MODE_LABEL.duel}
          </button>
          <button type="button" role="tab" class="mode-switch__tab mode-switch__tab--ffa" aria-selected="false"
            aria-controls="ranking-panel" data-tab="ffa">
            <span class="mode-switch__swatch" aria-hidden="true"><i></i><i></i><i></i><i></i></span>${MODE_LABEL.ffa}
          </button>
        </div>
      </header>

      <div class="podium" data-podium aria-hidden="true" hidden></div>

      <p class="ranking-me" data-me hidden></p>

      <div class="card table-card ranking-table" id="ranking-panel" role="tabpanel">
        <table class="table">
          <caption class="visually-hidden" data-caption>Ranking de ${MODE_LABEL.duel}</caption>
          <thead>
            <tr>
              <th scope="col" class="col-pos">#</th>
              <th scope="col" class="col-player">Jugador</th>
              <th scope="col" class="num"><span class="th-long">Victorias</span><abbr class="th-short" title="Victorias">V</abbr></th>
              <th scope="col" class="num"><span class="th-long">Derrotas</span><abbr class="th-short" title="Derrotas">D</abbr></th>
              <th scope="col" class="num"><span class="th-long">Empates</span><abbr class="th-short" title="Empates">E</abbr></th>
              <th scope="col" class="num"><span class="th-long">Partidas</span><abbr class="th-short" title="Partidas">PJ</abbr></th>
              <th scope="col" class="num col-rate"><span class="th-long">% victorias</span><abbr class="th-short" title="Porcentaje de victorias">%</abbr></th>
            </tr>
          </thead>
          <tbody data-body></tbody>
        </table>
      </div>

      <p class="muted page__note ranking-page__note">
        En todos contra todos, ganar es acabar 1º en solitario y empatar es compartir la 1ª posición.
      </p>
    </section>`

  const caption = outlet.querySelector('[data-caption]')
  const body = outlet.querySelector('[data-body]')
  const podiumEl = outlet.querySelector('[data-podium]')
  const meEl = outlet.querySelector('[data-me]')
  let alive = true
  let currentMode = 'duel'
  let lastRequest = 0

  function showSummary(entries, mode) {
    podiumEl.hidden = false
    podiumEl.dataset.count = String(Math.min(entries.length, 3))
    podiumEl.innerHTML = podium(entries, user?.id)

    const mine = entries.find((entry) => entry.userId === user?.id)
    meEl.hidden = false
    meEl.innerHTML = mine
      ? `<span class="ranking-me__label">Tu posición</span>
         <strong class="ranking-me__pos tabular">${mine.position}º</strong>
         <span class="ranking-me__detail">de ${entries.length} · ${plural(mine.wins, 'victoria', 'victorias')} · ${percent(mine.winRate)}</span>`
      : `<span class="ranking-me__label">Tu posición</span>
         <span class="ranking-me__detail">Todavía no tienes partidas terminadas de ${MODE_LABEL[mode]}.</span>`
  }

  function hideSummary() {
    podiumEl.hidden = true
    meEl.hidden = true
  }

  async function load(mode) {
    const request = ++lastRequest
    caption.textContent = `Ranking de ${MODE_LABEL[mode]}`
    body.setAttribute('aria-busy', 'true')
    body.innerHTML = messageRow('Cargando ranking…')
    hideSummary()
    try {
      const entries = await games.getRanking(mode, { limit: RANKING_LIMIT })
      if (!alive || request !== lastRequest) return
      if (entries.length) showSummary(entries, mode)
      body.innerHTML = entries.length
        ? entries
            .map((entry) => {
              const me = entry.userId === user?.id
              const medal = MEDAL[entry.position]
              const classes = [me && 'is-me', medal && `is-${medal}`].filter(Boolean).join(' ')
              return `
              <tr${classes ? ` class="${classes}"` : ''}${me ? ' aria-current="true"' : ''}>
                <td class="col-pos">${positionMark(entry.position)}</td>
                <th scope="row" class="col-player"><span class="rank-player"><span class="rank-name" title="${escapeHtml(entry.username)}">${escapeHtml(entry.username)}</span>${me ? '<span class="tag-me">Tú</span>' : ''}</span></th>
                <td class="num num--strong">${entry.wins}</td>
                <td class="num">${entry.losses}</td>
                <td class="num">${entry.draws}</td>
                <td class="num">${entry.played}</td>
                <td class="num col-rate">${percent(entry.winRate)}</td>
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

  mountTabs(outlet.querySelector('[role="tablist"]'), (mode) => {
    currentMode = mode
    load(mode)
  })
  load(currentMode)

  return () => {
    alive = false
  }
}
