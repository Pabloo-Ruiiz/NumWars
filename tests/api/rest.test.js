import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  createRestClient,
  rest,
  translateError,
  TABLE,
  PG_ERROR,
  eq,
  neq,
  gt,
  gte,
  lt,
  lte,
  isNull,
  notNull,
  inList,
} from '../../src/api/rest.js'
import { ApiError } from '../../src/api/http.js'
import { auth } from '../../src/api/auth.js'

// Configuración y token de prueba: no son valores reales.
const config = { url: 'https://proyecto-de-prueba.supabase.co', key: 'clave-publica-de-prueba' }
const TOKEN = 'token-de-prueba'
const DATE = 'Wed, 16 Dec 2026 21:30:00 GMT'
const DATE_MS = Date.UTC(2026, 11, 16, 21, 30, 0)

let fetchMock
let client

function respond(body, { status = 200, headers = {} } = {}) {
  const text = body === undefined ? null : JSON.stringify(body)
  fetchMock.mockResolvedValueOnce(new Response(text, { status, headers: { Date: DATE, ...headers } }))
}

function lastCall() {
  const [url, init] = fetchMock.mock.calls.at(-1)
  const parsed = new URL(url)
  return { url: parsed, path: parsed.pathname, params: parsed.searchParams, init, headers: init.headers }
}

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  client = createRestClient({ getToken: async () => TOKEN, config })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('filtros', () => {
  it('generan los operadores de PostgREST', () => {
    expect(eq('waiting')).toBe('eq.waiting')
    expect(neq(3)).toBe('neq.3')
    expect(gt(1)).toBe('gt.1')
    expect(gte(2)).toBe('gte.2')
    expect(lt(true)).toBe('lt.true')
    expect(lte(0)).toBe('lte.0')
    expect(isNull()).toBe('is.null')
    expect(notNull()).toBe('not.is.null')
  })

  it('convierten las fechas a ISO', () => {
    expect(gte(new Date(DATE_MS))).toBe('gte.2026-12-16T21:30:00.000Z')
  })

  it('inList cita los valores con caracteres reservados', () => {
    expect(inList(['duel', 'ffa'])).toBe('in.(duel,ffa)')
    expect(inList(['a,b', 'c"d', 'e\\f', 'g h'])).toBe('in.("a,b","c\\"d","e\\\\f","g h")')
  })

  it('inList rechaza listas vacías o que no son arrays', () => {
    expect(() => inList([])).toThrow(TypeError)
    expect(() => inList('duel')).toThrow(/al menos un valor/)
  })
})

describe('constantes', () => {
  it('nombran las tablas del esquema y los códigos de error', () => {
    expect(TABLE).toEqual({
      PROFILES: 'profiles',
      GAMES: 'games',
      GAME_PLAYERS: 'game_players',
      CELLS: 'cells',
      RANKING: 'ranking',
    })
    expect(Object.isFrozen(TABLE)).toBe(true)
    expect(PG_ERROR.UNIQUE_VIOLATION).toBe('23505')
    expect(PG_ERROR.INSUFFICIENT_PRIVILEGE).toBe('42501')
  })
})

