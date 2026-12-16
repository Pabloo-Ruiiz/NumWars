// Páginas /login y /registro (sección 8): tarjeta centrada con el formulario.
// Usan la autenticación real de Supabase (src/api/auth.js).

import { auth } from '../api/auth.js'
import { safeRedirect } from '../router.js'
import '../styles/pages.css'

function field({ id, label, type = 'text', autocomplete, hint = '', minlength, maxlength }) {
  const limits = `${minlength ? ` minlength="${minlength}"` : ''}${maxlength ? ` maxlength="${maxlength}"` : ''}`
  return `
    <div class="field">
      <label class="field__label" for="${id}">${label}</label>
      <input class="input" id="${id}" name="${id}" type="${type}" autocomplete="${autocomplete}"
        required${limits} aria-describedby="${id}-error${hint ? ` ${id}-hint` : ''}" />
      ${hint ? `<span class="field__hint" id="${id}-hint">${hint}</span>` : ''}
      <span class="field__error" id="${id}-error"></span>
    </div>`
}

function authPage(outlet, { title, fields, submit, footer }) {
  outlet.innerHTML = `
    <section class="auth">
      <form class="card auth__card" novalidate>
        <p class="brand auth__brand" aria-hidden="true"><img class="brand__logo" src="/favicon.svg" alt="" width="48" height="48" />NUMWARS</p>
        <h1 class="auth__title">${title}</h1>
        <p class="auth__alert" role="alert" data-form-error hidden></p>
        <fieldset class="auth__fields">
          <legend class="visually-hidden">${title}</legend>
          ${fields.map(field).join('')}
          <button type="submit" class="btn btn--primary btn--block" data-submit>${submit}</button>
        </fieldset>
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
