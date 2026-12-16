# src/views

Páginas de la aplicación. Cada vista exporta una función `mountX(outlet, { params, query, navigate })` que pinta la página en `outlet` y puede devolver una función para desmontarla.

| Ruta | Vista | Acceso |
|---|---|---|
| `/` | `lobby.js` (crear partida, salas en espera, resumen del ranking) | con sesión |
| `/login` | `auth.js` → `mountLogin` | solo sin sesión |
| `/registro` | `auth.js` → `mountRegister` | solo sin sesión |
| `/ranking` | `ranking.js` | pública |
| `/partida/:id` | `game.js` | con sesión |
| `/entrenamiento` | `training.js` (partida local contra rivales estáticos) | pública |
| otra | `notFound.js` (404) | pública |

`menu.js` es el menú superior común, `tabs.js` las pestañas accesibles y `dom.js` utilidades (escapar HTML).

Las rutas se definen en `src/main.js` y las gestiona `src/router.js`. La sesión es la de Supabase Auth (`src/api/auth.js`).

Usan `src/game/` y `src/api/`, pero no contienen lógica del juego. No se testean.