describe('select', () => {
  it('lee una tabla con todas las columnas, el token y la apikey', async () => {
    respond([{ id: 'g1' }])
    const result = await client.select(TABLE.GAMES)
    const { path, params, init, headers } = lastCall()
    expect(path).toBe('/rest/v1/games')
    expect(params.get('select')).toBe('*')
    expect(init.method).toBe('GET')
    expect(headers.Authorization).toBe(`Bearer ${TOKEN}`)
    expect(headers.apikey).toBe(config.key)
    expect(headers.Prefer).toBeUndefined()
    expect(result).toEqual({ data: [{ id: 'g1' }], count: null, serverTime: DATE_MS })
  })

  it('aplica columnas, filtros, orden, límite y desplazamiento', async () => {
    respond([])
    await client.select(TABLE.GAMES, {
      columns: 'id,mode,game_players(count)',
      filters: { status: eq('waiting'), host_id: neq('u1'), created_at: [gte(1), lt(2)] },
      order: 'created_at.desc',
      limit: 20,
      offset: 40,
    })
    const { params } = lastCall()
    expect(params.get('select')).toBe('id,mode,game_players(count)')
    expect(params.get('status')).toBe('eq.waiting')
    expect(params.get('host_id')).toBe('neq.u1')
    expect(params.getAll('created_at')).toEqual(['gte.1', 'lt.2'])
    expect(params.get('order')).toBe('created_at.desc')
    expect(params.get('limit')).toBe('20')
    expect(params.get('offset')).toBe('40')
  })

  it('acepta varios órdenes', async () => {
    respond([])
    await client.select(TABLE.RANKING, { order: ['wins.desc', 'played.asc'], limit: 0 })
    expect(lastCall().params.get('order')).toBe('wins.desc,played.asc')
    expect(lastCall().params.get('limit')).toBe('0')
  })

  it('pide el total con count y lo lee de Content-Range', async () => {
    respond([{ id: 'g1' }], { headers: { 'Content-Range': '0-0/57' } })
    const result = await client.select(TABLE.GAMES, { count: 'exact', limit: 1 })
    expect(lastCall().headers.Prefer).toBe('count=exact')
    expect(result.count).toBe(57)
  })

  it('single devuelve un objeto con la cabecera de objeto de PostgREST', async () => {
    respond({ id: 'g1' })
    const result = await client.select(TABLE.GAMES, { filters: { id: eq('g1') }, single: true })
    expect(lastCall().headers.Accept).toBe('application/vnd.pgrst.object+json')
    expect(result.data).toEqual({ id: 'g1' })
  })

  it('single sin filas lanza un error traducido', async () => {
    respond(
      { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: 'The result contains 0 rows' },
      { status: 406 },
    )
    await expect(client.select(TABLE.GAMES, { single: true })).rejects.toMatchObject({
      status: 406,
      code: 'PGRST116',
      message: 'No se ha encontrado lo que buscabas.',
    })
  })

  it('maybeSingle devuelve el objeto si existe', async () => {
    respond({ id: 'g1' })
    const result = await client.select(TABLE.GAMES, { maybeSingle: true })
    expect(result.data).toEqual({ id: 'g1' })
  })

  it('maybeSingle devuelve null si no hay filas', async () => {
    respond({ code: 'PGRST116', message: 'x', details: 'The result contains 0 rows' }, { status: 406 })
    const result = await client.select(TABLE.GAMES, { maybeSingle: true })
    expect(result).toEqual({ data: null, count: null, serverTime: DATE_MS })
  })

  it('maybeSingle falla si hay varias filas', async () => {
    respond({ code: 'PGRST116', message: 'x', details: 'The result contains 2 rows' }, { status: 406 })
    await expect(client.select(TABLE.GAMES, { maybeSingle: true })).rejects.toMatchObject({ code: 'PGRST116' })
  })

  it('maybeSingle no oculta otros errores', async () => {
    respond({ code: 'PGRST116', message: 'x' }, { status: 406 })
    await expect(client.select(TABLE.GAMES, { maybeSingle: true })).rejects.toMatchObject({ code: 'PGRST116' })
    respond({ code: '42501', message: 'permission denied for table games' }, { status: 401 })
    await expect(client.select(TABLE.GAMES, { maybeSingle: true })).rejects.toMatchObject({ code: '42501' })
  })

  it('pasa la señal para cancelar', async () => {
    respond([])
    const controller = new AbortController()
    await client.select(TABLE.GAMES, { signal: controller.signal })
    expect(lastCall().init.signal).toBe(controller.signal)
  })

  it('rechaza nombres de tabla o columna no válidos sin llamar a fetch', async () => {
    await expect(client.select('games?select=*')).rejects.toThrow(TypeError)
    await expect(client.select(42)).rejects.toThrow(/tabla/)
    await expect(client.select(TABLE.GAMES, { filters: { 'id;drop': eq(1) } })).rejects.toThrow(/columna/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('insert', () => {
  it('inserta y devuelve las filas creadas', async () => {
    respond([{ id: 'g1', mode: 'duel' }], { status: 201 })
    const result = await client.insert(TABLE.GAMES, { mode: 'duel', board_size: 7, max_players: 2 })
    const { path, params, init, headers } = lastCall()
    expect(path).toBe('/rest/v1/games')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ mode: 'duel', board_size: 7, max_players: 2 })
    expect(headers.Prefer).toBe('return=representation')
    expect(headers['Content-Type']).toBe('application/json')
    expect(params.get('select')).toBe('*')
    expect(result.data).toEqual([{ id: 'g1', mode: 'duel' }])
  })

  it('inserta muchas filas en una sola petición sin devolverlas', async () => {
    respond(undefined, { status: 201 })
    const cells = Array.from({ length: 49 }, (_, i) => ({ game_id: 'g1', row_index: Math.floor(i / 7), col_index: i % 7 }))
    const result = await client.insert(TABLE.CELLS, cells, { returning: false })
    const { params, init, headers } = lastCall()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(init.body)).toHaveLength(49)
    expect(headers.Prefer).toBe('return=minimal')
    expect(params.has('select')).toBe(false)
    expect(result.data).toBeNull()
  })

  it('upsert fusiona duplicados según on_conflict', async () => {
    respond([], { status: 201 })
    await client.insert(TABLE.PROFILES, { id: 'u1', username: 'ana' }, { upsert: true, onConflict: 'id', columns: 'id' })
    const { params, headers } = lastCall()
    expect(headers.Prefer).toBe('return=representation,resolution=merge-duplicates')
    expect(params.get('on_conflict')).toBe('id')
    expect(params.get('select')).toBe('id')
  })

  it('ignoreDuplicates ignora las filas repetidas', async () => {
    respond(undefined, { status: 201 })
    await client.insert(TABLE.GAME_PLAYERS, { game_id: 'g1' }, {
      ignoreDuplicates: true,
      onConflict: ['game_id', 'user_id'],
      returning: false,
    })
    const { params, headers } = lastCall()
    expect(headers.Prefer).toBe('return=minimal,resolution=ignore-duplicates')
    expect(params.get('on_conflict')).toBe('game_id,user_id')
  })

  it('un seat ocupado da un error traducido con el nombre de la restricción', async () => {
    respond(
      { code: '23505', message: 'duplicate key value violates unique constraint "game_players_seat_key"', details: 'Key (game_id, seat)=(g1, 2) already exists.' },
      { status: 409 },
    )
    const error = await client.insert(TABLE.GAME_PLAYERS, { game_id: 'g1', seat: 2 }).catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      status: 409,
      code: PG_ERROR.UNIQUE_VIOLATION,
      constraint: 'game_players_seat_key',
      message: 'Ya existe un registro con esos datos.',
      details: 'Key (game_id, seat)=(g1, 2) already exists.',
      serverTime: DATE_MS,
    })
    expect(error.cause.message).toMatch(/duplicate key/)
  })
})

