// Páginas /login y /registro (sección 8): tarjeta centrada con el formulario.
// Usan la autenticación real de Supabase (src/api/auth.js).

import { auth } from '../api/auth.js'
import { safeRedirect } from '../router.js'
import '../styles/auth.css'

// Iconos de los campos (SVG propios, trazo de 2 px, decorativos).
const svg = (body) =>
  `<svg class="field__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
const ICONS = {
  username: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  email: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
  password: svg('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
}
// Marca de un requisito (longitud): círculo vacío mientras falta y ✓ cuando se cumple.
const CHECK =
  '<svg class="field__check" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m5 8.2 2 2 4-4.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const EYE = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'

function field({ id, label, type = 'text', autocomplete, hint = '', minlength, maxlength }) {
  const limits = `${minlength ? ` minlength="${minlength}"` : ''}${maxlength ? ` maxlength="${maxlength}"` : ''}`
  // Las contraseñas llevan un botón para mostrarlas u ocultarlas.
  const reveal =
    type === 'password'
      ? `<button type="button" class="field__reveal" data-reveal="${id}" aria-controls="${id}" aria-pressed="false" aria-label="Mostrar contraseña">${svg(EYE)}</button>`
      : ''
  return `
    <div class="field">
      <label class="field__label" for="${id}">${label}</label>
      <div class="field__control${reveal ? ' field__control--reveal' : ''}">
        ${ICONS[id] ?? ''}
        <input class="input" id="${id}" name="${id}" type="${type}" autocomplete="${autocomplete}"
          required${limits} aria-describedby="${id}-error${hint ? ` ${id}-hint` : ''}" />
        ${reveal}
      </div>
      ${hint ? `<span class="field__hint" id="${id}-hint"${minlength ? ` data-min="${minlength}"` : ''}${maxlength ? ` data-max="${maxlength}"` : ''}>${minlength ? CHECK : ''}${hint}</span>` : ''}
      <span class="field__error" id="${id}-error"></span>
    </div>`
}

function authPage(outlet, { title, lead, fields, submit, footer }) {
  outlet.innerHTML = `
    <section class="auth">
      <div class="auth__backdrop" aria-hidden="true"></div>
      <form class="auth__card" novalidate>
        <header class="auth__head">
          <img class="auth__logo" src="/favicon.svg" alt="" width="64" height="64" />
          <p class="auth__wordmark" aria-hidden="true">NUMWARS</p>
          <h1 class="auth__title">${title}</h1>
          <p class="auth__lead">${lead}</p>
        </header>
        <p class="auth__alert" role="alert" data-form-error hidden></p>
        <fieldset class="auth__fields">
          <legend class="visually-hidden">${title}</legend>
          ${fields.map(field).join('')}
          <button type="submit" class="btn btn--primary btn--block auth__submit" data-submit>${submit}</button>
        </fieldset>
        <p class="auth__footer">${footer}</p>
      </form>
    </section>`
  const form = outlet.querySelector('form')
  // Mostrar u ocultar la contraseña (solo cambia el tipo del campo; no toca los datos).
  for (const button of form.querySelectorAll('[data-reveal]')) {
    button.addEventListener('click', () => {
      const input = form.elements[button.dataset.reveal]
      const show = input.type === 'password'
      input.type = show ? 'text' : 'password'
      button.setAttribute('aria-pressed', String(show))
      button.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña')
    })
  }
  // Requisitos de longitud en verde cuando se cumplen, mientras se escribe. Solo es una ayuda
  // visual: la validación del envío no cambia (checkRequired, mensajes y Supabase Auth).
  for (const hint of form.querySelectorAll('.field__hint[data-min]')) {
    const input = form.elements[hint.id.replace(/-hint$/, '')]
    const min = Number(hint.dataset.min)
    const max = Number(hint.dataset.max) || Infinity
    input.addEventListener('input', () => {
      const length = input.name === 'password' ? input.value.length : input.value.trim().length
      hint.dataset.state = !input.value ? '' : length >= min && length <= max ? 'ok' : 'pending'
    })
  }
  form.addEventListener('reset', () => {
    for (const hint of form.querySelectorAll('.field__hint[data-state]')) hint.dataset.state = ''
  })
  return form
}

// Marca o limpia el error de un campo (error asociado con aria-describedby).
function setError(form, name, message) {
  const input = form.elements[name]
  input.setAttribute('aria-invalid', message ? 'true' : 'false')
  form.querySelector(`#${name}-error`).textContent = message
  return !message
}

