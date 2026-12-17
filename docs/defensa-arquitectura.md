# NumWars: arquitectura y organización del código

**Documento de apoyo para la defensa del proyecto (DWEC, 2º DAW)**

- **Web en producción:** https://numwars.vercel.app
- **Repositorio:** https://github.com/Pabloo-Ruiiz/NumWars
- **Stack:** JavaScript Vanilla + Vite · Supabase (Postgres, Auth, Realtime) **sin SDK** · Vitest · GitHub Actions · Vercel

## 1. Qué es NumWars

NumWars es un juego multijugador **en tiempo real y sin turnos** sobre un tablero de números. Cada jugador empieza en una esquina con 10 de energía y se expande hacia las casillas vecinas. Puede conquistarlas, desgastarlas o reforzar las suyas. Las casillas propias se recargan solas (+1 cada 3 s, máximo 15). Gana quien tenga más puntos al acabar el tiempo o quien se quede solo en el tablero.

| Modo | Jugadores | Tablero | Duración | Origen |
|---|---|---|---|---|
| Duelo (`duel`) | 2 | 7 × 7 | 90 s | Lo que pide el enunciado |
| Todos contra todos (`ffa`) | 4 | 9 × 9 | 120 s | Ampliación |
| Entrenamiento | 1 + bots | 7 × 7 o 9 × 9 | — | Local, sin servidor |

Además hay **casillas generadoras ⚡**, que recargan 2 por tick en vez de 1.

### Restricciones del enunciado y cómo se cumplen

| Restricción | Cómo se cumple |
|---|---|
| JavaScript Vanilla, sin frameworks | Vite solo como empaquetador. El router y las vistas están hechos a mano, sin React ni Vue. |
| Supabase **sin** `@supabase/supabase-js` | `fetch` para Auth (`/auth/v1`) y REST (`/rest/v1`), y un `WebSocket` propio con el protocolo Phoenix para Realtime |
| Las claves no se suben a GitHub | Van en `.env.local` (ignorado por `*.local`). En producción, en las variables de entorno de Vercel. |
| Lógica del juego con 100% de cobertura | `src/game/`: 100% en sentencias, ramas, funciones y líneas. Lo exige un umbral en `vite.config.js`. |
| Comunicación con el servidor testeada | `src/api/`: también al 100%, con `fetch` y WebSocket simulados |
| No desplegar si los tests fallan | El build de Vercel es `npm run coverage && vite build` |
| Reglas propias, validadas en el cliente | `src/game/moves.js` |
| Estructura del tablero rápida y con cambios parciales | Array plano + funciones puras que devuelven solo las casillas que cambian (sección 4) |

## 2. Visión general de la arquitectura

El proyecto se organiza en **tres capas** con una regla de dependencias clara: **las vistas usan el juego y la API, pero el juego no conoce ni la API ni el DOM**.

```text
                ┌──────────────────────────────────────────────┐
  Navegador     │  main.js  +  router.js   (SPA, History API)  │
                └──────────────────────┬───────────────────────┘
                                       │ monta la vista de cada ruta
                ┌──────────────────────▼───────────────────────┐
  Interfaz      │  src/views/   lobby · game · training · ...  │   sin tests
                │  (DOM, eventos, animaciones; sin reglas)     │
                └───────────┬──────────────────────┬───────────┘
                            │                      │
             ┌──────────────▼─────────┐  ┌─────────▼─────────────────┐
  Lógica     │  src/game/             │  │  src/api/                 │
             │  board · energy ·      │<─┤  config · http · auth ·   │
             │  moves · score ·       │  │  rest · games ·           │
             │  sync · bot            │  │  realtime · clock         │
             │  FUNCIONES PURAS       │  │  fetch + WebSocket        │
             │  tests: 100 %          │  │  tests: 100 % (mocks)     │
             └────────────────────────┘  └─────────────┬─────────────┘
                                                       │ HTTPS / WSS
                                         ┌─────────────▼─────────────┐
  Servidor                               │  Supabase                 │
                                         │  Auth · PostgREST ·       │
                                         │  Realtime · Postgres+RLS  │
                                         └───────────────────────────┘
```

**Por qué así:**

