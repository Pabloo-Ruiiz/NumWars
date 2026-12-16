import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createAuthClient, SESSION_KEY, REFRESH_MARGIN_MS, RETRY_MS } from '../../src/api/auth.js'
import { ApiError } from '../../src/api/http.js'

// Configuración y tokens de prueba: no son valores reales.
const config = { url: 'https://proyecto-de-prueba.supabase.co', key: 'clave-publica-de-prueba' }
const NOW = Date.UTC(2026, 11, 16, 22, 0, 0)

let fetchMock
let storage

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    map,
  }
}

function respond(body, { status = 200 } = {}) {
  fetchMock.mockResolvedValueOnce(
    new Response(body === undefined ? null : JSON.stringify(body), { status }),
  )
}

// Respuesta de /auth/v1/token o /auth/v1/signup con sesión.
function tokenResponse({ access = 'access-1', refresh = 'refresh-1', expiresIn = 3600, username = 'pablo' } = {}) {
  return {
    access_token: access,
    token_type: 'bearer',
    expires_in: expiresIn,
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    refresh_token: refresh,
    user: {
      id: 'user-1',
      email: 'pablo@example.com',
      user_metadata: username ? { username } : {},
    },
  }
}

const storedSession = (overrides = {}) => ({
  accessToken: 'access-0',
  refreshToken: 'refresh-0',
  expiresAt: NOW + 3_600_000,
  user: { id: 'user-1', email: 'pablo@example.com', username: 'pablo' },
  ...overrides,
})

function withStored(session) {
  storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(session) })
  return createAuthClient({ storage, config })
}

