// Página 404.

import '../styles/pages.css'

export function mountNotFound(outlet) {
  outlet.innerHTML = `
    <section class="page not-found">
      <div class="card not-found__card">
        <p class="not-found__code tabular" aria-hidden="true">404</p>
        <h1>Página no encontrada</h1>
        <p class="muted">Esta casilla está fuera del tablero.</p>
        <a class="btn btn--primary" href="/">Volver al inicio</a>
      </div>
    </section>`
}