- **`src/game/` es puro.** No usa ni el DOM, ni la red, ni `Date.now()`, ni `Math.random()` directamente: el tiempo y el azar se reciben como parámetros. Por eso se puede testear al 100% con datos de entrada y salida. Además, la misma lógica sirve para la partida en línea y para el entrenamiento local.
- **`src/api/` encapsula Supabase.** Ninguna vista escribe una URL de Supabase ni una cabecera. Si mañana cambiara el backend, solo cambiaría esta carpeta.
- **`src/views/` no tiene reglas.** Solo decide qué pintar y llama a `game` y `api`. Como el enunciado no exige testear la interfaz, toda la lógica que vale la pena testear se ha sacado de aquí.

## 3. Estructura de carpetas

```text
NumWars/
├─ index.html              punto de entrada (un solo <div id="app">)
├─ vite.config.js          Vite + Vitest: qué se testea y umbral del 100 %
├─ vercel.json             build con tests, carpeta dist y rewrite de la SPA
├─ .env.example            plantilla de variables (valores reales en .env.local)
├─ .husky/pre-push         ejecuta los tests antes de cada git push
├─ .github/workflows/ci.yml   GitHub Actions: tests en cada push y pull request
├─ supabase/schema.sql     esquema completo: tablas, RLS, vista ranking, Realtime
├─ src/
│  ├─ main.js              define las rutas y arranca la aplicación
│  ├─ router.js            router SPA propio (History API)
│  ├─ game/                lógica pura del juego
│  │  ├─ board.js          modos, estructura del tablero, tablero inicial simétrico
│  │  ├─ energy.js         ticks y recarga de energía (cálculo perezoso)
│  │  ├─ moves.js          validación y ejecución de movimientos (reglas)
│  │  ├─ score.js          puntos, clasificación y final de partida
│  │  ├─ sync.js           estado optimista, versiones y desfase del reloj
│  │  └─ bot.js            rival de nivel medio para el entrenamiento
│  ├─ api/                 comunicación con Supabase sin SDK
│  │  ├─ config.js         lee y valida VITE_SUPABASE_URL y VITE_SUPABASE_KEY
│  │  ├─ http.js           request() sobre fetch: cabeceras, errores, hora del servidor
│  │  ├─ auth.js           registro, login, sesión y renovación del token
│  │  ├─ rest.js           cliente de PostgREST: select, insert, update, rpc y filtros
│  │  ├─ games.js          salas, asientos, tablero, movimientos y ranking
│  │  ├─ realtime.js       WebSocket de Supabase Realtime (protocolo Phoenix) a mano
│  │  └─ clock.js          mide el desfase entre el reloj local y el del servidor
│  ├─ views/               páginas y componentes de la interfaz
│  │  ├─ auth.js           /login y /registro
│  │  ├─ lobby.js          / : crear salas, salas en espera, ranking resumido
│  │  ├─ ranking.js        /ranking, una pestaña por modo
│  │  ├─ game.js           /partida/:id, la partida en línea
│  │  ├─ training.js       /entrenamiento, partida local contra bots
│  │  ├─ arena.js, boardGrid.js   piezas compartidas por game y training
│  │  └─ menu.js, tabs.js, dom.js, notFound.js
│  └─ styles/              CSS con tokens (variables) y una hoja por página
├─ tests/
│  ├─ game/                un archivo de test por módulo de src/game
│  ├─ api/                 un archivo de test por módulo de src/api
│  └─ router.test.js
└─ docs/                   enunciado, propuesta de diseño, guía y este documento
```

Los tests siguen **la misma estructura que `src/`**: `src/game/moves.js` se testea en `tests/game/moves.test.js`, y así con todos los módulos.

## 4. Capa del juego (`src/game/`)

### 4.1 La estructura de datos del tablero

El enunciado pide que esta sea **la parte clave**: rápida y con modificaciones parciales en tiempo real.

```js
board = {
  mode: 'duel',          // o 'ffa'
  size: 7,               // 7 o 9
  cells: [               // ARRAY PLANO de size × size casillas
    { owner: 'blue', energy: 10, lastTick: 0, version: 0 },   // índice 0 = (0,0)
    { owner: 'neutral', energy: 3, lastTick: 0, version: 0 }, // índice 1 = (0,1)
    ...
  ],
}
// índice = fila × size + columna
```

**Decisiones:**