describe('update', () => {
  it('modifica las filas filtradas y las devuelve', async () => {
    respond([{ id: 'g1', status: 'playing' }])
    const result = await client.update(
      TABLE.GAMES,
      { status: 'playing' },
      { filters: { id: eq('g1'), status: eq('waiting') }, columns: 'id,status' },
    )
    const { params, init, headers } = lastCall()
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(init.body)).toEqual({ status: 'playing' })
    expect(params.get('id')).toBe('eq.g1')
    expect(params.get('status')).toBe('eq.waiting')
    expect(params.get('select')).toBe('id,status')
    expect(headers.Prefer).toBe('return=representation')
    expect(result.data).toEqual([{ id: 'g1', status: 'playing' }])
  })

  it('devuelve un array vacío si ningún filtro coincide (otro cliente se adelantó)', async () => {
    respond([])
    const result = await client.update(TABLE.CELLS, { energy: 3 }, { filters: { version: eq(4) } })
    expect(result.data).toEqual([])
  })

  it('puede no devolver las filas', async () => {
    respond(undefined, { status: 204 })
    const result = await client.update(TABLE.CELLS, { energy: 3 }, { filters: { game_id: eq('g1') }, returning: false })
    expect(lastCall().headers.Prefer).toBe('return=minimal')
    expect(lastCall().params.has('select')).toBe(false)
    expect(result.data).toBeNull()
  })

  it('exige filtros para no modificar una tabla entera', async () => {
    await expect(client.update(TABLE.GAMES, { status: 'finished' })).rejects.toThrow(/al menos un filtro/)
    await expect(client.update(TABLE.GAMES, { status: 'finished' }, { filters: {} })).rejects.toThrow(TypeError)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('traduce el error de permisos de RLS', async () => {
    respond({ code: '42501', message: 'new row violates row-level security policy for table "cells"' }, { status: 403 })
    await expect(client.update(TABLE.CELLS, { energy: 1 }, { filters: { game_id: eq('g1') } })).rejects.toMatchObject({
      status: 403,
      code: PG_ERROR.INSUFFICIENT_PRIVILEGE,
      message: 'No tienes permiso para hacer esto.',
      constraint: null,
    })
  })
})

describe('remove', () => {
  it('borra las filas filtradas sin devolverlas', async () => {
    respond(undefined, { status: 204 })
    const result = await client.remove(TABLE.GAME_PLAYERS, { filters: { game_id: eq('g1'), user_id: eq('u1') } })
    const { path, params, init, headers } = lastCall()
    expect(path).toBe('/rest/v1/game_players')
    expect(init.method).toBe('DELETE')
    expect(init.body).toBeUndefined()
    expect(params.get('game_id')).toBe('eq.g1')
    expect(params.get('user_id')).toBe('eq.u1')
    expect(headers.Prefer).toBe('return=minimal')
    expect(result.data).toBeNull()
  })

  it('puede devolver las filas borradas', async () => {
    respond([{ game_id: 'g1' }])
    const result = await client.remove(TABLE.GAME_PLAYERS, { filters: { game_id: eq('g1') }, returning: true, columns: 'game_id' })
    expect(lastCall().headers.Prefer).toBe('return=representation')
    expect(lastCall().params.get('select')).toBe('game_id')
    expect(result.data).toEqual([{ game_id: 'g1' }])
  })

  it('exige filtros', async () => {
    await expect(client.remove(TABLE.GAME_PLAYERS)).rejects.toThrow(/remove necesita al menos un filtro/)
  })
})

describe('rpc', () => {
  it('llama a la función con sus argumentos', async () => {
    respond({ ok: true })
    const result = await client.rpc('apply_move', { p_game_id: 'g1' })
    const { path, init } = lastCall()
    expect(path).toBe('/rest/v1/rpc/apply_move')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ p_game_id: 'g1' })
    expect(result.data).toEqual({ ok: true })
  })

  it('envía un objeto vacío si no hay argumentos y rechaza nombres no válidos', async () => {
    respond(null)
    await client.rpc('now')
    expect(JSON.parse(lastCall().init.body)).toEqual({})
    await expect(client.rpc('../auth')).rejects.toThrow(/función/)
  })
})

