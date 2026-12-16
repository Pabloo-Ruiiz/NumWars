// Configuración de Supabase leída de las variables de entorno de Vite.
// Los valores reales van en .env.local (ignorado por git); .env.example es la plantilla.

const REQUIRED = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_KEY']
const LOCAL_HOSTS = ['localhost', '127.0.0.1']

/**
 * Valida las variables y devuelve { url, key }. `env` es un objeto como import.meta.env.
 * Lanza un Error con un mensaje claro si falta alguna o la URL no es válida.
 * El mensaje nunca incluye el valor de la clave.
 */
export function readConfig(env) {
  const values = Object.fromEntries(REQUIRED.map((name) => [name, String(env[name] ?? '').trim()]))

  const missing = REQUIRED.filter((name) => !values[name])
  if (missing.length > 0) {
    throw new Error(
      `Falta configuración de Supabase: ${missing.join(', ')}. ` +
        'Copia .env.example a .env.local, rellena los valores de tu proyecto ' +
        '(Supabase → Project Settings → API) y reinicia npm run dev.',
    )
  }

  let url
  try {
    url = new URL(values.VITE_SUPABASE_URL)
  } catch {
    throw new Error(
      'VITE_SUPABASE_URL no es una URL válida. Debe ser como https://tu-proyecto.supabase.co',
    )
  }
  if (url.protocol !== 'https:' && !LOCAL_HOSTS.includes(url.hostname)) {
    throw new Error('VITE_SUPABASE_URL debe usar https (solo se permite http en localhost).')
  }

  return {
    url: values.VITE_SUPABASE_URL.replace(/\/+$/, ''),
    key: values.VITE_SUPABASE_KEY,
  }
}

/** Configuración de Supabase de este build (lee import.meta.env). */
export function getConfig() {
  return readConfig(import.meta.env)
}