- **Array plano en vez de matriz.** El acceso es O(1) con `toIndex(board, row, col)`. Además, una casilla del cliente tiene exactamente los mismos campos que una fila de la tabla `cells`, así que convertir entre los dos es directo.
- **Inmutabilidad.** `setCell` y `applyChanges` no modifican el tablero: devuelven uno nuevo y comparten las casillas que no cambian. Así se puede comparar el antes y el después (para las animaciones) y deshacer un movimiento optimista sin copias manuales.
- **Cambios parciales.** Las funciones de reglas no devuelven un tablero entero, sino **la lista de casillas que cambian**: `[{ row, col, cell }]`. Un movimiento cambia exactamente 2 casillas, y esa lista es justo lo que se envía al servidor (2 `PATCH`) y lo que llega a los rivales por Realtime (2 eventos).
- **Independiente del modo.** Ninguna función supone 7 × 7 ni 2 jugadores. Leen `getModeConfig(mode)`: tamaño, esquinas, colores, generadores y duración.

### 4.2 Módulos

| Módulo | Responsabilidad | Funciones principales |
|---|---|---|
| `board.js` | Constantes, configuración de los modos, acceso a casillas, tablero inicial | `getModeConfig`, `toIndex`, `getCell`, `setCell`, `applyChanges`, `createBoard(mode, rng)`, `mulberry32` |
| `energy.js` | Tiempo de juego y recarga | `currentTick(now, startsAt, endsAt)`, `effectiveEnergy`, `cellEnergy`, `materializeCell` |
| `moves.js` | Las reglas: qué movimientos son legales y qué producen | `isAdjacent`, `validateMove`, `attackCell`, `transferEnergy`, `playMove` |
| `score.js` | Puntos y final de la partida | `calculateScore`, `rankPlayers`, `determineWinner` |
| `sync.js` | Sincronización con el servidor, sin red: estado oficial + movimientos pendientes | `applyOptimistic`, `sendableMoves`, `confirmMove`, `rejectMove`, `applyRemoteChange`, `medianOffset` |
| `bot.js` | Rival del entrenamiento | `evaluateBoard`, `legalMoves`, `chooseBotMove` |

Dependencias internas: `board` ← `energy` ← `moves` / `score` ← `bot`. `sync` solo depende de `board`.

### 4.3 La energía se calcula, no se guarda cada 3 segundos

Escribir la recarga de todas las casillas cada 3 s en la base de datos sería muy caro: 49 u 81 filas por tick y por partida. En lugar de eso:

- cada casilla guarda su `energy` y el tick de su último cambio (`lastTick`);
- la energía real se calcula con el reloj común: `min(15, energy + ritmo × (tickActual − lastTick))`, donde el ritmo es 1, o 2 en un generador;
- antes de aplicar un movimiento, `materializeCell` fija la energía de las dos casillas en el tick actual.

Todos los clientes usan el mismo `starts_at` y el mismo reloj corregido (sección 5.3), así que calculan la misma energía sin comunicarse.

### 4.4 Un movimiento, de principio a fin (en puro)

```js
const result = playMove(board, 'blue', { row: 0, col: 0 }, { row: 0, col: 1 }, clock)
// result = { ok: true, type: 'conquer', changes: [
//   { row: 0, col: 0, cell: { owner: 'blue', energy: 1, lastTick: 4, version: 0 } },
//   { row: 0, col: 1, cell: { owner: 'blue', energy: 6, lastTick: 4, version: 0 } } ] }
// o bien  { ok: false, code: 'NOT_OWNER', reason: 'Solo puedes mover energía desde una casilla tuya.' }
```

`playMove` valida (`validateMove`) y después decide entre **refuerzo** (`transferEnergy`), **conquista** o **desgaste** (`attackCell`). No toca el tablero: devuelve los cambios.

### 4.5 Azar y tiempo inyectados

- **Tablero inicial:** `createBoard(mode, rng)` recibe el generador aleatorio. En los tests se pasa `mulberry32(semilla)`, así que la misma semilla da siempre el mismo tablero y se puede comprobar la simetría.
- **Tiempo:** todas las funciones reciben `clock = { now, startsAt, endsAt }` en vez de leer `Date.now()`. Un test puede situarse en el segundo 0, en el 89 o después del final sin esperar.

