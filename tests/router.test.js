import { describe, it, expect } from 'vitest'
import { compilePath, matchRoute, resolveNavigation, safeRedirect } from '../src/router.js'

const view = () => {}
const routes = [
  { path: '/', view, access: 'private' },
  { path: '/login', view, access: 'guest' },
  { path: '/registro', view, access: 'guest' },
  { path: '/ranking', view },
  { path: '/partida/:id', view, access: 'private' },
  { path: '/entrenamiento', view },
  { path: '/registre', redirect: '/registro' },
  { path: '/entrenament', redirect: '/entrenamiento' },
]
const notFound = { path: '*', view }

describe('compilePath', () => {
  it('extrae los parámetros con nombre', () => {
    expect(compilePath('/partida/:id').keys).toEqual(['id'])
    expect(compilePath('/a/:x/b/:y').keys).toEqual(['x', 'y'])
    expect(compilePath('/ranking').keys).toEqual([])
  })

  it('escapa los caracteres especiales de las rutas fijas', () => {
    expect(compilePath('/a.b').regex.test('/a.b')).toBe(true)
    expect(compilePath('/a.b').regex.test('/axb')).toBe(false)
  })
})

describe('matchRoute', () => {
  it('encuentra rutas fijas, con o sin barra final', () => {
    expect(matchRoute(routes, '/ranking').route.path).toBe('/ranking')
    expect(matchRoute(routes, '/ranking/').route.path).toBe('/ranking')
    expect(matchRoute(routes, '/').route.path).toBe('/')
  })

  it('captura y decodifica los parámetros', () => {
    expect(matchRoute(routes, '/partida/abc-123')).toEqual({
      route: routes[4],
      params: { id: 'abc-123' },
    })
    expect(matchRoute(routes, '/partida/a%20b').params).toEqual({ id: 'a b' })
  })

  it('un parámetro no abarca varios segmentos', () => {
    expect(matchRoute(routes, '/partida/1/2')).toBeNull()
    expect(matchRoute(routes, '/partida/')).toBeNull()
  })

  it('devuelve null si no hay ninguna ruta', () => {
    expect(matchRoute(routes, '/no-existe')).toBeNull()
    expect(matchRoute(routes, '/rankingx')).toBeNull()
  })
})

describe('resolveNavigation', () => {
  it('pinta una ruta pública con o sin sesión', () => {
    for (const auth of [true, false]) {
      expect(resolveNavigation(routes, notFound, '/ranking', auth)).toMatchObject({
        type: 'render',
        route: routes[3],
      })
    }
  })

  it('un alias redirige a su ruta nueva conservando la query, con o sin sesión', () => {
    for (const auth of [true, false]) {
      expect(resolveNavigation(routes, notFound, '/entrenament', auth)).toEqual({
        type: 'redirect',
        to: '/entrenamiento',
      })
    }
    expect(resolveNavigation(routes, notFound, '/registre/?redirect=%2Franking', false)).toEqual({
      type: 'redirect',
      to: '/registro?redirect=%2Franking',
    })
  })

  it('después del alias se aplican las reglas de acceso del destino', () => {
    const first = resolveNavigation(routes, notFound, '/registre?redirect=/ranking', true)
    expect(resolveNavigation(routes, notFound, first.to, true)).toEqual({
      type: 'redirect',
      to: '/ranking',
    })
  })

  it('pinta la 404 si la ruta no existe', () => {
    expect(resolveNavigation(routes, notFound, '/no-existe', false)).toEqual({
      type: 'render',
      route: notFound,
      params: {},
      query: {},
    })
  })

  it('pasa parámetros y query', () => {
    expect(resolveNavigation(routes, notFound, '/partida/7?vista=1', true)).toEqual({
      type: 'render',
      route: routes[4],
      params: { id: '7' },
      query: { vista: '1' },
    })
  })

  it('una ruta privada sin sesión redirige a /login recordando el destino', () => {
    expect(resolveNavigation(routes, notFound, '/partida/7', false)).toEqual({
      type: 'redirect',
      to: '/login?redirect=%2Fpartida%2F7',
    })
    expect(resolveNavigation(routes, notFound, '/', false)).toEqual({
      type: 'redirect',
      to: '/login?redirect=%2F',
    })
  })

  it('una ruta privada con sesión se pinta', () => {
    expect(resolveNavigation(routes, notFound, '/partida/7', true).type).toBe('render')
  })

  it('login y registro con sesión redirigen al destino pedido o a /', () => {
    expect(resolveNavigation(routes, notFound, '/login', true)).toEqual({ type: 'redirect', to: '/' })
    expect(resolveNavigation(routes, notFound, '/login?redirect=%2Franking', true)).toEqual({
      type: 'redirect',
      to: '/ranking',
    })
    expect(resolveNavigation(routes, notFound, '/registro', true).type).toBe('redirect')
  })

  it('login sin sesión se pinta', () => {
    expect(resolveNavigation(routes, notFound, '/login', false).type).toBe('render')
  })
})

describe('safeRedirect', () => {
  it('acepta rutas internas', () => {
    expect(safeRedirect('/partida/3')).toBe('/partida/3')
  })

  it('rechaza dominios externos y valores no válidos', () => {
    expect(safeRedirect('//evil.com')).toBe('/')
    expect(safeRedirect('https://evil.com')).toBe('/')
    expect(safeRedirect(undefined)).toBe('/')
    expect(safeRedirect(42)).toBe('/')
  })
})
