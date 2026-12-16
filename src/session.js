// Sesión FALSA, solo para desarrollar la navegación y las rutas protegidas.
// Se sustituirá por la autenticación real de Supabase (src/api/) más adelante.
// Guarda el usuario en localStorage para que sobreviva a una recarga.

const KEY = 'numwars:fake-user'
const listeners = new Set()

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY))
  } catch {
    return null
  }
}

let user = read()

function notify() {
  for (const listener of listeners) listener(user)
}

export function getUser() {
  return user
}

export function isAuthenticated() {
  return user !== null
}

/** Inicia sesión sin comprobar nada: cualquier correo y contraseña valen. */
export function signIn({ name, email }) {
  user = { name, email }
  localStorage.setItem(KEY, JSON.stringify(user))
  notify()
}

export function signOut() {
  user = null
  localStorage.removeItem(KEY)
  notify()
}

/** Avisa de cada cambio de sesión. Devuelve una función para dejar de escuchar. */
export function onSessionChange(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
