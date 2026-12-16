# src/api

Comunicación con Supabase **sin el SDK**: `fetch` para REST y Auth, y WebSocket a mano para Realtime.

- Las claves se leen de `import.meta.env` (`.env.local`), nunca se suben a GitHub.
- Cobertura obligatoria del 100% con mocks de `fetch` y WebSocket (tests en `tests/api/`).

## Módulos

- `config.js`: lee `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY`.
- `http.js`: `request` sobre `fetch` (cabeceras, errores `ApiError`, hora del servidor).
- `auth.js`: sesión de Supabase Auth (`/auth/v1`) guardada en `localStorage`.
- `rest.js`: tablas con PostgREST (`/rest/v1`): `select`, `insert`, `update`, `remove` y `rpc`, filtros (`eq`, `gte`, `inList`...) y errores de Postgres traducidos.