## 5. Capa de comunicación (`src/api/`)

### 5.1 Capas dentro de la API

```text
   games.js ──────┐            realtime.js (WebSocket)
   clock.js ──────┤                 │
                  ▼                 │
               rest.js   auth.js    │
                  │   ╲    │        │
                  ▼    ╲   ▼        ▼
                    http.js ──► config.js  (VITE_SUPABASE_URL / KEY)
                       │
                     fetch
```

| Módulo | Qué hace |
|---|---|
| `config.js` | Lee `import.meta.env`, comprueba que las variables existen, que la URL es `https` (salvo `localhost`) y nunca muestra la clave en un mensaje de error. |
| `http.js` | `request()`: única función que llama a `fetch`. Añade `apikey` y `Authorization`, interpreta JSON o respuesta vacía, convierte los errores HTTP en `ApiError` y lee la hora del servidor de la cabecera `Date`. |
| `auth.js` | Registro, login y logout contra `/auth/v1`. Guarda la sesión en `localStorage`, renueva el token antes de que caduque y avisa a la aplicación cuando cambia la sesión (`onChange`). |
| `rest.js` | Cliente de PostgREST: `select`, `insert`, `update`, `remove` y `rpc`, con filtros (`eq`, `gte`, `isNull`, `inList`…), y traduce los errores de Postgres (duplicado, permisos, restricciones) a mensajes. |
| `games.js` | Operaciones con significado para el juego: `createGame`, `joinGame`, `leaveGame`, `getCells`, `applyMove`, `markEliminated`, `finishGame`, `getRanking`… Convierte filas de la base de datos en objetos del juego (`toGame`, `toCellChange`). |
| `realtime.js` | Conexión WebSocket con Supabase Realtime programada a mano: `phx_join`, heartbeat cada 25 s, reconexión con espera creciente (1, 2, 5, 10 s), nueva suscripción al reconectar y cambio de token. Entrega los cambios de `cells` de una partida. |
| `clock.js` | Mide el desfase con el servidor: 3 peticiones, lee `Date` y se queda con la mediana. |

### 5.2 Inyección de dependencias para poder testear

Cada cliente se crea con una **función fábrica** que recibe sus dependencias, con un valor por defecto para la aplicación real:

```js
export function createGamesClient({ rest = defaultRest, getUserId = ..., rng = Math.random,
                                    now = () => Date.now() } = {}) { ... }
export const games = createGamesClient()      // instancia que usan las vistas
```

La aplicación usa `games`, `auth`, `rest` y `realtime` tal cual. Los tests crean su propia instancia con dobles: un `fetch` que devuelve respuestas preparadas, un `FakeWebSocket`, un `localStorage` en memoria y relojes falsos. **Nunca se llama a Supabase de verdad en los tests.**

### 5.3 Puntos delicados resueltos en la API

- **Reloj común.** Cada navegador tiene su propia hora. `clock.js` calcula el desfase con el servidor y todos los cálculos de ticks, cuenta atrás y final usan `serverNow(offset)`.
- **Concurrencia en los asientos.** La restricción única `(game_id, seat)` impide que dos jugadores cojan el mismo asiento. Si `insert` falla por duplicado, `joinGame` prueba el siguiente asiento libre.
- **Acciones que solo deben pasar una vez.** El inicio de la partida (`PATCH … status=eq.waiting`), el cierre (`status=eq.playing`) y las eliminaciones (`eliminated_at=is.null`) llevan el estado anterior como filtro. Si dos clientes lo intentan a la vez, solo uno lo consigue.
- **Movimientos con control de versión** (`applyMove`): cada `PATCH` lleva `version=eq.N`. Si otro jugador ha cambiado la casilla antes, no se actualiza ninguna fila: hay **conflicto**. El cliente deshace la casilla que sí se había escrito y avisa.

## 6. Capa de interfaz (`src/views/`, `router.js`, `main.js`)

### 6.1 Arranque y router

- `main.js` pinta la estructura (enlace «saltar al contenido», cabecera y `<main>`), define la **tabla de rutas** y arranca el router cuando se ha comprobado la sesión.
- `router.js` es un **router propio con la History API**: `pushState`, `popstate` e interceptación de los clics en enlaces internos. Cada ruta tiene un `access`:
  - `private`: sin sesión, redirige a `/login?redirect=…`;
  - `guest`: con sesión, `/login` y `/registro` redirigen al inicio;
  - pública.
