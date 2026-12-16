// Página principal / lobby (sección 8): crear partida, salas en espera y resumen del ranking.
// Vista vacía: las salas y el ranking llegarán con la comunicación con Supabase.

import { auth } from '../api/auth.js'
import { escapeHtml } from './dom.js'
import { mountTabs } from './tabs.js'
import '../styles/pages.css'

export function mountLobby(outlet) {
  const user = auth.getUser()
  outlet.innerHTML = `
    <section class="page lobby">
      <header class="page__header lobby__header">
        <div>
          <h1>Juega ahora</h1>
          <p class="muted">Hola, ${escapeHtml(user.username)}. Crea una sala o únete a una que espere rivales.</p>
        </div>
        <div class="lobby__create">
          <button type="button" class="btn btn--primary" data-create="duel">+ Duel 1 vs 1</button>
          <button type="button" class="btn btn--primary" data-create="ffa">+ Tots contra tots</button>
        </div>
      </header>

      <p class="page__notice" data-notice aria-live="polite"></p>

      <div class="lobby__grid">
        <section class="card" aria-labelledby="rooms-title">
          <div class="card__header">
            <h2 class="card__title" id="rooms-title">Salas disponibles</h2>
            <button type="button" class="btn btn--secondary btn--small" data-refresh>Actualizar</button>
          </div>
          <div class="empty">
            <p>No hay salas esperando rivales.</p>
            <p class="muted">Crea una y comparte el enlace para que se unan.</p>
          </div>
        </section>

        <section class="card" aria-labelledby="ranking-title">
          <div class="card__header">
            <h2 class="card__title" id="ranking-title">Ranking</h2>
            <div class="tabs" role="tablist" aria-label="Modo del ranking">
              <button type="button" role="tab" class="tabs__tab" aria-selected="true"
                aria-controls="lobby-ranking" data-tab="duel">1v1</button>
              <button type="button" role="tab" class="tabs__tab" aria-selected="false"
                aria-controls="lobby-ranking" data-tab="ffa">4J</button>
            </div>
          </div>
          <div class="empty" id="lobby-ranking" role="tabpanel">
            <p data-ranking-empty>Todavía no hay partidas de duel.</p>
          </div>
          <a class="btn btn--secondary btn--block" href="/ranking">Ver ranking</a>
        </section>
      </div>
    </section>`

  const notice = outlet.querySelector('[data-notice]')
  const say = (text) => {
    notice.textContent = text
  }

  outlet.querySelectorAll('[data-create]').forEach((button) =>
    button.addEventListener('click', () =>
      say('Crear salas estará disponible cuando conectemos con Supabase.'),
    ),
  )
  outlet.querySelector('[data-refresh]').addEventListener('click', () => say('No hay salas nuevas.'))

  const emptyText = outlet.querySelector('[data-ranking-empty]')
  mountTabs(outlet.querySelector('.tabs'), (tab) => {
    emptyText.textContent = `Todavía no hay partidas de ${tab === 'duel' ? 'duel' : 'tots contra tots'}.`
  })
}
