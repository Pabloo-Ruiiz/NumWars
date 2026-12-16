// Autenticación con la API /auth/v1 de Supabase (GoTrue) usando http.js.
// Sin @supabase/supabase-js. La sesión se guarda en localStorage.
//
// El perfil (fila de profiles) lo crea el trigger on_auth_user_created de la base de
// datos con el nombre visible que signUp envía en data.username: el cliente no lo
// inserta (no tiene permiso y, con confirmación de correo, ni siquiera tendría sesión).
//
// session = { accessToken, refreshToken, expiresAt (ms), user: { id, email, username } }

import { request, ApiError } from './http.js'

export const SESSION_KEY = 'numwars:session'
/** Se renueva el token cuando le queda menos de este margen. */
export const REFRESH_MARGIN_MS = 60_000
/** Si la renovación automática falla por la red, se reintenta pasado este tiempo. */
export const RETRY_MS = 10_000

const EXPIRED = ['La sesión ha caducado. Vuelve a iniciar sesión.', null]

// Mensajes legibles por código de error de Supabase Auth, y el campo del formulario
// al que corresponden (para mostrar el error junto a él).
const SIGN_IN_ERRORS = {
  invalid_credentials: ['Correo o contraseña incorrectos.', 'password'],
  email_not_confirmed: [
    'Tienes que confirmar el correo antes de entrar. Revisa tu bandeja de entrada.',
    'email',
  ],
}

const SIGN_UP_ERRORS = {
  user_already_exists: ['Ya existe una cuenta con este correo.', 'email'],
  email_exists: ['Ya existe una cuenta con este correo.', 'email'],
  weak_password: ['La contraseña es demasiado débil: usa al menos 6 caracteres.', 'password'],
  // El trigger que crea el perfil falla si el nombre visible ya existe (índice único).
  unexpected_failure: [
    'No se ha podido crear la cuenta: puede que el nombre ya esté en uso.',
    'username',
  ],
}

const REFRESH_ERRORS = {
  refresh_token_not_found: EXPIRED,
  refresh_token_already_used: EXPIRED,
  session_not_found: EXPIRED,
  invalid_grant: EXPIRED,
}

// Sustituye el mensaje de Supabase por uno legible si el código es conocido.
function translate(error, table) {
  const entry = table[error.code]
  if (!entry) return error
  const [message, field] = entry
  const translated = new ApiError(message, {
    status: error.status,
    code: error.code,
    details: error.details,
    serverTime: error.serverTime,
    cause: error,
  })
  translated.field = field
  return translated
}

// Respuesta de /token o /signup → sesión. `previous` conserva el nombre visible.
function toSession(data, previous) {
  const { user } = data
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_at ? data.expires_at * 1000 : Date.now() + data.expires_in * 1000,
    user: {
      id: user.id,
      email: user.email,
      username: user.user_metadata.username ?? previous?.user.username ?? user.email.split('@')[0],
    },
  }
}

/**
 * Crea un cliente de autenticación. `storage` es localStorage por defecto y `config`
 * la configuración de Supabase (por defecto, la de import.meta.env).
 */
