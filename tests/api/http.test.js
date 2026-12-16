import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { request, ApiError, parseServerTime } from '../../src/api/http.js'

// Configuración de prueba: no son valores reales.
const config = { url: 'https://proyecto-de-prueba.supabase.co', key: 'clave-publica-de-prueba' }
const DATE = 'Wed, 16 Dec 2026 21:30:00 GMT'
const DATE_MS = Date.UTC(2026, 11, 16, 21, 30, 0)

let fetchMock

// Respuesta simulada de fetch.
function respond(body, { status = 200, headers = {} } = {}) {
  const text = body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body)
  fetchMock.mockResolvedValueOnce(new Response(text, { status, headers }))
}

// URL y opciones de la última llamada a fetch.
function lastCall() {
  const [url, init] = fetchMock.mock.calls.at(-1)
  return { url, init, headers: init.headers }
}

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('request: petición', () => {
  it('llama a la URL del proyecto con la ruta indicada y GET por defecto', async () => {
    respond([])
    await request('/rest/v1/games', { config })
    const { url, init } = lastCall()
    expect(url).toBe('https://proyecto-de-prueba.supabase.co/rest/v1/games')
    expect(init.method).toBe('GET')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('un array en la query repite el parámetro', async () => {
    respond([])
    await request('/rest/v1/games', { config, query: { created_at: ['gte.1', 'lt.2'] } })
    expect(new URL(lastCall().url).searchParams.getAll('created_at')).toEqual(['gte.1', 'lt.2'])
  })

  it('añade los parámetros de query codificados', async () => {
    respond([])
    await request('/rest/v1/games', {
      config,
      query: { status: 'eq.waiting', select: 'id,mode', order: 'created_at.desc' },
    })
    const url = new URL(lastCall().url)
    expect(url.pathname).toBe('/rest/v1/games')
    expect(url.searchParams.get('status')).toBe('eq.waiting')
    expect(url.searchParams.get('select')).toBe('id,mode')
    expect(url.searchParams.get('order')).toBe('created_at.desc')
  })

  it('sin token envía apikey pero no Authorization', async () => {
    respond({})
    await request('/auth/v1/settings', { config })
    const { headers } = lastCall()
    expect(headers.apikey).toBe('clave-publica-de-prueba')
    expect(headers).not.toHaveProperty('Authorization')
    expect(headers.Accept).toBe('application/json')
  })

  it('con token de sesión envía Authorization: Bearer <token>', async () => {
    respond({})
    await request('/rest/v1/games', { config, token: 'token-de-sesion' })
    const { headers } = lastCall()
    expect(headers.apikey).toBe('clave-publica-de-prueba')
    expect(headers.Authorization).toBe('Bearer token-de-sesion')
  })

  it('envía el cuerpo como JSON con su Content-Type', async () => {
    respond({ id: 1 }, { status: 201 })
    const body = { mode: 'duel', board_size: 7, max_players: 2 }
    await request('/rest/v1/games', { config, method: 'POST', body })
    const { init, headers } = lastCall()
    expect(init.method).toBe('POST')
    expect(init.body).toBe(JSON.stringify(body))
    expect(headers['Content-Type']).toBe('application/json')
  })

  it('sin cuerpo no envía body ni Content-Type', async () => {
    respond([])
    await request('/rest/v1/games', { config })
    const { init, headers } = lastCall()
    expect(init.body).toBeUndefined()
    expect(headers).not.toHaveProperty('Content-Type')
  })

  it('añade cabeceras extra (por ejemplo Prefer) y pasa la señal de cancelación', async () => {
    respond([], { status: 201 })
    const controller = new AbortController()
    await request('/rest/v1/cells', {
      config,
      method: 'POST',
      body: [],
      headers: { Prefer: 'return=representation' },
      signal: controller.signal,
    })
    const { init, headers } = lastCall()
    expect(headers.Prefer).toBe('return=representation')
    expect(init.signal).toBe(controller.signal)
  })

  it('sin config usa la de import.meta.env', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://otro-de-prueba.supabase.co')
    vi.stubEnv('VITE_SUPABASE_KEY', 'otra-clave-de-prueba')
    respond([])
    await request('/rest/v1/games')
    const { url, headers } = lastCall()
    expect(url).toBe('https://otro-de-prueba.supabase.co/rest/v1/games')
    expect(headers.apikey).toBe('otra-clave-de-prueba')
  })
})

describe('request: respuesta', () => {
  it('devuelve los datos JSON, el estado y las cabeceras', async () => {
    respond([{ id: 'a' }], { headers: { 'Content-Range': '0-0/1' } })
    const result = await request('/rest/v1/games', { config })
    expect(result.data).toEqual([{ id: 'a' }])
    expect(result.status).toBe(200)
    expect(result.headers.get('Content-Range')).toBe('0-0/1')
  })

  it('una respuesta vacía (204) devuelve data null', async () => {
    respond(undefined, { status: 204 })
    const result = await request('/rest/v1/games', { config, method: 'PATCH', body: {} })
    expect(result).toMatchObject({ data: null, status: 204 })
  })

  it('una respuesta que no es JSON devuelve el texto', async () => {
    respond('ok', { headers: { 'Content-Type': 'text/plain' } })
    expect((await request('/health', { config })).data).toBe('ok')
  })
})

describe('request: hora del servidor (cabecera Date)', () => {
  it('expone la hora del servidor en ms', async () => {
    respond([], { headers: { Date: DATE } })
    const { serverTime } = await request('/rest/v1/games', { config })
    expect(serverTime).toBe(DATE_MS)
  })

  it('es null si no hay cabecera Date', async () => {
    respond([])
    expect((await request('/rest/v1/games', { config })).serverTime).toBeNull()
  })

  it('también está en los errores HTTP', async () => {
    respond({ message: 'no' }, { status: 403, headers: { Date: DATE } })
    await expect(request('/rest/v1/games', { config })).rejects.toMatchObject({ serverTime: DATE_MS })
  })
})

describe('parseServerTime', () => {
  it('convierte la cabecera Date en ms', () => {
    expect(parseServerTime(new Headers({ Date: DATE }))).toBe(DATE_MS)
  })

  it('devuelve null si falta o no es una fecha', () => {
    expect(parseServerTime(new Headers())).toBeNull()
    expect(parseServerTime(new Headers({ Date: 'no es una fecha' }))).toBeNull()
  })
})

describe('request: errores HTTP', () => {
  async function errorFor(body, status, extra) {
    respond(body, { status, ...extra })
    try {
      await request('/rest/v1/games', { config })
    } catch (error) {
      return error
    }
    throw new Error('request debería haber fallado')
  }

  it('un error de PostgREST usa su mensaje, código y detalles', async () => {
    const error = await errorFor(
      {
        code: '23505',
        message: 'duplicate key value violates unique constraint "game_players_seat_key"',
        details: 'Key (game_id, seat)=(x, 0) already exists.',
        hint: null,
      },
      409,
    )
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('ApiError')
    expect(error.status).toBe(409)
    expect(error.code).toBe('23505')
    expect(error.details).toBe('Key (game_id, seat)=(x, 0) already exists.')
    expect(error.message).toBe(
      'duplicate key value violates unique constraint "game_players_seat_key"',
    )
  })

  it('un error de Auth usa msg o error_description', async () => {
    const a = await errorFor({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400)
    expect(a.message).toBe('Invalid login credentials')
    expect(a.code).toBe('invalid_credentials')

    const b = await errorFor({ error: 'invalid_grant', error_description: 'Refresh Token Not Found' }, 400)
    expect(b.message).toBe('Refresh Token Not Found')
    expect(b.code).toBe('invalid_grant')
  })

  it('un error sin mensaje usa un texto legible según el estado', async () => {
    const cases = [
      [400, /no es válida/],
      [401, /sesión/i],
      [403, /permiso/],
      [404, /No se ha encontrado/],
      [409, /conflicto/i],
      [429, /Demasiadas peticiones/],
      [418, /HTTP 418/],
    ]
    for (const [status, message] of cases) {
      const error = await errorFor({}, status)
      expect(error.status).toBe(status)
      expect(error.message).toMatch(message)
      expect(error.code).toBe(`HTTP_${status}`)
    }
  })

  it('los errores 5xx indican un problema del servidor', async () => {
    for (const status of [500, 502, 503]) {
      const error = await errorFor(undefined, status)
      expect(error.status).toBe(status)
      expect(error.message).toMatch(/servidor/)
    }
  })

  it('un cuerpo de error que no es JSON (página HTML del proxy) usa el texto por estado', async () => {
    const error = await errorFor('<html>Bad Gateway</html>', 502, {
      headers: { 'Content-Type': 'text/html' },
    })
    expect(error.message).toMatch(/servidor/)
    expect(error.details).toBe('<html>Bad Gateway</html>')
  })

  it('nunca incluye la clave en el mensaje de error', async () => {
    const error = await errorFor({}, 401)
    expect(error.message).not.toContain(config.key)
  })
})

describe('request: error de red', () => {
  it('convierte el fallo de fetch en un ApiError legible con status 0', async () => {
    const cause = new TypeError('Failed to fetch')
    fetchMock.mockRejectedValueOnce(cause)
    const promise = request('/rest/v1/games', { config })
    await expect(promise).rejects.toBeInstanceOf(ApiError)
    await expect(promise).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
      serverTime: null,
      cause,
    })
    await expect(promise).rejects.toThrow(/conexión/)
  })

  it('una petición cancelada con AbortController se propaga tal cual', async () => {
    const abort = new DOMException('The operation was aborted.', 'AbortError')
    fetchMock.mockRejectedValueOnce(abort)
    await expect(request('/rest/v1/games', { config })).rejects.toBe(abort)
  })
})
