// Ranking global /ranking (sección 10): una pestaña por modo.
// Vista vacía: los datos llegarán con la comunicación con Supabase.

import { mountTabs } from './tabs.js'
import '../styles/pages.css'

const MODE_LABEL = { duel: 'Duel 1 vs 1', ffa: 'Tots contra tots' }

export function mountRanking(outlet) {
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
              <th scope="col" class="num">Victorias</th>
              <th scope="col" class="num">Derrotas</th>
              <th scope="col" class="num">Empates</th>
              <th scope="col" class="num">Partidas</th>
            </tr>
          </thead>
          <tbody>
            <tr><td colspan="6" class="table__empty muted" data-empty>
              Todavía no hay partidas de ${MODE_LABEL.duel}.
            </td></tr>
          </tbody>
        </table>
      </div>
      <p class="muted page__note">
        Orden: victorias y, con empate, mejor proporción de victorias. En tots contra tots,
        ganar es acabar 1º en solitario y empatar es compartir la 1ª posición.
      </p>
    </section>`

  const caption = outlet.querySelector('[data-caption]')
  const empty = outlet.querySelector('[data-empty]')
  mountTabs(outlet.querySelector('.tabs'), (mode) => {
    caption.textContent = `Ranking de ${MODE_LABEL[mode]}`
    empty.textContent = `Todavía no hay partidas de ${MODE_LABEL[mode]}.`
  })
}