- `safeRedirect` solo acepta rutas internas, para evitar redirecciones abiertas a otros dominios después del login.
- En Vercel, el `rewrite` de `vercel.json` sirve `index.html` en cualquier ruta. Así, recargar `/ranking` no da 404.

| Ruta | Vista | Acceso |
|---|---|---|
| `/login`, `/registro` | `auth.js` | Sin sesión |
| `/` | `lobby.js` | Con sesión |
| `/ranking` | `ranking.js` | Con sesión |
| `/partida/:id` | `game.js` | Con sesión |
| `/entrenamiento` | `training.js` | Pública |
| otra | `notFound.js` | Pública |

### 6.2 Contrato de las vistas

Cada vista es una función `mountX(outlet, { params, query, navigate })`. Pinta su HTML dentro de `outlet` y **devuelve una función de limpieza**. El router la llama al cambiar de página para parar temporizadores, cerrar suscripciones de Realtime y quitar escuchadores. Así no quedan WebSockets abiertos ni `setInterval` vivos al salir de una partida.

### 6.3 La vista de la partida (`game.js`)

Es la vista más compleja. Coordina las demás capas, pero no tiene reglas propias:

1. **Carga:** obtiene la partida y los jugadores y mide el desfase del reloj, todo en paralelo.
2. **Espera:** si la sala no está llena, consulta cada pocos segundos hasta que lo esté.
3. **Inicio:** descarga el tablero (`getCells`), crea el estado de sincronización (`createSync`) y se suscribe a Realtime.
4. **Bucle** (`setInterval`): cuenta atrás, reloj, recarga visual en cada tick, eliminaciones y comprobación del final con `determineWinner`.
5. **Clic en una casilla:** `playMove` → `applyOptimistic` → se pinta al instante → `pump()` envía a la API los movimientos que ya se pueden enviar.
6. **Final:** cierra la partida, guarda los resultados y muestra la clasificación encima del tablero.

`training.js` reutiliza las mismas reglas (`playMove`, `determineWinner`), el mismo tablero visual (`boardGrid.js`) y las mismas tarjetas (`arena.js`), pero sin servidor: los rivales son bots (`chooseBotMove`) que mueven cada 1,5 s.

### 6.4 Estilos y accesibilidad

- **CSS por capas:**
  - `tokens.css`: variables de colores de las facciones, tipografía y espaciado;
  - `base.css`, `layout.css` y `components.css`;
  - una hoja por página: `lobby.css`, `ranking.css`, `arena.css`…
- **Accesibilidad:**
  - la propiedad de cada casilla se indica con color, con una letra (B/V/T/R/N) y con texto para lectores de pantalla;
  - el tablero se maneja con el teclado (flechas, Enter, Esc);
  - los mensajes se anuncian en una región `aria-live`;
  - las animaciones se desactivan con `prefers-reduced-motion`.

## 7. Base de datos (Supabase)

```text
auth.users ─1:1─ profiles ─1:N─ games (host_id)
                    │              │
                    └──1:N── game_players ──N:1──┘   (una fila por jugador y partida)
                                   games ──1:N── cells   (una fila por casilla)
```

| Tabla | Para qué |
|---|---|
| `profiles` | Nombre de usuario. Lo crea un trigger al registrarse. |
| `games` | Una fila por partida: `mode`, `board_size`, `status` (`waiting` → `playing` → `finished`), `starts_at`, `ends_at` |
| `game_players` | Un jugador en una partida: asiento, color, eliminación y resultado final. Sirve igual para 2 que para 4 jugadores. |
| `cells` | **Una fila por casilla**: `owner`, `energy`, `last_tick`, `version` |
| `ranking` (vista) | Victorias, derrotas y empates por usuario y modo, calculados a partir de `game_players` |

**Por qué una fila por casilla, y no el tablero en un JSON:**

- Un movimiento escribe **solo 2 filas**.
- El control de concurrencia es **por casilla**: dos jugadores que mueven en zonas distintas no chocan nunca.
- Realtime envía solo las filas que cambian.
- Los `CHECK` validan cada valor: energía entre 1 y 15, coordenadas dentro del tablero y colores del modo.