function call(index = -1) {
  const [url, init] = fetchMock.mock.calls.at(index)
  return { url: new URL(url), init, headers: init.headers, body: init.body && JSON.parse(init.body) }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  storage = memoryStorage()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('signUp', () => {
  it('registra con correo, contraseña y nombre visible (lo usa el trigger de profiles)', async () => {
    respond(tokenResponse())
    const auth = createAuthClient({ storage, config })
    const result = await auth.signUp({
      username: '  pablo ',
      email: ' pablo@example.com ',
      password: 'secreto123',
    })

    const { url, init, headers, body } = call()
    expect(url.href).toBe('https://proyecto-de-prueba.supabase.co/auth/v1/signup')
    expect(init.method).toBe('POST')
    expect(headers.apikey).toBe(config.key)
    expect(body).toEqual({
      email: 'pablo@example.com',
      password: 'secreto123',
      data: { username: 'pablo' },
    })
    expect(result.needsConfirmation).toBe(false)
    expect(result.session.user).toEqual({ id: 'user-1', email: 'pablo@example.com', username: 'pablo' })
  })

  it('con confirmación automática guarda la sesión en localStorage', async () => {
    respond(tokenResponse())
    const auth = createAuthClient({ storage, config })
    await auth.signUp({ username: 'pablo', email: 'pablo@example.com', password: 'secreto123' })
    expect(JSON.parse(storage.getItem(SESSION_KEY))).toEqual({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresAt: NOW + 3_600_000,
      user: { id: 'user-1', email: 'pablo@example.com', username: 'pablo' },
    })
  })

  it('si hay que confirmar el correo no hay sesión todavía', async () => {
    respond({ id: 'user-1', email: 'pablo@example.com', identities: [{ id: 'x' }] })
    const auth = createAuthClient({ storage, config })
    const result = await auth.signUp({ username: 'pablo', email: 'pablo@example.com', password: 'secreto123' })
    expect(result).toEqual({ session: null, needsConfirmation: true })
    expect(storage.getItem(SESSION_KEY)).toBeNull()
  })

  it('usuario ya registrado: error legible', async () => {
    respond({ code: 422, error_code: 'user_already_exists', msg: 'User already registered' }, { status: 422 })
    const auth = createAuthClient({ storage, config })
    const promise = auth.signUp({ username: 'pablo', email: 'pablo@example.com', password: 'secreto123' })
    await expect(promise).rejects.toBeInstanceOf(ApiError)
    await expect(promise).rejects.toMatchObject({
      status: 422,
      code: 'user_already_exists',
      message: 'Ya existe una cuenta con este correo.',
      field: 'email',
    })
  })

  it('usuario ya registrado con confirmación activada (identities vacío): mismo error', async () => {
    respond({ id: 'user-1', email: 'pablo@example.com', identities: [] })
    const auth = createAuthClient({ storage, config })
    await expect(
      auth.signUp({ username: 'pablo', email: 'pablo@example.com', password: 'secreto123' }),
    ).rejects.toMatchObject({ code: 'user_already_exists', field: 'email' })
  })

  it('contraseña débil: error legible en el campo de contraseña', async () => {
    respond({ code: 422, error_code: 'weak_password', msg: 'Password should be at least 6 characters.' }, { status: 422 })
    const auth = createAuthClient({ storage, config })
    await expect(
      auth.signUp({ username: 'pablo', email: 'pablo@example.com', password: '123' }),
    ).rejects.toMatchObject({ code: 'weak_password', field: 'password', message: expect.stringMatching(/débil/) })
  })

  it('nombre visible repetido (falla el trigger de profiles): error legible en el nombre', async () => {
    respond({ code: 500, error_code: 'unexpected_failure', msg: 'Database error saving new user' }, { status: 500 })
    const auth = createAuthClient({ storage, config })
    await expect(
      auth.signUp({ username: 'pablo', email: 'otro@example.com', password: 'secreto123' }),
    ).rejects.toMatchObject({ field: 'username', message: expect.stringMatching(/nombre ya esté en uso/) })
  })
})

describe('signIn', () => {
  it('inicia sesión con correo y contraseña y guarda la sesión', async () => {
    respond(tokenResponse())
    const auth = createAuthClient({ storage, config })
    const listener = vi.fn()
    auth.onChange(listener)
    const session = await auth.signIn({ email: ' pablo@example.com ', password: 'secreto123' })

    const { url, init, body } = call()
    expect(url.pathname).toBe('/auth/v1/token')
    expect(url.searchParams.get('grant_type')).toBe('password')
    expect(init.method).toBe('POST')
    expect(body).toEqual({ email: 'pablo@example.com', password: 'secreto123' })
    expect(session.accessToken).toBe('access-1')
    expect(auth.getUser()).toEqual({ id: 'user-1', email: 'pablo@example.com', username: 'pablo' })
    expect(auth.isAuthenticated()).toBe(true)
    expect(listener).toHaveBeenCalledWith(session)
  })

  it('sin nombre en los metadatos usa la parte local del correo', async () => {
    respond(tokenResponse({ username: null }))
    const auth = createAuthClient({ storage, config })
    const session = await auth.signIn({ email: 'pablo@example.com', password: 'secreto123' })
    expect(session.user.username).toBe('pablo')
  })

  it('si la respuesta no trae expires_at usa expires_in', async () => {
    const response = tokenResponse({ expiresIn: 600 })
    delete response.expires_at
    respond(response)
    const auth = createAuthClient({ storage, config })
    expect((await auth.signIn({ email: 'a@b.co', password: 'x' })).expiresAt).toBe(NOW + 600_000)
  })

  it('credenciales incorrectas: error legible y sin sesión', async () => {
    respond({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, { status: 400 })
    const auth = createAuthClient({ storage, config })
    await expect(auth.signIn({ email: 'pablo@example.com', password: 'mala' })).rejects.toMatchObject({
      status: 400,
      code: 'invalid_credentials',
      message: 'Correo o contraseña incorrectos.',
      field: 'password',
    })
    expect(storage.getItem(SESSION_KEY)).toBeNull()
    expect(auth.isAuthenticated()).toBe(false)
  })

  it('correo sin confirmar: error legible', async () => {
    respond({ code: 400, error_code: 'email_not_confirmed', msg: 'Email not confirmed' }, { status: 400 })
    const auth = createAuthClient({ storage, config })
    await expect(auth.signIn({ email: 'a@b.co', password: 'x' })).rejects.toMatchObject({
      field: 'email',
      message: expect.stringMatching(/confirmar/),
    })
  })

  it('errores sin traducción se mantienen (por ejemplo, sin conexión)', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const auth = createAuthClient({ storage, config })
    await expect(auth.signIn({ email: 'a@b.co', password: 'x' })).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: expect.stringMatching(/conexión/),
    })
  })
})

