// Páginas /login y /registre (sección 8): tarjeta centrada con el formulario.
// De momento usan la sesión falsa: cualquier correo y contraseña valen.

import { signIn } from '../session.js'
import { safeRedirect } from '../router.js'
import '../styles/pages.css'

function field({ id, label, type = 'text', autocomplete, hint = '' }) {
  return `
    <div class="field">
      <label class="field__label" for="${id}">${label}</label>
      <input class="input" id="${id}" name="${id}" type="${type}" autocomplete="${autocomplete}"
        required aria-describedby="${id}-error${hint ? ` ${id}-hint` : ''}" />
      ${hint ? `<span class="field__hint" id="${id}-hint">${hint}</span>` : ''}
      <span class="field__error" id="${id}-error" aria-live="polite"></span>
    </div>`
}

function authPage(outlet, { title, fields, submit, footer }) {
  outlet.innerHTML = `
    <section class="auth">
      <form class="card auth__card" novalidate>
        <p class="brand auth__brand" aria-hidden="true">NUMWARS</p>
        <h1 class="auth__title">${title}</h1>
        <p class="auth__notice muted">Modo de desarrollo: el inicio de sesión todavía es simulado.</p>
        ${fields.map(field).join('')}
        <button type="submit" class="btn btn--primary btn--block">${submit}</button>
        <p class="auth__footer">${footer}</p>
      </form>
    </section>`
  return outlet.querySelector('form')
}

// Marca o limpia el error de un campo (error asociado con aria-describedby).
function setError(form, name, message) {
  const input = form.elements[name]
  input.setAttribute('aria-invalid', message ? 'true' : 'false')
  form.querySelector(`#${name}-error`).textContent = message
  return !message
}

// Validación de interfaz (la de verdad la hará Supabase Auth).
function checkRequired(form, names) {
  let valid = true
  for (const name of names) {
    const input = form.elements[name]
    let message = ''
    if (!input.value.trim()) message = 'Este campo es obligatorio.'
    else if (input.type === 'email' && !input.validity.valid) message = 'Introduce un correo válido.'
    valid = setError(form, name, message) && valid
  }
  return valid
}

function focusFirstError(form) {
  form.querySelector('[aria-invalid="true"]')?.focus()
}

export function mountLogin(outlet, { query, navigate }) {
  const form = authPage(outlet, {
    title: 'Inicia sesión',
    fields: [
      { id: 'email', label: 'Correo', type: 'email', autocomplete: 'email' },
      { id: 'password', label: 'Contraseña', type: 'password', autocomplete: 'current-password' },
    ],
    submit: 'Entrar',
    footer: '¿No tienes cuenta? <a href="/registre">Crear una cuenta</a>',
  })

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!checkRequired(form, ['email', 'password'])) return focusFirstError(form)
    const email = form.elements.email.value.trim()
    signIn({ name: email.split('@')[0], email })
    navigate(safeRedirect(query.redirect), { replace: true })
  })
}

export function mountRegister(outlet, { navigate }) {
  const form = authPage(outlet, {
    title: 'Crear cuenta',
    fields: [
      { id: 'name', label: 'Nombre visible', autocomplete: 'nickname' },
      { id: 'email', label: 'Correo', type: 'email', autocomplete: 'email' },
      {
        id: 'password',
        label: 'Contraseña',
        type: 'password',
        autocomplete: 'new-password',
        hint: 'Mínimo 6 caracteres.',
      },
      { id: 'confirm', label: 'Confirmar contraseña', type: 'password', autocomplete: 'new-password' },
    ],
    submit: 'Crear cuenta',
    footer: '¿Ya tienes cuenta? <a href="/login">Inicia sesión</a>',
  })

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    let valid = checkRequired(form, ['name', 'email', 'password', 'confirm'])
    const { password, confirm } = form.elements
    if (password.value && password.value.length < 6) {
      valid = setError(form, 'password', 'La contraseña debe tener al menos 6 caracteres.') && valid
    }
    if (confirm.value && confirm.value !== password.value) {
      valid = setError(form, 'confirm', 'Las contraseñas no coinciden.') && valid
    }
    if (!valid) return focusFirstError(form)
    signIn({ name: form.elements.name.value.trim(), email: form.elements.email.value.trim() })
    navigate('/', { replace: true })
  })
}
