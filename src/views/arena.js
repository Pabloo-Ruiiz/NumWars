// Piezas de interfaz comunes a las pantallas con tablero (/entrenamiento y /partida/:id):
// chip de facción y bloque de estadísticas con medidores. Solo DOM, sin reglas del juego.

import { MAX_ENERGY } from '../game/board.js'

export const LABEL = {
  blue: 'Azul',
  purple: 'Violeta',
  orange: 'Naranja',
  pink: 'Rosa',
  neutral: 'Neutral',
}

// Inicial de cada facción en la casilla (sección 7): la propiedad no depende solo del color.
export const MARK = { blue: 'B', purple: 'V', orange: 'T', pink: 'R', neutral: 'N' }

export const chip = (player) =>
  `<span class="faction-chip faction-chip--${player}" aria-hidden="true">${MARK[player]}</span>`

// Fila de estadística con un medidor opcional (fracción entre 0 y 1).
const statRow = (key, term, meter = false) => `
  <div class="stat stat--${key}">
    <dt>${term}</dt>
    <dd>
      <span class="stat__value tabular" data-stat="${key}">0</span>
      ${meter ? `<span class="stat__of tabular" data-of="${key}"></span><span class="meter" aria-hidden="true"><span class="meter__fill" data-meter="${key}"></span></span>` : ''}
    </dd>
  </div>`

/** Puntos, energía y territorios (los dos últimos con medidor). */
export const statBlock = () =>
  statRow('points', 'Puntos') + statRow('energy', 'Energía', true) + statRow('territories', 'Territorios', true)

/**
 * Rellena un bloque de statBlock() sin recrearlo, para que los medidores se animen.
 * Energía sobre el máximo posible con sus territorios; territorios sobre el tablero.
 */
export function fillStats(container, { points, energy, territories }, totalCells) {
  const maxEnergy = territories * MAX_ENERGY
  const values = {
    points: [points],
    energy: [energy, `/ ${maxEnergy}`, maxEnergy ? energy / maxEnergy : 0],
    territories: [territories, `/ ${totalCells}`, territories / totalCells],
  }
  for (const [key, [value, of, fraction]] of Object.entries(values)) {
    const valueEl = container.querySelector(`[data-stat="${key}"]`)
    if (valueEl.textContent !== String(value)) valueEl.textContent = String(value)
    if (of === undefined) continue
    container.querySelector(`[data-of="${key}"]`).textContent = of
    container.querySelector(`[data-meter="${key}"]`).style.transform = `scaleX(${fraction})`
  }
}
