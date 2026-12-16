// Pantalla de partida /partida/:id (sección 9) con el panel de resultado (sección 10).
// Vista vacía: el tablero y los marcadores llegarán con la sincronización en tiempo real.

import { escapeHtml } from './dom.js'
import '../styles/game.css'

const SIZE = 7

export function mountGame(outlet, { params }) {
  const id = escapeHtml(params.id)
  const cells = Array.from(
    { length: SIZE * SIZE },
    () => '<div class="cell cell--neutral cell--placeholder" aria-hidden="true"></div>',
  ).join('')

  outlet.innerHTML = `
    <div class="game">
      <header class="topbar">
        <h1 class="topbar__heading">Partida en directo</h1>
        <span class="muted topbar__title">Sala <code>${id}</code></span>
      </header>

      <section class="scoreboard" aria-label="Marcadores">
        <div class="scoreboard__player scoreboard__player--blue">
          <span class="scoreboard__name">Azul</span>
          <span class="scoreboard__points tabular">— pts</span>
          <span class="scoreboard__detail muted">— territorios</span>
        </div>
        <div class="scoreboard__clock">
          <span class="scoreboard__name">Tiempo restante</span>
          <span class="scoreboard__time tabular">--:--</span>
        </div>
        <div class="scoreboard__player scoreboard__player--orange">
          <span class="scoreboard__name">Naranja</span>
          <span class="scoreboard__points tabular">— pts</span>
          <span class="scoreboard__detail muted">— territorios</span>
        </div>
      </section>

      <div class="game__layout">
        <aside class="card panel" aria-labelledby="game-me-title">
          <h2 class="card__title" id="game-me-title">Tú</h2>
          <dl class="stats">
            <div><dt>Energía</dt><dd class="tabular">—</dd></div>
            <div><dt>Territorios</dt><dd class="tabular">—</dd></div>
          </dl>
          <h3 class="panel__subtitle">Ayuda</h3>
          <p class="muted panel__note">Selecciona una casilla propia y una adyacente.</p>
        </aside>

        <div class="board-wrap">
          <div class="board board--loading" style="--size: ${SIZE}" aria-label="Tablero" aria-busy="true">
            ${cells}
          </div>
        </div>

        <aside class="card panel" aria-labelledby="game-side-title">
          <h2 class="card__title" id="game-side-title">Rival</h2>
          <p class="muted panel__note">Esperando la conexión con la partida…</p>
        </aside>
      </div>

      <p class="game__status" aria-live="polite">Conectando con la partida…</p>

      <section class="card result" hidden aria-labelledby="result-title">
        <h2 class="result__title" id="result-title">Victoria</h2>
        <div class="result__actions">
          <a class="btn btn--secondary" href="/">Volver al lobby</a>
          <button type="button" class="btn btn--primary">Nueva partida</button>
        </div>
      </section>
    </div>`
}