**Seguridad:**

- RLS activado en todas las tablas; los usuarios sin sesión no ven nada.
- `GRANT UPDATE` por columna: por ejemplo, de `cells` solo se pueden cambiar `owner`, `energy`, `last_tick` y `version`.
- Políticas:
  - solo los jugadores de una partida ven y modifican su tablero, y solo mientras está en juego;
  - un resultado escrito ya no se puede cambiar.
- Las funciones auxiliares están en un esquema `private` que la API no expone.

## 8. Flujo completo de un movimiento en línea

```text
 Jugador A                          Supabase                 Jugador B
 ─────────                          ────────                 ─────────
 clic origen + clic destino
 playMove()  ── valida las reglas
 applyOptimistic() ── se pinta YA
 pump() → games.applyMove()
   PATCH …&version=eq.3  ──>  actualiza si version = 3
   PATCH …&version=eq.7  ──>  actualiza si version = 7
                              Realtime: 2 eventos ──>  applyRemoteChange()
 <── 200 con las filas guardadas                       si version = suya + 1,
 confirmMove() ── pasa a oficial                       se aplica y se pinta

 Si un PATCH no actualiza ninguna fila (otro jugador se adelantó):
 rejectMove() ── se deshace, se avisa y se recarga el estado oficial
```

Casos que se tienen en cuenta:

- **Dos movimientos rápidos sobre la misma casilla.** El segundo espera la versión que tendrá la casilla después del primero, y depende de él: no se envía hasta que el primero se confirma. Si el primero falla, el segundo se descarta.
- **Eventos repetidos o atrasados.** Si la versión recibida es igual o menor que la conocida, se ignora.
- **Saltos de versión o pérdida de conexión.** Se vuelve a descargar el tablero completo (`resync`).

## 9. Estrategia de tests

**442 tests en 14 archivos.** La cobertura de `src/game/` y `src/api/` es del **100%** en sentencias, ramas, funciones y líneas.

| Carpeta | Archivos (tests) | Cómo se testea |
|---|---|---|
| `tests/game/` | board (54), energy (22), moves (65), score (37), bot (23), sync (18) | Funciones puras: entrada → salida esperada. Tiempo y azar inyectados (`clock`, `mulberry32`). Se comprueba que el tablero original no se modifica. |
| `tests/api/` | http (25), config (11), auth (35), rest (39), games (56), realtime (36), clock (4) | Con dobles: `fetch` simulado (se comprueba la URL, el método, los filtros, las cabeceras y el cuerpo de cada petición), `FakeWebSocket`, `localStorage` en memoria y temporizadores falsos de Vitest |
| `tests/` | router (17) | Rutas con parámetros, rutas privadas y de invitado, redirecciones seguras |

**Ejemplos de lo que se comprueba:**

- **Reglas (`moves`):** conquista y desgaste con las fórmulas exactas, incluido el límite ataque = defensa; todos los errores de validación; el mismo comportamiento en el 9 × 9 con 4 jugadores.
- **Tablero inicial (`board`):** simetría de 180° en el duelo y de 90° en todos contra todos; la misma semilla da el mismo tablero.
- **Concurrencia (`games`):** conflicto de versión, deshacer y fallo al deshacer; dos jugadores que cogen el mismo asiento a la vez.
- **Tiempo real (`realtime`):** `phx_join` sin respuesta (tiempo de espera), heartbeat, reconexión con espera creciente y nueva suscripción.

```bash
npm test            # 442 tests
npm run coverage    # tests + informe de cobertura; falla si baja del 100 %
```

`vite.config.js` define los umbrales de cobertura (100 en las cuatro métricas) y limita la medición a `src/game/**` y `src/api/**`. La interfaz queda fuera, como permite el enunciado.

## 10. CI/CD: los tests deciden si se despliega

| Capa | Cuándo | Qué hace |
|---|---|---|
| Hook `pre-push` (husky) | Antes de cada `git push` | `npm run coverage`. Si falla, el push se cancela. |
| GitHub Actions (`ci.yml`) | Cada push y cada pull request | `npm ci` y `npm run coverage` en Ubuntu con Node 24 |
| Vercel (`vercel.json`) | Cada push a `main` | `npm run vercel-build` = `npm run coverage && vite build`. Si un test falla, no hay build y sigue publicada la versión anterior. |