// Error general del formulario (sin campo concreto: red, servidor...).
function setFormError(form, message) {
  const alert = form.querySelector('[data-form-error]')
  alert.textContent = message
  alert.hidden = !message
}

function clearErrors(form, names) {
  for (const name of names) setError(form, name, '')
  setFormError(form, '')
}

// Validación de interfaz; la definitiva la hace Supabase Auth.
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

// Estado de carga: bloquea el formulario y cambia el texto del botón.
function setLoading(form, loading, text) {
  const fieldset = form.querySelector('fieldset')
  const button = form.querySelector('[data-submit]')
  fieldset.disabled = loading
  form.setAttribute('aria-busy', String(loading))
  if (loading) {
    button.dataset.label = button.textContent
    button.textContent = text
  } else {
    button.textContent = button.dataset.label
  }
}

// Muestra el error de la API junto a su campo o, si no tiene campo, arriba del formulario.
function showApiError(form, error) {
  if (error.field && form.elements[error.field]) {
    setError(form, error.field, error.message)
    focusFirstError(form)
  } else {
    setFormError(form, error.message)
  }
}

export function mountLogin(outlet, { query, navigate }) {
  const names = ['email', 'password']
  const form = authPage(outlet, {
    title: 'Inicia sesión',
    lead: 'Entra para jugar partidas en línea y subir en el ranking.',
    fields: [
      { id: 'email', label: 'Correo', type: 'email', autocomplete: 'email' },
      { id: 'password', label: 'Contraseña', type: 'password', autocomplete: 'current-password' },
    ],
    submit: 'Entrar',
    footer: '¿No tienes cuenta? <a href="/registro">Crear una cuenta</a>',
  })

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    clearErrors(form, names)
    if (!checkRequired(form, names)) return focusFirstError(form)

    setLoading(form, true, 'Entrando…')
    try {
      await auth.signIn({ email: form.elements.email.value, password: form.elements.password.value })
      // Al cambiar la sesión el router ya redirige; esto cubre el caso de que no lo haga.
      navigate(safeRedirect(query.redirect), { replace: true })
    } catch (error) {
      setLoading(form, false)
      showApiError(form, error)
    }
  })
}

export function mountRegister(outlet, { navigate }) {
  const names = ['username', 'email', 'password']
  const form = authPage(outlet, {
    title: 'Crear cuenta',
    lead: 'Crea tu cuenta para jugar en línea y aparecer en el ranking.',
    fields: [
      {
        id: 'username',
        label: 'Nombre',
        autocomplete: 'nickname',
        hint: 'Entre 3 y 20 caracteres. Es el nombre que verán los demás.',
        minlength: 3,
        maxlength: 20,
      },
      { id: 'email', label: 'Correo', type: 'email', autocomplete: 'email' },
      {
        id: 'password',
        label: 'Contraseña',
        type: 'password',
        autocomplete: 'new-password',
        hint: 'Mínimo 6 caracteres.',
        minlength: 6,
      },
    ],
    submit: 'Crear cuenta',
    footer: '¿Ya tienes cuenta? <a href="/login">Inicia sesión</a>',
  })

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    clearErrors(form, names)
    let valid = checkRequired(form, names)
    const { username, password } = form.elements
    const name = username.value.trim()
    if (name && (name.length < 3 || name.length > 20)) {
      valid = setError(form, 'username', 'El nombre debe tener entre 3 y 20 caracteres.') && valid
    }
    if (password.value && password.value.length < 6) {
      valid = setError(form, 'password', 'La contraseña debe tener al menos 6 caracteres.') && valid
    }
    if (!valid) return focusFirstError(form)

    setLoading(form, true, 'Creando cuenta…')
    try {
      const { needsConfirmation } = await auth.signUp({
        username: name,
        email: form.elements.email.value,
        password: password.value,
      })
      if (needsConfirmation) {
        setLoading(form, false)
        form.reset()
        setFormError(form, 'Te hemos enviado un correo: confirma la cuenta y después inicia sesión.')
        form.querySelector('[data-form-error]').dataset.kind = 'success'
        return
      }
      navigate('/', { replace: true })
    } catch (error) {
      setLoading(form, false)
      showApiError(form, error)
    }
  })
}
