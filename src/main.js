import './styles/index.css'
import { createRouter } from './router.js'
import { auth } from './api/auth.js'
import { renderMenu } from './views/menu.js'
import { mountLogin, mountRegister } from './views/auth.js'
import { mountLobby } from './views/lobby.js'
import { mountRanking } from './views/ranking.js'
import { mountGame } from './views/game.js'
import { mountTraining } from './views/training.js'
import { mountNotFound } from './views/notFound.js'

const app = document.querySelector('#app')
app.innerHTML = `
  <a class="skip-link btn btn--primary" href="#main">Saltar al contenido</a>
  <header class="site-header"></header>
  <main class="app-main" id="main" tabindex="-1"></main>`

const header = app.querySelector('.site-header')
const outlet = app.querySelector('.app-main')

const routes = [
  { path: '/', title: 'Jugar', view: mountLobby, access: 'private' },
  { path: '/login', title: 'Inicia sesión', view: mountLogin, access: 'guest' },
  { path: '/registre', title: 'Crear cuenta', view: mountRegister, access: 'guest' },
  // La vista ranking solo es legible con sesión (RLS: anon no tiene acceso).
  { path: '/ranking', title: 'Ranking', view: mountRanking, access: 'private' },
  { path: '/partida/:id', title: 'Partida', view: mountGame, access: 'private' },
  { path: '/entrenament', title: 'Entrenamiento', view: mountTraining },
]
// Página temporal de depuración de Realtime, solo en desarrollo. Con import() dinámico
// dentro de import.meta.env.DEV, el build de producción no la incluye.
if (import.meta.env.DEV) {
  routes.push({
    path: '/debug/realtime',
    title: 'Depuración Realtime',
    access: 'private',
    view(outlet, context) {
      let unmount = null
      let active = true
      import('./views/debugRealtime.js').then(({ mountDebugRealtime }) => {
        if (active) unmount = mountDebugRealtime(outlet, context)
      })
      return () => {
        active = false
        unmount?.()
      }
    },
  })
}

const notFound = { path: '*', title: 'Página no encontrada', view: mountNotFound }

function updateMenu() {
  renderMenu(header, {
    path: location.pathname,
    user: auth.getUser(),
    onSignOut: () => auth.signOut(),
  })
}

const router = createRouter({
  routes,
  notFound,
  outlet,
  isAuthenticated: () => auth.isAuthenticated(),
  onNavigate: updateMenu,
})

// Al iniciar o cerrar sesión (o si caduca) se vuelve a resolver la ruta actual: las
// protegidas redirigen a /login y /login redirige al destino. Al renovar el token solo
// se actualiza el menú: volver a montar la página cortaría una partida en juego.
let wasAuthenticated = auth.isAuthenticated()
auth.onChange(() => {
  const authenticated = auth.isAuthenticated()
  if (authenticated === wasAuthenticated) return updateMenu()
  wasAuthenticated = authenticated
  router.refresh()
})

// Antes de pintar la primera página se renueva el token si ha caducado; si ya no se
// puede renovar, la sesión se borra y las rutas protegidas llevan a /login.
auth.startAutoRefresh()
auth.getSession().finally(() => router.start())