describe('errores', () => {
  it('traduce el token caducado', async () => {
    respond({ code: 'PGRST301', message: 'JWT expired' }, { status: 401 })
    await expect(client.select(TABLE.GAMES)).rejects.toMatchObject({
      code: PG_ERROR.JWT_EXPIRED,
      message: 'La sesión ha caducado. Vuelve a iniciar sesión.',
    })
  })

  it('deja igual los errores sin traducción y los de red', async () => {
    respond({ code: 'PGRST204', message: "Could not find the 'x' column" }, { status: 400 })
    await expect(client.select(TABLE.GAMES)).rejects.toMatchObject({ code: 'PGRST204', message: "Could not find the 'x' column" })
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(client.select(TABLE.GAMES)).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' })
  })

  it('translateError devuelve tal cual lo que no es un ApiError', () => {
    const error = new TypeError('x')
    expect(translateError(error)).toBe(error)
  })
})

describe('token y configuración', () => {
  it('sin token hace la petición anónima', async () => {
    respond([])
    await createRestClient({ getToken: async () => null, config }).select(TABLE.RANKING)
    expect(lastCall().headers.Authorization).toBeUndefined()
  })

  it('por defecto usa el token de la sesión de auth', async () => {
    const getSession = vi.spyOn(auth, 'getSession').mockResolvedValueOnce({ accessToken: 'token-de-sesion' })
    respond([])
    await createRestClient({ config }).select(TABLE.GAMES)
    expect(getSession).toHaveBeenCalled()
    expect(lastCall().headers.Authorization).toBe('Bearer token-de-sesion')

    getSession.mockResolvedValueOnce(null)
    respond([])
    await createRestClient({ config }).select(TABLE.GAMES)
    expect(lastCall().headers.Authorization).toBeUndefined()
  })

  it('el cliente de la aplicación lee la configuración de import.meta.env', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', config.url)
    vi.stubEnv('VITE_SUPABASE_KEY', config.key)
    vi.spyOn(auth, 'getSession').mockResolvedValueOnce(null)
    respond([])
    await rest.select(TABLE.RANKING)
    expect(lastCall().url.origin).toBe(config.url)
    expect(lastCall().headers.apikey).toBe(config.key)
  })
})

describe('columnas de tablas embebidas', () => {
  it('acepta filtros sobre tabla.columna', async () => {
    respond([])
    await client.select(TABLE.GAME_PLAYERS, { filters: { 'games.status': eq('waiting') } })
    expect(lastCall().params.get('games.status')).toBe('eq.waiting')
    await expect(client.select(TABLE.GAMES, { filters: { 'a.b.c': eq(1) } })).rejects.toThrow(/columna/)
  })
})