Las variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY` de producción están en el panel de Vercel. La clave es la **publicable**, nunca la `service_role`.

## 11. Decisiones de diseño y limitaciones

| Decisión | Motivo | Alternativa descartada |
|---|---|---|
| Lógica pura separada del DOM | Testeable al 100% y reutilizable (en línea y entrenamiento) | Reglas dentro de las vistas: imposible de testear sin navegador |
| Array plano y cambios parciales | Acceso O(1); un movimiento = 2 casillas = 2 filas = 2 eventos | Tablero entero en cada actualización |
| Una fila por casilla con `version` | Concurrencia optimista por casilla | Un JSON del tablero: cualquier par de movimientos simultáneos chocaría |
| Recarga calculada (`last_tick`) | Ninguna escritura periódica en la base de datos | Un proceso que sume +1 a todas las casillas cada 3 s |
| Actualización optimista | El jugador ve su movimiento al instante, sin esperar al servidor | Esperar la respuesta: el juego se notaría lento |
| Fábricas con dependencias inyectadas | Tests sin red ni Supabase real | Mockear módulos enteros |

**Limitación conocida: las reglas se validan en el cliente**, como pide el enunciado:

- un jugador que se salte la interfaz podría enviar un `PATCH` con valores válidos pero ilegales según las reglas; RLS solo limita quién escribe y qué valores son posibles;
- un movimiento son 2 `PATCH` sin transacción; si la red se corta justo en medio, puede quedar aplicado a medias;
- **solución propuesta:** mover `applyMove` a una función de Postgres (`rpc`) o a una Edge Function, que aplique las reglas en una transacción con la hora del servidor.

## 12. Guion breve para la defensa

1. **Demo** (2 min): registro → crear sala de duelo → unirse con otra cuenta en otro navegador → jugar → resultado → ranking. Enseñar también el entrenamiento.
2. **Arquitectura** (sección 2): tres capas y la regla de dependencias.
3. **Estructura del tablero** (sección 4.1): array plano, inmutable, cambios parciales y energía calculada.
4. **Sin SDK** (sección 5): `http.js` → `rest.js` / `auth.js` → `games.js`, y `realtime.js` con el WebSocket.
5. **Tiempo real y concurrencia** (sección 8): optimista + versiones.
6. **Tests y CI/CD** (secciones 9 y 10): ejecutar `npm run coverage` y enseñar el 100%; enseñar que Vercel ejecuta los tests antes del build.
7. **Limitaciones** (sección 11) y cómo se resolverían.

### Preguntas probables

**¿Dónde están las reglas del juego?**
En `src/game/moves.js`: `validateMove` comprueba si un movimiento es legal y `playMove` lo ejecuta. La energía está en `energy.js` y la puntuación en `score.js`.

**¿Cómo os comunicáis con Supabase sin el SDK?**
`http.js` envuelve `fetch` y añade `apikey` y `Authorization: Bearer <token>`. `rest.js` construye las URL de PostgREST (por ejemplo, `/rest/v1/cells?game_id=eq.…&version=eq.3`). `realtime.js` abre `wss://…/realtime/v1/websocket` y habla el protocolo de canales de Phoenix.

**¿Qué pasa si dos jugadores atacan la misma casilla a la vez?**
Los dos `PATCH` llevan `version=eq.N`. Solo el primero encuentra esa versión; el segundo no actualiza ninguna fila. Ese cliente detecta el conflicto, deshace su movimiento y recarga el estado oficial.

**¿Por qué no se guarda la energía cada 3 segundos?**
Porque se puede calcular con `energy`, `last_tick` y el reloj común. Así no hace falta ninguna escritura periódica y todos los clientes obtienen el mismo valor.

**¿Cómo testeáis la comunicación sin servidor?**
Los clientes reciben sus dependencias como parámetro (`fetch`, WebSocket, `localStorage`, reloj). En los tests se pasan dobles y se comprueba qué petición sale y cómo se interpreta cada respuesta.

**¿Dónde están las claves?**
En `.env.local`, ignorado por git, y en las variables de entorno de Vercel. En el repositorio solo está `.env.example`, sin valores.
