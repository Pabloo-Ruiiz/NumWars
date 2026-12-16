import { describe, it, expect, vi, afterEach } from 'vitest'
import { measureClockOffset } from '../../src/api/clock.js'
import { ApiError } from '../../src/api/http.js'
import { auth } from '../../src/api/auth.js'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

// Reloj local falso que avanza `step` ms en cada lectura.
function fakeNow(start = 0, step = 100) {
  let time = start
  return () => {
    const value = time
    time += step
    return value
  }
}

describe('measureClockOffset', () => {
  it('hace varias peticiones y devuelve la mediana de las estimaciones', async () => {
    const times = [10_000, 10_000, 99_000] // la tercera, con un servidor "raro"
    const ping = vi.fn(async () => ({ serverTime: times.shift() }))
    const offset = await measureClockOffset({ ping, now: fakeNow(0, 100) })
    expect(ping).toHaveBeenCalledTimes(3)
    // 1ª: enviada 0, recibida 100 → 10000 + 500 - 50 = 10450; 2ª: 200/300 → 10250;
    // 3ª: 400/500 → 99050. Mediana: 10450 (la muestra rara no cuenta).
    expect(offset).toBe(10_450)
  })

  it('un error HTTP con hora del servidor también sirve; sin hora se descarta', async () => {
    const ping = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('x', { status: 401, code: '42501', serverTime: 2_000 }))
      .mockRejectedValueOnce(new ApiError('red', { status: 0, code: 'NETWORK_ERROR' }))
    const offset = await measureClockOffset({ samples: 2, ping, now: fakeNow(0, 0) })
    expect(offset).toBe(2_500)
  })

  it('sin ninguna hora del servidor devuelve null', async () => {
    const ping = vi.fn().mockRejectedValue(new ApiError('red', { status: 0, code: 'NETWORK_ERROR' }))
    expect(await measureClockOffset({ ping })).toBeNull()
  })

  it('por defecto pide /rest/v1/games con limit=0 y usa la cabecera Date', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proyecto-de-prueba.supabase.co')
    vi.stubEnv('VITE_SUPABASE_KEY', 'clave-publica-de-prueba')
    vi.spyOn(auth, 'getSession').mockResolvedValue(null)
    vi.useFakeTimers()
    vi.setSystemTime(Date.UTC(2026, 11, 16, 21, 30, 0, 0))
    const fetchMock = vi.fn(async () => new Response('[]', { status: 200, headers: { Date: 'Wed, 16 Dec 2026 21:30:03 GMT' } }))
    vi.stubGlobal('fetch', fetchMock)

    const offset = await measureClockOffset({ samples: 1 })
    const url = new URL(fetchMock.mock.calls[0][0])
    expect(url.pathname).toBe('/rest/v1/games')
    expect(url.searchParams.get('limit')).toBe('0')
    expect(url.searchParams.get('select')).toBe('id')
    expect(offset).toBe(3_500)
  })
})
