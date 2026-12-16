import { describe, it, expect, vi, afterEach } from 'vitest'
import { readConfig, getConfig } from '../../src/api/config.js'

// Valores de prueba: no son claves reales.
const URL = 'https://proyecto-de-prueba.supabase.co'
const KEY = 'clave-publica-de-prueba'

describe('readConfig', () => {
  it('devuelve la URL y la clave', () => {
    expect(readConfig({ VITE_SUPABASE_URL: URL, VITE_SUPABASE_KEY: KEY })).toEqual({
      url: URL,
      key: KEY,
    })
  })

  it('quita espacios y la barra final de la URL', () => {
    expect(readConfig({ VITE_SUPABASE_URL: ` ${URL}/ `, VITE_SUPABASE_KEY: ` ${KEY} ` })).toEqual({
      url: URL,
      key: KEY,
    })
  })

  it('lanza un error claro si falta la URL', () => {
    expect(() => readConfig({ VITE_SUPABASE_KEY: KEY })).toThrow(/VITE_SUPABASE_URL/)
  })

  it('lanza un error claro si falta la clave', () => {
    expect(() => readConfig({ VITE_SUPABASE_URL: URL })).toThrow(/VITE_SUPABASE_KEY/)
  })

  it('nombra las dos variables si faltan las dos e indica cómo arreglarlo', () => {
    expect(() => readConfig({})).toThrow(/VITE_SUPABASE_URL, VITE_SUPABASE_KEY/)
    expect(() => readConfig({})).toThrow(/\.env\.example.*\.env\.local/)
  })

  it('trata los valores vacíos o con solo espacios como ausentes', () => {
    expect(() => readConfig({ VITE_SUPABASE_URL: '', VITE_SUPABASE_KEY: '   ' })).toThrow(
      /VITE_SUPABASE_URL, VITE_SUPABASE_KEY/,
    )
  })

  it('lanza un error claro si la URL no es válida', () => {
    expect(() => readConfig({ VITE_SUPABASE_URL: 'mi-proyecto', VITE_SUPABASE_KEY: KEY })).toThrow(
      /VITE_SUPABASE_URL no es una URL válida/,
    )
  })

  it('exige https salvo en localhost (Supabase local)', () => {
    expect(() =>
      readConfig({ VITE_SUPABASE_URL: 'http://proyecto.supabase.co', VITE_SUPABASE_KEY: KEY }),
    ).toThrow(/https/)
    expect(
      readConfig({ VITE_SUPABASE_URL: 'http://localhost:54321', VITE_SUPABASE_KEY: KEY }).url,
    ).toBe('http://localhost:54321')
    expect(
      readConfig({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_KEY: KEY }).url,
    ).toBe('http://127.0.0.1:54321')
  })

  it('el mensaje de error nunca incluye el valor de la clave', () => {
    try {
      readConfig({ VITE_SUPABASE_URL: 'no-es-url', VITE_SUPABASE_KEY: KEY })
    } catch (error) {
      expect(error.message).not.toContain(KEY)
    }
    expect.assertions(1)
  })
})

describe('getConfig', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('lee las variables de import.meta.env', () => {
    vi.stubEnv('VITE_SUPABASE_URL', URL)
    vi.stubEnv('VITE_SUPABASE_KEY', KEY)
    expect(getConfig()).toEqual({ url: URL, key: KEY })
  })

  it('lanza el error si faltan en import.meta.env', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_KEY', '')
    expect(() => getConfig()).toThrow(/Falta configuración de Supabase/)
  })
})
