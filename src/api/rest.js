// Acceso a las tablas de Supabase con la API REST /rest/v1 (PostgREST) sobre http.js.
// Sin @supabase/supabase-js. Las funciones de cada pantalla (games.js...) se construyen
// encima de este cliente genérico.

import { auth } from './auth.js'
import { ApiError, request } from './http.js'

/** Tablas y vistas del esquema (supabase/schema.sql). */
export const TABLE = Object.freeze({
  PROFILES: 'profiles',
  GAMES: 'games',
  GAME_PLAYERS: 'game_players',
  CELLS: 'cells',
  RANKING: 'ranking',
})

/** Códigos de error de Postgres y PostgREST que la aplicación distingue. */
export const PG_ERROR = Object.freeze({
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  NOT_NULL_VIOLATION: '23502',
  CHECK_VIOLATION: '23514',
  INSUFFICIENT_PRIVILEGE: '42501',
  NOT_SINGLE_ROW: 'PGRST116',
  JWT_EXPIRED: 'PGRST301',
})

const PG_MESSAGE = {
  [PG_ERROR.UNIQUE_VIOLATION]: 'Ya existe un registro con esos datos.',
  [PG_ERROR.FOREIGN_KEY_VIOLATION]: 'Los datos hacen referencia a algo que no existe.',
  [PG_ERROR.NOT_NULL_VIOLATION]: 'Falta un dato obligatorio.',
  [PG_ERROR.CHECK_VIOLATION]: 'Los datos no cumplen las reglas de la partida.',
  [PG_ERROR.INSUFFICIENT_PRIVILEGE]: 'No tienes permiso para hacer esto.',
  [PG_ERROR.NOT_SINGLE_ROW]: 'No se ha encontrado lo que buscabas.',
  [PG_ERROR.JWT_EXPIRED]: 'La sesión ha caducado. Vuelve a iniciar sesión.',
}

// ---------------------------------------------------------------------------
// Filtros (operadores de PostgREST). Se pasan en `filters: { columna: eq(valor) }`;
// un array aplica varios filtros a la misma columna: { created_at: [gte(a), lt(b)] }.

function encodeValue(value) {
  if (value instanceof Date) return value.toISOString()
  return String(value)
}