describe('signOut', () => {
  it('cierra la sesión en el servidor y borra la local', async () => {
    const auth = withStored(storedSession())
    const listener = vi.fn()
    auth.onChange(listener)
    respond(undefined, { status: 204 })
    await auth.signOut()

    const { url, init, headers } = call()
    expect(url.pathname).toBe('/auth/v1/logout')
    expect(init.method).toBe('POST')
    expect(headers.Authorization).toBe('Bearer access-0')
    expect(storage.getItem(SESSION_KEY)).toBeNull()
    expect(auth.getUser()).toBeNull()
    expect(listener).toHaveBeenCalledWith(null)
  })

  it('aunque el servidor falle (token caducado) borra la sesión local', async () => {
    const auth = withStored(storedSession())
    respond({ msg: 'invalid JWT' }, { status: 401 })
    await auth.signOut()
    expect(auth.isAuthenticated()).toBe(false)
  })

  it('sin sesión no llama al servidor', async () => {
    const auth = createAuthClient({ storage, config })
    await auth.signOut()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('getSession', () => {
  it('sin sesión guardada devuelve null', async () => {
    const auth = createAuthClient({ storage, config })
    expect(await auth.getSession()).toBeNull()
    expect(auth.getUser()).toBeNull()
  })

  it('una sesión guardada corrupta se descarta', async () => {
    storage = memoryStorage({ [SESSION_KEY]: '{no es json' })
    const auth = createAuthClient({ storage, config })
    expect(await auth.getSession()).toBeNull()
    expect(storage.getItem(SESSION_KEY)).toBeNull()
  })

  it('devuelve la sesión guardada sin llamar al servidor si no está a punto de caducar', async () => {
    const auth = withStored(storedSession())
    expect(await auth.getSession()).toEqual(storedSession())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('con el token caducado lo renueva con el refresh token y guarda la nueva sesión', async () => {
    const auth = withStored(storedSession({ expiresAt: NOW - 1000 }))
    respond(tokenResponse({ access: 'access-2', refresh: 'refresh-2' }))
    const session = await auth.getSession()

    const { url, body } = call()
    expect(url.pathname).toBe('/auth/v1/token')
    expect(url.searchParams.get('grant_type')).toBe('refresh_token')
    expect(body).toEqual({ refresh_token: 'refresh-0' })
    expect(session.accessToken).toBe('access-2')
    expect(JSON.parse(storage.getItem(SESSION_KEY)).refreshToken).toBe('refresh-2')
  })

  it(`también renueva si quedan menos de ${REFRESH_MARGIN_MS / 1000} s`, async () => {
    const auth = withStored(storedSession({ expiresAt: NOW + REFRESH_MARGIN_MS - 1 }))
    respond(tokenResponse({ access: 'access-2' }))
    expect((await auth.getSession()).accessToken).toBe('access-2')
  })

  it('si el refresh token ya no vale, cierra la sesión y devuelve null', async () => {
    const auth = withStored(storedSession({ expiresAt: NOW - 1000 }))
    const listener = vi.fn()
    auth.onChange(listener)
    respond({ error: 'invalid_grant', error_description: 'Refresh Token Not Found' }, { status: 400 })
    expect(await auth.getSession()).toBeNull()
    expect(storage.getItem(SESSION_KEY)).toBeNull()
    expect(listener).toHaveBeenCalledWith(null)
  })

  it('si falla la red al renovar, conserva la sesión guardada pero devuelve null', async () => {
    const auth = withStored(storedSession({ expiresAt: NOW - 1000 }))
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await auth.getSession()).toBeNull()
    expect(storage.getItem(SESSION_KEY)).not.toBeNull()
  })

  it('varias llamadas a la vez hacen una sola renovación', async () => {
    const auth = withStored(storedSession({ expiresAt: NOW - 1000 }))
    respond(tokenResponse({ access: 'access-2' }))
    const [a, b] = await Promise.all([auth.getSession(), auth.getSession()])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(a).toEqual(b)
  })
})

describe('refreshSession', () => {
  it('sin sesión devuelve null sin llamar al servidor', async () => {
    const auth = createAuthClient({ storage, config })
    expect(await auth.refreshSession()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('si el refresh token ha caducado lanza un error legible y borra la sesión', async () => {
    const auth = withStored(storedSession())
    respond({ code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, { status: 400 })
    await expect(auth.refreshSession()).rejects.toMatchObject({ message: expect.stringMatching(/caducado/) })
    expect(auth.isAuthenticated()).toBe(false)
  })

  it('conserva el nombre visible guardado si la respuesta no lo trae', async () => {
    const auth = withStored(storedSession({ user: { id: 'user-1', email: 'pablo@example.com', username: 'Pablo R' } }))
    respond(tokenResponse({ username: null }))
    expect((await auth.refreshSession()).user.username).toBe('Pablo R')
  })
})

describe('renovación automática antes de caducar', () => {
  it('renueva el token REFRESH_MARGIN_MS antes de que caduque y programa la siguiente', async () => {
    const auth = withStored(storedSession({ expiresAt: NOW + 3_600_000 }))
    auth.startAutoRefresh()

    // Sin expires_at: la caducidad (1 h) se cuenta desde que llega la respuesta.
    const refreshed = (access) => {
      const response = tokenResponse({ access, expiresIn: 3600 })
      delete response.expires_at
      return response
    }

    respond(refreshed('access-2'))
    await vi.advanceTimersByTimeAsync(3_600_000 - REFRESH_MARGIN_MS - 1)
    expect(fetchMock).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect((await auth.getSession()).accessToken).toBe('access-2')

    // La nueva sesión caduca 1 h después de renovar: se programa otra renovación.
    respond(refreshed('access-3'))
    await vi.advanceTimersByTimeAsync(3_600_000 - REFRESH_MARGIN_MS - 1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect((await auth.getSession()).accessToken).toBe('access-3')
    auth.stopAutoRefresh()
  })

  it('al iniciar sesión con la renovación activa se programa sola', async () => {
    const auth = createAuthClient({ storage, config })
    auth.startAutoRefresh()
    respond(tokenResponse({ expiresIn: 120 }))
    await auth.signIn({ email: 'a@b.co', password: 'x' })
    respond(tokenResponse({ access: 'access-2' }))
    await vi.advanceTimersByTimeAsync(120_000 - REFRESH_MARGIN_MS)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    auth.stopAutoRefresh()
  })

  it('si la renovación automática falla por el token, cierra la sesión', async () => {
    const auth = withStored(storedSession({ expiresAt: NOW + REFRESH_MARGIN_MS }))
    auth.startAutoRefresh()
    respond({ error: 'invalid_grant', error_description: 'Refresh Token Not Found' }, { status: 400 })
    await vi.advanceTimersByTimeAsync(0)
    expect(auth.isAuthenticated()).toBe(false)
  })

  it('si la renovación automática falla por la red, conserva la sesión y lo reintenta', async () => {
    const auth = withStored(storedSession({ expiresAt: NOW + REFRESH_MARGIN_MS }))
    auth.startAutoRefresh()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await vi.advanceTimersByTimeAsync(0)
    expect(auth.isAuthenticated()).toBe(true)

    respond(tokenResponse({ access: 'access-2' }))
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect((await auth.getSession()).accessToken).toBe('access-2')
    auth.stopAutoRefresh()
  })

  it('al cerrar sesión se cancela la renovación programada', async () => {
    const auth = withStored(storedSession())
    auth.startAutoRefresh()
    respond(undefined, { status: 204 })
    await auth.signOut()
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(fetchMock).toHaveBeenCalledTimes(1) // solo el logout
  })

  it('stopAutoRefresh cancela la renovación y sin sesión no se programa nada', async () => {
    const auth = createAuthClient({ storage, config })
    auth.startAutoRefresh()
    auth.stopAutoRefresh()
    await vi.advanceTimersByTimeAsync(10_000_000)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('onChange y almacenamiento por defecto', () => {
  it('onChange devuelve una función para dejar de escuchar', async () => {
    const auth = createAuthClient({ storage, config })
    const listener = vi.fn()
    const off = auth.onChange(listener)
    off()
    respond(tokenResponse())
    await auth.signIn({ email: 'a@b.co', password: 'x' })
    expect(listener).not.toHaveBeenCalled()
  })

  it('por defecto usa localStorage', async () => {
    const local = memoryStorage()
    vi.stubGlobal('localStorage', local)
    const auth = createAuthClient({ config })
    respond(tokenResponse())
    await auth.signIn({ email: 'a@b.co', password: 'x' })
    expect(local.getItem(SESSION_KEY)).not.toBeNull()
  })
})
