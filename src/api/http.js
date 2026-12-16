// Cliente HTTP mínimo para Supabase (REST y Auth) con fetch. Sin @supabase/supabase-js.

import { getConfig } from './config.js'

/** Error de una petición a Supabase, con un mensaje legible para la interfaz. */
export class ApiError extends Error {
  constructor(message, { status, code, details = null, serverTime = null, cause } = {}) {
    super(message, { cause })
    this.name = 'ApiError'
    this.status = status // 0 = error de red
    this.code = code
    this.details = details
    this.serverTime = serverTime
  }
}

const STATUS_MESSAGE = {
  400: 'La petición no es válida.',
  401: 'La sesión no es válida o ha caducado. Vuelve a iniciar sesión.',
  403: 'No tienes permiso para hacer esto.',
  404: 'No se ha encontrado lo que buscabas.',
  409: 'Ha habido un conflicto con otro cambio. Vuelve a intentarlo.',
  429: 'Demasiadas peticiones seguidas. Espera un momento.',
}

function statusMessage(status) {
  if (STATUS_MESSAGE[status]) return STATUS_MESSAGE[status]
  if (status >= 500) return 'Error del servidor. Inténtalo de nuevo en unos segundos.'
  return `Error inesperado del servidor (HTTP ${status}).`
}

/**
 * Hora del servidor (ms) según la cabecera Date de la respuesta, o null si no hay.
 * Sirve para calcular el desfase de reloj: offset = serverTime - Date.now().
 * La cabecera tiene resolución de 1 segundo.
 */
export function parseServerTime(headers) {
  const time = Date.parse(headers.get('Date') ?? '')
  return Number.isNaN(time) ? null : time
}

// Cuerpo de la respuesta: null si está vacío, JSON si se puede, texto si no.
async function readBody(response) {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

// Convierte una respuesta de error en ApiError. Entiende los formatos de PostgREST
// ({ message, code, details }) y de Auth ({ msg, error_code } o { error, error_description }).
function toApiError(status, body, serverTime) {
  const json = body && typeof body === 'object' ? body : {}
  const message = json.message ?? json.msg ?? json.error_description ?? statusMessage(status)
  const code = json.error_code ?? (typeof json.code === 'string' ? json.code : undefined) ?? json.error
  return new ApiError(message, {
    status,
    code: code ?? `HTTP_${status}`,
    details: json.details ?? (typeof body === 'string' ? body : null),
    serverTime,
  })
}

/**
 * Hace una petición a Supabase.
 * - path: ruta del servicio, por ejemplo '/rest/v1/games' o '/auth/v1/token'.
 * - options: { method, query, body, headers, token, signal, config }
 *   - query: parámetros de la URL ({ status: 'eq.waiting' }).
 *   - body: se envía como JSON.
 *   - token: access token de la sesión; si existe va en Authorization: Bearer.
 *   - config: { url, key }; por defecto la de import.meta.env.
 * Devuelve { data, status, headers, serverTime }.
 * Lanza ApiError si la respuesta no es 2xx o si no hay conexión (status 0).
 */
export async function request(
  path,
  { method = 'GET', query, body, headers = {}, token, signal, config = getConfig() } = {},
) {
  const url = new URL(config.url + path)
  // Un array repite el parámetro (dos filtros sobre la misma columna en PostgREST).
  for (const [name, value] of Object.entries(query ?? {})) {
    for (const item of [value].flat()) url.searchParams.append(name, item)
  }

  const finalHeaders = { Accept: 'application/json', apikey: config.key, ...headers }
  if (token) finalHeaders.Authorization = `Bearer ${token}`
  if (body !== undefined) finalHeaders['Content-Type'] = 'application/json'

  let response
  try {
    response = await fetch(url.toString(), {
      method,
      headers: finalHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new ApiError('No se ha podido conectar con el servidor. Comprueba tu conexión.', {
      status: 0,
      code: 'NETWORK_ERROR',
      cause: error,
    })
  }

  const serverTime = parseServerTime(response.headers)
  const data = await readBody(response)
  if (!response.ok) throw toApiError(response.status, data, serverTime)
  return { data, status: response.status, headers: response.headers, serverTime }
}
