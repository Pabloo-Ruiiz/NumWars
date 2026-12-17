// Menú superior común a todas las páginas.

import { escapeHtml } from './dom.js'

const LINKS = [
  { href: '/', label: 'Jugar' },
  { href: '/ranking', label: 'Ranking' },
  { href: '/entrenamiento', label: 'Entrenamiento' },
]

/**
 * Pinta el menú en `header`. `path` marca el enlace activo y `user` decide si se
 * muestra el nombre y "Salir" o el enlace para iniciar sesión.
 */
export function renderMenu(header, { path, user, onSignOut }) {
  const links = LINKS.map(
    ({ href, label }) =>
      `<li><a class="menu__link" href="${href}"${href === path ? ' aria-current="page"' : ''}>${label}</a></li>`,
  ).join('')

  const account = user
    ? `<span class="menu__user" title="${escapeHtml(user.username)}">${escapeHtml(user.username)}</span>
       <button type="button" class="btn btn--secondary btn--small" data-sign-out>Salir</button>`
    : path === '/login'
      ? `<a class="btn btn--secondary btn--small" href="/registro">Crear cuenta</a>`
      : `<a class="btn btn--secondary btn--small" href="/login">Iniciar sesión</a>`

  header.innerHTML = `
    <nav class="menu" aria-label="Principal">
      <a class="brand menu__brand" href="/"><img class="brand__logo" src="/favicon.svg" alt="" width="32" height="32" />NUMWARS</a>
      <ul class="menu__links">${links}</ul>
      <div class="menu__account">${account}</div>
    </nav>`

  header.querySelector('[data-sign-out]')?.addEventListener('click', onSignOut)
}