export function createAuthClient({ storage = globalThis.localStorage, config } = {}) {
  const listeners = new Set()
  let autoRefresh = false
  let timer = null
  let refreshing = null

  function read() {
    const raw = storage.getItem(SESSION_KEY)
    if (raw === null) return null
    try {
      return JSON.parse(raw)
    } catch {
      storage.removeItem(SESSION_KEY)
      return null
    }
  }

  function notify(session) {
    for (const listener of listeners) listener(session)
  }

  function schedule(session) {
    clearTimeout(timer)
    timer = null
    if (!autoRefresh || !session) return
    const delay = Math.max(0, session.expiresAt - REFRESH_MARGIN_MS - Date.now())
    timer = setTimeout(runAutoRefresh, delay)
  }

  function runAutoRefresh() {
    refreshSession().catch(() => {
      // Si el token no vale, refreshSession ya ha cerrado la sesión. Si queda sesión,
      // el fallo era de red o del servidor: se reintenta.
      if (read()) timer = setTimeout(runAutoRefresh, RETRY_MS)
    })
  }

  function save(session) {
    storage.setItem(SESSION_KEY, JSON.stringify(session))
    schedule(session)
    notify(session)
    return session
  }

  function clear() {
    storage.removeItem(SESSION_KEY)
    schedule(null)
    notify(null)
  }

  async function doRefresh(current) {
    try {
      const { data } = await request('/auth/v1/token', {
        method: 'POST',
        query: { grant_type: 'refresh_token' },
        body: { refresh_token: current.refreshToken },
        config,
      })
      return save(toSession(data, current))
    } catch (error) {
      // 4xx: el refresh token ya no vale (caducado, revocado o usado): fuera la sesión.
      // Red (0) o 5xx: se conserva para reintentar.
      if (error.status >= 400 && error.status < 500) clear()
      throw translate(error, REFRESH_ERRORS)
    }
  }

  /** Renueva el access token con el refresh token. Una sola renovación a la vez. */
  async function refreshSession() {
    if (refreshing) return refreshing
    const current = read()
    if (!current) return null
    refreshing = doRefresh(current)
    try {
      return await refreshing
    } finally {
      refreshing = null
    }
  }

  return {
    /**
     * Registra un usuario. Devuelve { session, needsConfirmation }: si el proyecto exige
     * confirmar el correo, no hay sesión hasta que el usuario lo confirme.
     */
    async signUp({ username, email, password }) {
      let data
      try {
        ;({ data } = await request('/auth/v1/signup', {
          method: 'POST',
          body: { email: email.trim(), password, data: { username: username.trim() } },
          config,
        }))
      } catch (error) {
        throw translate(error, SIGN_UP_ERRORS)
      }
      if (data.access_token) return { session: save(toSession(data)), needsConfirmation: false }
      // Con confirmación activada, un correo ya registrado devuelve un usuario sin
      // identidades (para no revelar qué correos existen).
      if (data.identities.length === 0) {
        throw translate(
          new ApiError('User already registered', { status: 422, code: 'user_already_exists' }),
          SIGN_UP_ERRORS,
        )
      }
      return { session: null, needsConfirmation: true }
    },

    /** Inicia sesión con correo y contraseña. Devuelve la sesión. */
    async signIn({ email, password }) {
      try {
        const { data } = await request('/auth/v1/token', {
          method: 'POST',
          query: { grant_type: 'password' },
          body: { email: email.trim(), password },
          config,
        })
        return save(toSession(data))
      } catch (error) {
        throw translate(error, SIGN_IN_ERRORS)
      }
    },

    /** Cierra la sesión en el servidor y, pase lo que pase, en este navegador. */
    async signOut() {
      const session = read()
      if (!session) return
      try {
        await request('/auth/v1/logout', { method: 'POST', token: session.accessToken, config })
      } catch {
        // Token ya caducado o sin conexión: la sesión local se borra igualmente.
      } finally {
        clear()
      }
    },

    /**
     * Sesión válida o null. Si el token caduca en menos de REFRESH_MARGIN_MS, lo
     * renueva antes de devolverla. Si no se puede renovar, devuelve null.
     */
    async getSession() {
      const session = read()
      if (!session) return null
      if (session.expiresAt - Date.now() > REFRESH_MARGIN_MS) return session
      try {
        return await refreshSession()
      } catch {
        return null
      }
    },

    refreshSession,

    /** Usuario de la sesión guardada (síncrono, para el menú y el router) o null. */
    getUser() {
      const session = read()
      return session ? session.user : null
    },

    /** true si hay una sesión guardada (su token se renovará al usarlo si hace falta). */
    isAuthenticated() {
      return read() !== null
    },

    /** Avisa de cada inicio o cierre de sesión. Devuelve una función para dejar de escuchar. */
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    /** Renueva el token automáticamente REFRESH_MARGIN_MS antes de que caduque. */
    startAutoRefresh() {
      autoRefresh = true
      schedule(read())
    },

    stopAutoRefresh() {
      autoRefresh = false
      schedule(null)
    },
  }
}

/** Cliente de la aplicación (localStorage y configuración de import.meta.env). */
export const auth = createAuthClient()
