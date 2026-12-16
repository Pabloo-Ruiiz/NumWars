// Medición del desfase del reloj con la hora del servidor (sección 12).
// La parte de cálculo es pura (src/game/sync.js); aquí solo se hacen las peticiones.

import { estimateClockOffset, medianOffset } from '../game/sync.js'
import { rest, TABLE } from './rest.js'

// Petición barata a /rest/v1 (expone la cabecera Date por CORS; /auth/v1 no).
const defaultPing = () => rest.select(TABLE.GAMES, { columns: 'id', limit: 0 })

/**
 * Mide el desfase (horaServidor - horaLocal, en ms) con varias peticiones y devuelve la
 * mediana. Un error HTTP también sirve si trae la hora del servidor; si ninguna
 * respuesta la trae (sin red), devuelve null y el cliente usa su reloj (offset 0).
 */
export async function measureClockOffset({ samples = 3, ping = defaultPing, now = () => Date.now() } = {}) {
  const offsets = []
  for (let i = 0; i < samples; i++) {
    const sentAt = now()
    let serverTime
    try {
      serverTime = (await ping()).serverTime
    } catch (error) {
      serverTime = error.serverTime
    }
    const offset = estimateClockOffset({ serverTime, sentAt, receivedAt: now() })
    if (offset !== null) offsets.push(offset)
  }
  return offsets.length ? medianOffset(offsets) : null
}
