// Router SPA propio con la History API.
//
// Una ruta es { path, title, view, access }:
// - path: patrón como '/partida/:id' (los :parámetros capturan un segmento).
// - view(outlet, context): pinta la página en `outlet` y puede devolver una función
//   para desmontarla (parar temporizadores, quitar listeners...).
// - access: 'public' (por defecto), 'private' (requiere sesión) o 'guest' (solo sin
//   sesión, como /login y /registro).
//
// Un alias es { path, redirect }: lleva a otra ruta conservando la query. Sirve para las
// rutas antiguas (/registre → /registro, /entrenament → /entrenamiento).
//
// La parte pura (matchRoute, resolveNavigation) no toca el DOM y se testea con Vitest.

/** Convierte '/partida/:id' en una expresión regular y la lista de parámetros. */
export function compilePath(pattern) {
  const keys = []
  const source = pattern
    .split('/')
    .map((segment) => {
      if (segment.startsWith(':')) {
        keys.push(segment.slice(1))
        return '([^/]+)'
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    })
    .join('/')
  return { regex: new RegExp(`^${source}/?$`), keys }
}

/**
 * Busca la primera ruta que coincide con `pathname`.
 * Devuelve { route, params } o null. Los parámetros se decodifican (%20 → espacio).
 */
export function matchRoute(routes, pathname) {
  for (const route of routes) {
    const { regex, keys } = compilePath(route.path)
    const match = regex.exec(pathname)
    if (match) {
      const params = Object.fromEntries(keys.map((key, i) => [key, decodeURIComponent(match[i + 1])]))
      return { route, params }
    }
  }
  return null
}

/**
 * Decide qué hacer al navegar a `url` (pathname + search):
 * - { type: 'render', route, params, query } para pintar la ruta (o la 404 si no existe).
 * - { type: 'redirect', to } si la ruta es un alias (→ su destino, con la misma query),
 *   es privada sin sesión (→ /login?redirect=...) o es solo para invitados con sesión
 *   (→ la ruta de `redirect` o /).
 */
export function resolveNavigation(routes, notFound, url, isAuthenticated) {
  const { pathname, search, searchParams } = new URL(url, 'http://localhost')
  const query = Object.fromEntries(searchParams)
  const found = matchRoute(routes, pathname)
  if (!found) return { type: 'render', route: notFound, params: {}, query }

  const { route, params } = found
  if (route.redirect) return { type: 'redirect', to: route.redirect + search }
  if (route.access === 'private' && !isAuthenticated) {
    return { type: 'redirect', to: `/login?redirect=${encodeURIComponent(pathname)}` }
  }
  if (route.access === 'guest' && isAuthenticated) {
    return { type: 'redirect', to: safeRedirect(query.redirect) }
  }
  return { type: 'render', route, params, query }
}

/** Solo acepta redirecciones internas ('/algo'), nunca a otro dominio ('//x.com'). */
export function safeRedirect(target) {
  return typeof target === 'string' && target.startsWith('/') && !target.startsWith('//')
    ? target
    : '/'
}

/* ---------------------------------------------------------------------------------- */
/* Parte con DOM: no se testea (es interfaz).                                         */
/* ---------------------------------------------------------------------------------- */

/**
 * Crea el router. `outlet` es el elemento donde se pintan las vistas.
 * `isAuthenticated()` dice si hay sesión. `onNavigate(route)` se llama tras cada
 * render (para actualizar el menú, por ejemplo).
 */
export function createRouter({ routes, notFound, outlet, isAuthenticated, onNavigate = () => {} }) {
  let unmount = null

  function render() {
    const url = location.pathname + location.search
    const result = resolveNavigation(routes, notFound, url, isAuthenticated())
    if (result.type === 'redirect') {
      history.replaceState(null, '', result.to)
      return render()
    }

    if (typeof unmount === 'function') unmount()
    outlet.replaceChildren()
    const { route, params, query } = result
    document.title = route.title ? `${route.title} · NumWars` : 'NumWars'
    unmount = route.view(outlet, { params, query, navigate })
    onNavigate(route)

    // Accesibilidad: llevar el foco al título de la nueva página.
    const heading = outlet.querySelector('h1')
    if (heading) {
      heading.setAttribute('tabindex', '-1')
      heading.focus({ preventScroll: true })
    }
    window.scrollTo(0, 0)
  }

  /** Navega a `to` sin recargar. Con replace no se añade entrada al historial. */
  function navigate(to, { replace = false } = {}) {
    if (to === location.pathname + location.search) return
    if (replace) history.replaceState(null, '', to)
    else history.pushState(null, '', to)
    render()
  }

  // Enlaces internos: <a href="/ranking"> navega sin recargar.
  function onClick(event) {
    if (event.defaultPrevented || event.button !== 0) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = event.target.closest('a[href]')
    if (!link || link.target || link.hasAttribute('download') || link.dataset.external != null) return
    const url = new URL(link.href)
    if (url.origin !== location.origin) return
    event.preventDefault()
    navigate(url.pathname + url.search)
  }

  return {
    start() {
      document.addEventListener('click', onClick)
      window.addEventListener('popstate', render)
      render()
    },
    stop() {
      document.removeEventListener('click', onClick)
      window.removeEventListener('popstate', render)
      if (typeof unmount === 'function') unmount()
    },
    navigate,
    refresh: render,
  }
}
