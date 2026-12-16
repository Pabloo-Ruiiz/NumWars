# Análisis del enunciado

> Basado en [enunciat.md](enunciat.md). Este documento explica **qué hay que hacer y por qué**, y lo convierte en una lista de tareas.
>
> **Nota:** este análisis se escribió antes de la propuesta del juego y describe lo que pide el enunciado (2 jugadores). El diseño definitivo, que añade un modo de 4 jugadores como ampliación y sustituye el borrador de base de datos de la sección 4, está en [NumWars - Proposta i Disseny.md](NumWars%20-%20Proposta%20i%20Disseny.md).

## 1. Qué se pide, en una frase

Un juego web **multijugador en tiempo real para 2 jugadores**, con un **tablero de números** inspirado en 2048 / ExponenTile pero **con reglas propias**, hecho en **JavaScript Vanilla**, con **Supabase** como backend (sin su SDK), **tests con Vitest**, desplegado en **Vercel** con un pipeline **CI/CD** que bloquea el despliegue si fallan los tests.

## 2. Por qué cada requisito (qué evalúa el profesor)

| Requisito | Por qué está ahí | Qué implica en la práctica |
|---|---|---|
| JavaScript Vanilla, sin frameworks | Demostrar que dominas el DOM, eventos, módulos ES y el *routing* sin que lo haga React/Vue | Router propio (hash o History API), componentes como funciones que generan DOM |
| Supabase **sin SDK** | Que entiendas HTTP, REST, autenticación con tokens y WebSockets "a mano" | Cliente propio con `fetch` para Auth (`/auth/v1`) y datos (`/rest/v1`), y `WebSocket` para Realtime (`/realtime/v1/websocket`, protocolo Phoenix: `phx_join`, `heartbeat`, `broadcast`…) |
| Claves fuera de GitHub | Buenas prácticas de seguridad | `.env.local` con `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`; en Vercel, variables de entorno del proyecto |
| Estructura de datos del tablero rápida y modificable parcialmente | Es "la parte más importante": en tiempo real no puedes reenviar el tablero entero en cada movimiento | Representación plana (array 1D de tamaño `N*N`, índice `fila*N+col`) y **mensajes de cambio parciales** (`{i, valor}`) en lugar del tablero completo |
| Reglas validadas en el cliente | Simplificar (no hay que programar backend), aunque el enunciado avisa de que sería más seguro en el servidor | Toda la lógica en funciones puras en el cliente; conviene mencionarlo en el README como limitación conocida |
| Reglas inventadas | Creatividad y diseño de juego | No copiar "deslizar y fusionar iguales" de 2048 tal cual; hay que definir y documentar reglas propias |
| Sin turnos, tiempo real | Es la gracia de los juegos .io: gana el más rápido | Gestión de conflictos (dos jugadores tocando la misma casilla a la vez) y sincronización por Realtime |
| Lógica 100 % testeada | Calidad de código y diseño testable | Separar lógica pura del DOM; `vitest --coverage` con umbral del 100 % en `src/game/` |
| Comunicación con el servidor testeada | Que el cliente REST/WS sea fiable | Tests con `fetch` y `WebSocket` simulados (`vi.fn`, `vi.stubGlobal`) |
| CI/CD | Automatización profesional | GitHub Actions: `npm ci` → `npm test` → solo si pasa, despliegue a Vercel (o Vercel con *Ignored Build Step* / build command que ejecute los tests) |
| README con BD, reglas y tests | Documentación técnica | Tres secciones obligatorias en el `README.md` |
| Demo en clase con muchos usuarios | Que funcione de verdad bajo carga | **Nota mínima 7** si funciona bien en directo con muchos usuarios: priorizar estabilidad sobre extras |
| Explicar cualquier parte del código | Que el código sea tuyo y lo entiendas | Código simple y comentado donde haga falta; evitar copiar sin entender |

## 3. Páginas obligatorias

1. **Login** y **Registro** (Supabase Auth vía REST).
2. **Página principal**: ranking de jugadores + lista de partidas esperando rival (con botón para unirse y para crear partida).
3. **Página del juego**: tablero, puntuaciones de los 2 jugadores, estado de la partida.
4. **Menú / navegación** y **rutas** entre todas ellas (con protección de rutas si no hay sesión).

## 4. Propuesta de arquitectura

```
src/
  game/          ← lógica pura (tablero, movimientos, reglas, puntuación) → 100 % cobertura
  api/           ← cliente Supabase hecho a mano
    http.js      ← fetch genérico con cabeceras apikey/Authorization
    auth.js      ← signUp, signIn, signOut, refresh
    db.js        ← CRUD de partidas, perfiles, ranking (REST)
    realtime.js  ← WebSocket Realtime (join, broadcast, heartbeat, reconexión)
  views/         ← páginas (login, registro, home, juego) → sin tests
  router.js      ← router SPA
  main.js
tests/           ← tests de game/ y api/
```

### Base de datos (borrador)

- `profiles` (`id` = `auth.users.id`, `username`, `wins`, `points`…) → para el ranking.
- `games` (`id`, `player1`, `player2`, `status`: `waiting | playing | finished`, `board` en JSON o array de enteros, `score1`, `score2`, `winner`, `created_at`).
- Opcional: `moves` (historial de movimientos) si se quiere reproducir partidas.
- Políticas **RLS** para que cada usuario solo modifique sus propias partidas.

### Tiempo real

- Canal Realtime por partida (`game:<id>`).
- Cada movimiento se envía como **broadcast** con solo las casillas que cambian, y se aplica en ambos clientes con la misma función pura.
- El estado se persiste en `games` periódicamente o al final, no en cada movimiento (rendimiento).

## 5. Decisiones que tienes que tomar tú

- **Reglas del juego**: competitivo o cooperativo, tamaño del tablero, cómo se generan números, cómo se puntúa, cuándo termina la partida (tiempo límite, objetivo de puntos…), qué pasa si los dos jugadores tocan la misma casilla.
- ¿Tablero compartido por los dos jugadores o un tablero cada uno con interacción entre ellos?
- Cómo se resuelven conflictos de concurrencia (p. ej. gana el primer mensaje que llega, con marca de tiempo).

## 6. Lista de tareas

- [ ] Diseñar y escribir las reglas del juego.
- [ ] Instalar Vitest + `@vitest/coverage-v8` y añadir scripts `test` y `coverage`.
- [ ] Implementar `src/game/` con tests (100 %).
- [ ] Crear el proyecto Supabase: tablas, RLS, Realtime.
- [ ] Implementar `src/api/` (Auth, REST, Realtime) con tests mockeados.
- [ ] Router y vistas: login, registro, home (ranking + partidas en espera), juego.
- [ ] CI/CD: GitHub Actions + Vercel, despliegue condicionado a los tests.
- [ ] README: estructura de BD, reglas, cómo se ha testeado.
- [ ] Probar con muchos usuarios a la vez antes de la demo.
- [ ] Entrega: enlace al repo, enlace a Vercel, captura de tests en verde y captura del coverage.
