// Tablero accesible (sección 10) compartido por el entrenamiento y la partida.
//
// - Estructura de rejilla ARIA: role="grid" > role="row" > role="gridcell". Las filas usan
//   display: contents para no romper el CSS grid del tablero.
// - Tabindex itinerante: solo una casilla entra en el orden del Tab; dentro del tablero se
//   navega con las flechas, Inicio/Fin (fila) y Ctrl+Inicio/Fin (tablero).
// - Cada casilla es un <button>, así que Enter y Espacio la activan sin código extra.

const STEPS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }

// Rayo del logo (public/favicon.svg) para marcar los generadores: icono dibujado, no un emoji.
export const BOLT_SVG =
  '<svg class="bolt" viewBox="26 24 12 16" aria-hidden="true" focusable="false">' +
  '<path d="M34.2 24.5 26.8 33.4h4.6l-1.6 6.1 7.4-8.9h-4.6z" fill="currentColor"/></svg>'

export function buildBoardGrid(boardEl, size, onActivate) {
  boardEl.replaceChildren()
  boardEl.setAttribute('role', 'grid')
  boardEl.setAttribute('aria-rowcount', String(size))
  boardEl.setAttribute('aria-colcount', String(size))
  boardEl.style.setProperty('--size', size)

  const cells = []
  for (let row = 0; row < size; row++) {
    const rowEl = document.createElement('div')
    rowEl.className = 'board__row'
    rowEl.setAttribute('role', 'row')
    for (let col = 0; col < size; col++) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'cell'
      button.setAttribute('role', 'gridcell')
      button.tabIndex = -1
      button.innerHTML =
        '<span class="cell__mark" aria-hidden="true"></span>' +
        '<span class="cell__special" aria-hidden="true"></span>' +
        '<span class="cell__value tabular"></span>'
      button.addEventListener('click', () => onActivate(row, col))
      button.addEventListener('focus', () => setActive(row * size + col))
      rowEl.append(button)
      cells.push(button)
    }
    boardEl.append(rowEl)
  }

  let active = 0
  function setActive(index) {
    cells[active].tabIndex = -1
    active = index
    cells[active].tabIndex = 0
  }
  setActive(0)

  function onKeyDown(event) {
    const row = Math.floor(active / size)
    const col = active % size
    let next
    if (STEPS[event.key]) {
      const [dr, dc] = STEPS[event.key]
      next = [row + dr, col + dc]
    } else if (event.key === 'Home') {
      next = event.ctrlKey ? [0, 0] : [row, 0]
    } else if (event.key === 'End') {
      next = event.ctrlKey ? [size - 1, size - 1] : [row, size - 1]
    } else {
      return
    }
    event.preventDefault()
    const clamp = (value) => Math.min(size - 1, Math.max(0, value))
    const index = clamp(next[0]) * size + clamp(next[1])
    setActive(index)
    cells[index].focus()
  }
  boardEl.onkeydown = onKeyDown

  return {
    cells,
    // Coloca el punto de entrada del Tab en una casilla (por ejemplo, la casilla inicial propia).
    setEntry(row, col) {
      setActive(row * size + col)
    },
  }
}

// Estado visual y accesible de una casilla. La propiedad nunca depende solo del color:
// hay color de fondo, una marca (B, T, V, R o N) y el nombre del propietario en aria-label.
// Un generador lleva el icono del rayo y la palabra «generador» en aria-label.
// `mine` (opcional) distingue las casillas propias de las enemigas: las enemigas llevan un
// rayado, así que tampoco dependen solo del color. Si no se indica, no se marca ninguna.
export function paintCell(
  el,
  { row, col, owner, energy, mark, label, selected, target, disabled, generator = false, mine },
) {
  el.querySelector('.cell__mark').textContent = mark
  if (el.classList.contains('is-generator') !== generator) {
    el.querySelector('.cell__special').innerHTML = generator ? BOLT_SVG : ''
    el.classList.toggle('is-generator', generator)
  }
  el.classList.toggle('is-mine', mine === true)
  el.classList.toggle('is-enemy', mine === false && owner !== 'neutral')
  el.querySelector('.cell__value').textContent = String(energy)
  // Solo se cambia la clase del propietario: las clases de animación (is-changed, is-worn)
  // siguen puestas aunque se repinte en mitad de la animación.
  for (const name of [...el.classList]) if (name.startsWith('cell--')) el.classList.remove(name)
  el.classList.add(`cell--${owner}`)
  el.classList.toggle('is-selected', selected)
  el.classList.toggle('is-target', target)
  el.setAttribute('aria-selected', String(selected))
  // aria-disabled (y no disabled) para que el foco pueda seguir recorriendo el tablero.
  el.setAttribute('aria-disabled', String(disabled))
  el.setAttribute(
    'aria-label',
    `Fila ${row + 1}, columna ${col + 1}: ${label}${generator ? ', generador' : ''}, energía ${energy}` +
      `${selected ? ', origen seleccionado' : ''}${target ? ', destino válido' : ''}`,
  )
}

// Animaciones cortas (120-200 ms, en game.css). Son solo CSS: no bloquean la entrada ni esperan
// a terminar para aceptar el siguiente movimiento, y prefers-reduced-motion las anula (base.css).
// Si la misma animación vuelve a pedirse antes de acabar, se reinicia.
export function pulse(el, className) {
  el.classList.remove(className)
  void el.offsetWidth // fuerza el reinicio de la animación CSS
  el.classList.add(className)
  el.addEventListener('animationend', () => el.classList.remove(className), { once: true })
}

// Qué animación toca a una casilla comparando su estado anterior con el nuevo:
// - 'is-changed': cambia de propietario (conquista);
// - 'is-worn': mismo propietario y menos energía por un ataque (desgaste);
// - null: nada (la recarga sube la energía y no se anima).
// `wasAttacked` decide si una bajada de energía viene de un ataque y no de un movimiento
// del propio dueño (el origen de un ataque o de un refuerzo también pierde energía).
export function cellAnimation(before, after, wasAttacked) {
  if (!before) return null
  if (before.owner !== after.owner) return 'is-changed'
  if (after.energy < before.energy && wasAttacked) return 'is-worn'
  return null
}

// Puntuación de un marcador: sube (verde) o baja (rojo) con un pequeño salto.
export function bumpScore(el, before, after) {
  if (before === undefined || before === after) return
  pulse(el, after > before ? 'is-up' : 'is-down')
}