// Dentro de in.(...) las comas, paréntesis, comillas y espacios obligan a citar el valor.
function quoteListValue(value) {
  const text = encodeValue(value)
  return /[,.:()"\\\s]/.test(text) ? `"${text.replace(/["\\]/g, '\\$&')}"` : text
}

export const eq = (value) => `eq.${encodeValue(value)}`
export const neq = (value) => `neq.${encodeValue(value)}`
export const gt = (value) => `gt.${encodeValue(value)}`
export const gte = (value) => `gte.${encodeValue(value)}`
export const lt = (value) => `lt.${encodeValue(value)}`
export const lte = (value) => `lte.${encodeValue(value)}`
export const isNull = () => 'is.null'
export const notNull = () => 'not.is.null'
export function inList(values) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new TypeError('inList necesita un array con al menos un valor.')
  }
  return `in.(${values.map(quoteListValue).join(',')})`
}

// ---------------------------------------------------------------------------

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/
// Una columna puede ser de una tabla embebida: games.status.
const COLUMN = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/

function checkName(kind, name, pattern = IDENTIFIER) {
  if (typeof name !== 'string' || !pattern.test(name)) {
    throw new TypeError(`Nombre de ${kind} no válido: ${name}`)
  }
}

// Nombre de la restricción violada, sacado del mensaje de Postgres:
// 'duplicate key value violates unique constraint "game_players_seat_key"'.
function constraintOf(message) {
  return /constraint "([^"]+)"/.exec(message)?.[1] ?? null
}

/**
 * Traduce un ApiError de PostgREST a un mensaje en español y añade `constraint`
 * (para distinguir, por ejemplo, un seat ocupado de un jugador que ya está en la sala).
 * El mensaje original del servidor queda en `cause`.
 */
export function translateError(error) {
  if (!(error instanceof ApiError)) return error
  const message = PG_MESSAGE[error.code]
  if (!message) return error
  const translated = new ApiError(message, {
    status: error.status,
    code: error.code,
    details: error.details,
    serverTime: error.serverTime,
    cause: error,
  })
  translated.constraint = constraintOf(error.message)
  return translated
}

// Total de filas de la cabecera Content-Range ("0-24/57" o "*/0"); null si no lo hay.
function parseCount(headers) {
  const total = /\/(\d+)$/.exec(headers.get('Content-Range') ?? '')?.[1]
  return total === undefined ? null : Number(total)
}

function buildQuery(filters = {}) {
  const query = {}
  for (const [column, value] of Object.entries(filters)) {
    checkName('columna', column, COLUMN)
    query[column] = value
  }
  return query
}

function requireFilters(action, filters) {
  if (!filters || Object.keys(filters).length === 0) {
    throw new TypeError(`${action} necesita al menos un filtro (no se modifica una tabla entera).`)
  }
}

/**
 * Cliente REST. `getToken` devuelve el access token de la sesión (o null para
 * peticiones anónimas); por defecto el de auth, renovado si está a punto de caducar.
 * Todas las funciones devuelven { data, count, serverTime } y lanzan ApiError.
 */
export function createRestClient({
  getToken = async () => (await auth.getSession())?.accessToken ?? null,
  config,
} = {}) {
  async function send(path, { prefer = [], ...options }) {
    const token = await getToken()
    const headers = { ...options.headers }
    if (prefer.length) headers.Prefer = prefer.join(',')
    try {
      const response = await request(path, { ...options, headers, token, config })
      return {
        data: response.data,
        count: parseCount(response.headers),
        serverTime: response.serverTime,
      }
    } catch (error) {
      throw translateError(error)
    }
  }

  function returning(option, columns) {
    return option
      ? { prefer: ['return=representation'], select: columns }
      : { prefer: ['return=minimal'], select: undefined }
  }

  return {
    /**
     * Lee filas: { columns, filters, order, limit, offset, count, single, maybeSingle, signal }.
     * - order: 'created_at.desc' o un array de órdenes.
     * - count: 'exact' | 'planned' | 'estimated' → total en `count`.
     * - single: devuelve un objeto y falla si no hay exactamente una fila.
     * - maybeSingle: devuelve un objeto o null (falla si hay más de una).
     */
    async select(
      table,
      { columns = '*', filters, order, limit, offset, count, single, maybeSingle, signal } = {},
    ) {
      checkName('tabla', table)
      const query = { select: columns, ...buildQuery(filters) }
      if (order) query.order = [order].flat().join(',')
      if (limit !== undefined) query.limit = limit
      if (offset !== undefined) query.offset = offset
      const prefer = count ? [`count=${count}`] : []

      if (!single && !maybeSingle) {
        return send(`/rest/v1/${table}`, { query, prefer, signal })
      }
      try {
        return await send(`/rest/v1/${table}`, {
          query,
          prefer,
          signal,
          headers: { Accept: 'application/vnd.pgrst.object+json' },
        })
      } catch (error) {
        // PostgREST responde 406 PGRST116 tanto si no hay filas como si hay varias.
        if (maybeSingle && error.code === PG_ERROR.NOT_SINGLE_ROW && /\b0 rows\b/.test(error.details ?? '')) {
          return { data: null, count: null, serverTime: error.serverTime }
        }
        throw error
      }
    },

    /**
     * Inserta una fila o un array de filas en una sola petición:
     * { returning = true, columns, onConflict, upsert, ignoreDuplicates, signal }.
     * Con returning false no se devuelven las filas (data null).
     */
    async insert(
      table,
      rows,
      { returning: wantRows = true, columns = '*', onConflict, upsert, ignoreDuplicates, signal } = {},
    ) {
      checkName('tabla', table)
      const { prefer, select } = returning(wantRows, columns)
      const query = select ? { select } : {}
      if (upsert || ignoreDuplicates) {
        prefer.push(`resolution=${ignoreDuplicates ? 'ignore' : 'merge'}-duplicates`)
      }
      if (onConflict) query.on_conflict = [onConflict].flat().join(',')
      return send(`/rest/v1/${table}`, { method: 'POST', query, body: rows, prefer, signal })
    },

    /**
     * Modifica las filas que cumplen los filtros (obligatorios). Devuelve las filas
     * modificadas: un array vacío significa que ningún filtro coincidió (por ejemplo,
     * otro jugador ya cambió la versión o el estado).
     */
    async update(table, changes, { filters, returning: wantRows = true, columns = '*', signal } = {}) {
      checkName('tabla', table)
      requireFilters('update', filters)
      const { prefer, select } = returning(wantRows, columns)
      const query = { ...(select ? { select } : {}), ...buildQuery(filters) }
      return send(`/rest/v1/${table}`, { method: 'PATCH', query, body: changes, prefer, signal })
    },

    /** Borra las filas que cumplen los filtros (obligatorios). */
    async remove(table, { filters, returning: wantRows = false, columns = '*', signal } = {}) {
      checkName('tabla', table)
      requireFilters('remove', filters)
      const { prefer, select } = returning(wantRows, columns)
      const query = { ...(select ? { select } : {}), ...buildQuery(filters) }
      return send(`/rest/v1/${table}`, { method: 'DELETE', query, prefer, signal })
    },

    /** Llama a una función de Postgres expuesta por PostgREST (/rest/v1/rpc/nombre). */
    async rpc(fn, args = {}, { signal } = {}) {
      checkName('función', fn)
      return send(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args, signal })
    },
  }
}

/** Cliente de la aplicación: usa el token de la sesión de auth. */
export const rest = createRestClient()
