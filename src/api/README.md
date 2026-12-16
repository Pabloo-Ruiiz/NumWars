# src/api

Comunicación con Supabase **sin el SDK**: `fetch` para REST y Auth, y WebSocket a mano para Realtime.

- Las claves se leen de `import.meta.env` (`.env.local`), nunca se suben a GitHub.
- Cobertura obligatoria del 100% con mocks de `fetch` y WebSocket (tests en `tests/api/`).
