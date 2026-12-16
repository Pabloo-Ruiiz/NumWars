# Guía paso a paso para construir NumWars con Claude Code

Esta guía divide el proyecto en fases pequeñas. Cada paso tiene, según haga falta:

- **Tú (manual):** lo que tienes que hacer tú en Supabase, Vercel, GitHub o el navegador. Claude Code no puede hacerlo por ti (crear cuentas, copiar claves, etc.).
- **Prompt:** el texto que pegas en Claude Code tal cual.
- **Comprueba:** cómo saber que el paso está bien antes de seguir.

## Cómo usar esta guía

- **Un paso cada vez.** No pegues el siguiente prompt hasta que el anterior funcione y lo entiendas: en la defensa tendrás que explicar cualquier parte del código.
- **Una sesión nueva por fase.** Claude Code lee `CLAUDE.md` al empezar y desde ahí llega a la propuesta, así que no pierde contexto. Las sesiones cortas funcionan mejor que una enorme.
- **Para las fases grandes, pide un plan primero.** Puedes activar el modo plan o añadir al prompt «antes de escribir código, enséñame el plan».
- **Commit al final de cada paso** que funcione. Basta con decirle «haz commit».
- **Si algo no te convence**, díselo con tus palabras («no entiendo esta función, explícamela», «esto es demasiado complicado, simplifícalo»).
- **La especificación es [NumWars - Proposta i Disseny.md](NumWars%20-%20Proposta%20i%20Disseny.md).** Si durante el desarrollo cambias una regla, pide que se actualice también ese documento.

## Resumen de fases

| Fase | Qué se consigue | Servicios |
|---|---|---|
| 0 | Repositorio limpio y cuentas creadas | GitHub, Supabase, Vercel |
| 1 | Vitest, estructura de carpetas y hook de tests | — |
| 2 | Lógica del juego con 100 % de cobertura | — |
| 3 | Modo entrenamiento local jugable y lógica adaptada a 2 y 4 jugadores | — |
| 4 | Diseño base, router y páginas vacías | — |
| 5 | Proyecto Supabase, esquema y RLS | Supabase |
| 6 | Cliente HTTP y autenticación sin SDK | Supabase |
| 7 | Lobby, salas y rànquing | Supabase |
| 8 | Realtime por WebSocket | Supabase |
| 9 | Partida multijugador completa en modo Duel | Supabase |
| 9b | Modo Tots contra tots (4 jugadores) en multijugador | Supabase |
| 10 | Despliegue y CI/CD | Vercel, GitHub |
| 11 | Pulido: responsive, accesibilidad, animaciones | — |
| 12 | README, capturas y ensayo de la demo | Todos |

---

## Fase 0 · Preparación

### 0.1 Cuentas

**Tú (manual):**
1. Ten instalado Node.js 20 o superior (`node -v`).
2. Crea una cuenta en [supabase.com](https://supabase.com) (puedes entrar con GitHub).
3. Crea una cuenta en [vercel.com](https://vercel.com) entrando con GitHub.
4. Comprueba que el repositorio ya está subido a GitHub (`git remote -v`).

### 0.2 Limpiar la plantilla de Vite

**Prompt:**
```
Haz commit de los cambios pendientes de docs/ y CLAUDE.md. Después limpia la plantilla de Vite: borra counter.js, los SVG y estilos de ejemplo, y la carpeta projecte-vanilla/ si existe y está vacía. Deja un index.html y un src/main.js mínimos que muestren solo "NumWars". Cambia el name de package.json a "numwars". Comprueba que npm run dev y npm run build funcionan y haz commit.
```

**Comprueba:** `npm run dev` muestra una página con «NumWars».

---

## Fase 1 · Base de tests

### 1.1 Vitest y estructura

**Prompt:**
```
Instala Vitest y @vitest/coverage-v8. Añade los scripts "test" (vitest run) y "coverage" (vitest run --coverage) en package.json. Configura la cobertura en vite.config.js para que mida solo src/game/ y src/api/, con umbral del 100% en líneas, ramas, funciones y sentencias, de forma que falle si no se llega.

Crea esta estructura vacía, con un README corto en cada carpeta explicando qué irá ahí:
- src/game/   lógica pura del juego
- src/api/    comunicación con Supabase sin SDK
- src/views/  páginas
- src/styles/ CSS
- tests/game/ y tests/api/

Añade un test de ejemplo trivial para comprobar que todo funciona. Actualiza la sección "Comandos" de CLAUDE.md con test y coverage. Haz commit.
```

**Comprueba:** `npm test` pasa y `npm run coverage` muestra el informe.

### 1.2 Tests obligatorios antes de subir

El enunciado dice que no se sube a producción si no pasan los tests **localmente**. Lo cubrimos con un hook de git que ejecuta los tests antes de cada `git push`.

**Prompt:**
```
Configura un hook de git pre-push con husky que ejecute npm run coverage y bloquee el push si falla. Explícame cómo funciona y cómo comprobarlo. Haz commit.
```

**Comprueba:** rompe un test a propósito, intenta `git push` y verás que se bloquea. Vuelve a arreglarlo.

---

## Fase 2 · Lógica del juego (100 % de cobertura)

Toda esta fase es JavaScript puro, sin DOM ni red. Es la parte que más se evalúa en los tests.

### 2.1 Tablero

**Prompt:**
```
Implementa src/game/board.js según las secciones 3 y 12 de docs/NumWars - Proposta i Disseny.md:
- constantes (tamaño 7, energía inicial 10, máximo 15, defensas neutrales 1-5)
- tablero como array plano de 49 casillas con índice row * 7 + col
- funciones para pasar de (row, col) a índice y al revés, y para leer y modificar una casilla sin mutar el tablero original
- createBoard(rng): tablero simétrico por rotación de 180°, con el generador aleatorio inyectado
- un generador con semilla simple (por ejemplo mulberry32) para poder repetir tableros

Escribe primero los tests en tests/game/board.test.js (tamaño, posiciones iniciales, rango de defensas, simetría, misma semilla = mismo tablero) y después el código. Cobertura 100% de este archivo. Haz commit.
```

### 2.2 Movimientos: adyacencia, ataque y refuerzo

**Prompt:**
```
Implementa src/game/moves.js según la sección 4 de la propuesta: isAdjacent, validateMove, attackCell (conquista o desgaste) y transferEnergy. validateMove devuelve un objeto con ok y un motivo de error legible cuando no es válido. Las funciones no mutan el tablero: devuelven uno nuevo o solo las casillas que cambian, lo que sea más útil para enviar cambios parciales al servidor después (explícame qué eliges y por qué).

Cubre todos los casos de prueba de la sección 13 sobre movimiento, conquista, desgaste y transferencia. Primero los tests, después el código. 100% de cobertura. Haz commit.
```

### 2.3 Regeneración y tiempo

**Prompt:**
```
Implementa src/game/energy.js según la sección 12 (rellotge compartit): currentTick(now, startsAt, endsAt), effectiveEnergy(cell, tick) y una función que "materialice" la energía de una casilla antes de modificarla (actualiza energy y lastTick). Las neutrales no regeneran, el máximo es 15 y el tick no pasa del final de la partida. Usa tiempos como números (ms) para poder testear sin relojes reales. Integra la materialización en attackCell y transferEnergy si hace falta. Tests primero, 100% de cobertura. Haz commit.
```

### 2.4 Puntuación y final

**Prompt:**
```
Implementa src/game/score.js: calculateScore (5 por territorio + energía efectiva) y determineWinner (fin por tiempo con la recarga del segundo 90 incluida, eliminación, empate). Tests con los ejemplos numéricos de las secciones 5 y 6 de la propuesta. 100% de cobertura. Ejecuta npm run coverage, enséñame el resultado y haz commit.
```

**Comprueba:** `npm run coverage` muestra 100 % en todo `src/game/`. **Guarda una captura**: la necesitarás en la entrega (aunque al final harás otra).

---

## Fase 3 · Modo entrenamiento local

Sirve para probar las reglas jugando antes de meter red. Si algo no es divertido o está desequilibrado, se ajusta ahora.

**Prompt:**
```
Crea una página de entrenamiento local (src/views/training.js) que use la lógica de src/game/ sin tocarla: tablero 7x7 con CSS Grid, selección de origen y destino con dos clics, destinos válidos resaltados, motivo de error breve, marcadores de puntuación y temporizador de 90 s con regeneración automática cada 3 s. El rival naranja no se mueve. Añade un botón de recarga manual y otro de reinicio con nueva semilla. De momento estilo mínimo, sin router: muéstrala directamente desde main.js. Haz commit.
```

**Tú (manual):** juega varias partidas. Fíjate en si 90 s es poco o mucho, si conquistar es demasiado fácil y si el desgaste se entiende. Si cambias algún valor, pide: «cambia X a Y en el código, en los tests y en la propuesta».

### 3.2 Adaptar la lógica a los dos modos (Duel y Tots contra tots)

La versión 1.2 de la propuesta añade un modo de 4 jugadores en un tablero 9 × 9. Las fases 2 y 3 se escribieron para 2 jugadores en 7 × 7 (`BOARD_SIZE` fijo, `BLUE` y `ORANGE`), así que conviene generalizar la lógica **ahora**, antes de que el resto del proyecto dependa de ella. La interfaz multijugador de 4 jugadores llega más tarde (fase 9b).

**Prompt:**
```
Lee las secciones 1 (Modes de joc), 3, 5, 12 y 13 de docs/NumWars - Proposta i Disseny.md (versión 1.2). Adapta src/game/ para que funcione con los dos modos sin cambiar las reglas de movimiento:
- getModeConfig(mode) para 'duel' (7x7, blue y orange en (0,0) y (6,6), 90 s) y 'ffa' (9x9, blue (0,0), purple (0,8), orange (8,8), pink (8,0), 120 s)
- el tablero guarda size y players; todas las funciones usan board.size en lugar de BOARD_SIZE fijo (índice row * size + col, isInside, fromIndex)
- createBoard(mode, rng): simetría de 180° en duel y de 90° en ffa
- calculateScore para los jugadores de la partida, rankPlayers (no eliminados por puntos, eliminados por orden inverso de eliminación, posiciones compartidas) y determineWinner con eliminaciones múltiples, último superviviente y empate en la posición 1
Antes de tocar nada, enséñame el plan y qué tests existentes cambian. Mantén los tests del duel y añade los de ffa de la sección 13. 100% de cobertura.

Después añade a la página de entrenamiento un selector de modo (1 rival en 7x7 o 3 rivales estáticos en 9x9). Haz commit.
```

**Comprueba:** `npm run coverage` sigue al 100 % y en el entrenamiento puedes jugar en los dos tableros.

**Tú (manual):** juega algunas partidas en 9 × 9. Fíjate en si 120 s es suficiente para llegar a los rivales.

---

## Fase 4 · Diseño base y router

### 4.1 Sistema de diseño

**Prompt:**
```
Crea src/styles/ con los tokens de la sección 7 de la propuesta como variables CSS (colores de las cuatro facciones, tipografías, espaciado, radios), estilos base, botones, tarjetas y formularios. Carga Space Grotesk e Inter. Aplica el diseño a la página de entrenamiento siguiendo el mockup de escritorio de la sección 9 (marcadores blau / temps / taronja, tablero central, paneles laterales). Respeta prefers-reduced-motion. Haz commit.
```

### 4.2 Router y páginas

**Prompt:**
```
Implementa un router SPA propio con la History API en src/router.js: rutas /, /login, /registre, /ranking, /partida/:id y /entrenament, página 404, enlaces internos sin recargar y soporte para rutas protegidas (de momento con un usuario falso). Crea las vistas vacías con su maquetación de la sección 8, 9 y 10, y un menú superior común. Haz commit.
```

**Comprueba:** puedes navegar entre todas las páginas y el botón atrás del navegador funciona.

---

## Fase 5 · Supabase: proyecto y base de datos

### 5.1 Crear el proyecto

**Tú (manual):**
1. En Supabase, **New project**. Nombre `numwars`, región **Europe (por ejemplo Frankfurt o Paris)**, y guarda la contraseña de la base de datos en un lugar seguro (no en el repositorio).
2. Ve a **Project Settings → API** y copia:
   - la **Project URL** (`https://xxxx.supabase.co`)
   - la clave pública: **publishable key** (`sb_publishable_...`) o, si tu proyecto muestra las antiguas, la **anon key**
   - **Nunca copies la `service_role` / secret key al frontend.**
3. Ve a **Authentication → Sign In / Providers → Email** y desactiva **Confirm email**. Así, en la demo, tus compañeros pueden registrarse y jugar sin esperar un correo.

### 5.2 Variables de entorno

**Prompt:**
```
Crea .env.example con VITE_SUPABASE_URL y VITE_SUPABASE_KEY sin valores reales, y src/api/config.js que las lea de import.meta.env y lance un error claro si faltan. Comprueba que .env.local está ignorado por git. No escribas ninguna clave real en ningún archivo. Haz commit.
```

**Tú (manual):** crea `.env.local` en la raíz copiando `.env.example` y pega tu URL y tu clave pública. Comprueba con `git status` que **no** aparece.

### 5.3 Esquema y seguridad

**Prompt:**
```
Escribe supabase/schema.sql con el modelo de la sección 11 de la propuesta (versión 1.2, con los dos modos): tablas profiles, games, game_players y cells, restricciones (mode duel/ffa con su board_size y max_players, seat 0-3 único por partida, color válido, coordenadas entre 0 y board_size - 1, energía 1-15, owner válido, status válido), índices, una vista ranking por modo calculada a partir de game_players de las partidas finished (victorias, derrotas, empates, partidas) y políticas RLS:
- profiles: lectura pública para usuarios autenticados, cada uno modifica solo el suyo
- games: lectura de las partidas waiting para todos los autenticados; crear la propia; modificar solo si eres jugador
- game_players: lectura para autenticados; cada uno inserta y borra solo su propia fila mientras la partida está waiting y no está llena; los jugadores de la partida pueden escribir el resultado
- cells: lectura y modificación solo por los jugadores de esa partida (los que están en game_players)
Añade cells a la publicación supabase_realtime. Comenta cada política explicando qué protege. No apliques nada todavía: enséñame el SQL y explícamelo.
```

**Tú (manual):** cuando lo entiendas, ve a **SQL Editor → New query** en Supabase, pega el contenido de `supabase/schema.sql` y ejecútalo. Revisa en **Table Editor** que las tablas existen.

> Si tienes el conector de Supabase activado en Claude Code, puedes pedirle «aplica supabase/schema.sql a mi proyecto numwars» en lugar de pegarlo. Hazlo solo si ya entiendes el SQL.

### 5.4 Pregunta al profesor

**Tú (manual):** antes de la fase 9, pregunta al profesor si puedes usar una **función de PostgreSQL llamada por RPC** para aplicar los movimientos de forma atómica (opción A de la sección 11), o si tiene que ser solo REST (opción B). Apunta la respuesta; la necesitas en el paso 9.1.

---

## Fase 6 · Cliente HTTP y autenticación (sin SDK)

### 6.1 Cliente HTTP base

**Prompt:**
```
Implementa src/api/http.js: una función request que use fetch contra Supabase añadiendo las cabeceras apikey y Authorization (con el token de sesión si existe), que convierta los errores HTTP en errores con mensaje legible y que exponga la hora del servidor leyendo la cabecera Date (para calcular el desfase de reloj de la sección 12). Nada de @supabase/supabase-js. Tests en tests/api/ con fetch simulado (vi.stubGlobal): cabeceras, cuerpo, errores 4xx/5xx, error de red y cabecera Date. 100% de cobertura. Haz commit.
```

### 6.2 Auth

**Prompt:**
```
Implementa src/api/auth.js contra la API /auth/v1 de Supabase usando http.js: signUp (con nombre visible), signIn con email y contraseña, signOut, refresh del token antes de que caduque y getSession. Guarda la sesión en localStorage. Tras el registro, crea la fila en profiles. Tests con fetch simulado, incluyendo credenciales incorrectas, usuario ya registrado y token caducado. 100% de cobertura.

Después conecta las vistas /login y /registre (formularios con labels, errores junto al campo, estados de carga) y sustituye el usuario falso del router por la sesión real. Haz commit.
```

**Comprueba:** registra un usuario, cierra sesión, vuelve a entrar. En Supabase, **Authentication → Users** y la tabla `profiles` muestran el usuario.

---

## Fase 7 · Lobby, salas y rànquing

**Prompt:**
```
Implementa src/api/games.js con la API REST /rest/v1 (PostgREST) usando http.js:
- listWaitingGames (status waiting, de menos de 10 minutos, sin las mías, con su modo y ocupación)
- createGame(mode): crea la partida, la fila del anfitrión en game_players (seat 0) y sus 49 u 81 casillas con createBoard en una sola petición
- joinGame: inserta mi fila en game_players con el siguiente seat libre (en duel solo los seats 0 y 2); si la restricción única falla porque otro jugador lo ha cogido a la vez, reintenta con el siguiente; si ocupo el último seat, PATCH a games con filtro status=eq.waiting que fija status playing, starts_at (ahora + 5 s según la hora del servidor) y ends_at según la duración del modo
- leaveGame: borra mi fila mientras la sala está waiting
- getGame, getPlayers y getCells
- getRanking(mode) desde la vista ranking
Tests con fetch simulado: URLs y filtros correctos, conflicto de seat, sala llena, último jugador que inicia la partida, errores. 100% de cobertura.

Después conecta la página principal (sección 8): salas disponibles con modo, ocupación y botón unirse, botón de crear partida Duel (el botón de Tots contra tots se añade en la fase 9b), resumen del rànquing, estados de carga, vacío y error. Y la página /ranking completa con las pestañas por modo (sección 10). Haz commit.
```

**Tú (manual):** abre dos navegadores (uno normal y otro en incógnito) con dos usuarios distintos. Crea una sala con uno y únete con el otro. Comprueba en **Table Editor** que `games`, `game_players` y `cells` tienen los datos correctos.

---

## Fase 8 · Realtime por WebSocket (sin SDK)

Es la parte técnicamente más difícil. Hazla con calma.

### 8.1 Cliente Realtime

**Prompt:**
```
Antes de escribir código, explícame cómo funciona el protocolo de Supabase Realtime por WebSocket (URL, mensajes phx_join, heartbeat, phx_reply, postgres_changes, access_token) y enséñame el plan.

Después implementa src/api/realtime.js con WebSocket nativo: conectar, unirse a un canal con suscripción postgres_changes a cells filtrado por game_id, heartbeat cada 25-30 s, actualizar el token, reconexión con espera creciente y volver a unirse a los canales, y salir del canal. Diseñalo para poder inyectar la clase WebSocket en los tests. Tests con un WebSocket falso: mensajes enviados, respuestas, heartbeat con timers falsos, reconexión, cierre. 100% de cobertura. Haz commit.
```

### 8.2 Prueba aislada

**Prompt:**
```
Crea una página temporal de depuración (solo en desarrollo) que se suscriba a las celdas de una partida y muestre en pantalla los eventos que llegan, para comprobar Realtime antes de integrarlo en el juego.
```

**Tú (manual):** abre la página de depuración, cambia a mano una energía en **Table Editor → cells** y comprueba que el evento aparece. Si no llega, revisa que `cells` está en la publicación `supabase_realtime` (**Database → Publications**) y las políticas RLS.

---

## Fase 9 · Partida multijugador

### 9.1 Aplicar movimientos en el servidor

Usa el prompt que corresponda a la respuesta del profesor (paso 5.4).

**Prompt (opción A, RPC permitida):**
```
Escribe en supabase/apply_move.sql la función apply_move de la sección 11 de la propuesta: recibe game_id, el estado final de las dos casillas y sus versiones esperadas; comprueba que el usuario es jugador de la partida, que está en juego y dentro de tiempo, bloquea las dos filas, compara versiones y las actualiza juntas incrementando la versión. No reimplementes las reglas del juego en SQL. Explícamela.

Después implementa applyMove en src/api/games.js llamando a /rest/v1/rpc/apply_move, con tests de éxito, conflicto de versión y error. Haz commit.
```

**Tú (manual, opción A):** pega `supabase/apply_move.sql` en el **SQL Editor** y ejecútalo.

**Prompt (opción B, solo REST):**
```
Implementa applyMove en src/api/games.js solo con REST: PATCH de cada casilla con filtro de version (version=eq.N) y Prefer: return=representation; si la primera se aplica y la segunda falla, revierte la primera. Explícame en qué casos puede quedar inconsistente y cómo se recupera. Tests de éxito, conflicto y fallo a medias. 100% de cobertura. Haz commit.
```

### 9.2 Sincronización del tablero

**Prompt:**
```
Implementa la lógica de sincronización de la sección 12 como funciones testeables (en src/game/sync.js si es lógica pura, en src/api/ si toca red): aplicación optimista con lista de movimientos pendientes, versiones esperadas encadenadas (versión + 1), deshacer y recuperar el estado oficial si hay conflicto, applyRemoteChange que ignora versiones antiguas y detecta saltos, y cálculo del desfase de reloj con la hora del servidor. Tests de todos los casos, incluidos dos movimientos rápidos seguidos sobre la misma casilla. 100% de cobertura. Haz commit.
```

### 9.3 Página de partida

**Prompt:**
```
Conecta la página /partida/:id: carga la partida y las casillas, se suscribe a Realtime, muestra la cuenta atrás hasta starts_at, permite jugar con la lógica ya testeada, envía cada movimiento con applyMove, aplica los cambios remotos, recupera el estado al reconectar y, al llegar a ends_at o al eliminar al rival, cierra la partida con un PATCH filtrado por status=eq.playing y muestra el panel de resultado de la sección 10 (volver al lobby, nueva partida). Haz commit.
```

**Tú (manual):** juega partidas completas con dos navegadores. Prueba en particular:
- los dos atacando la misma casilla a la vez;
- cerrar una pestaña a mitad de partida y volver a entrar;
- que el resultado aparece una sola vez en el rànquing;
- que un tercer usuario no puede unirse a una sala llena.

Si algo falla, describe a Claude Code exactamente qué hiciste y qué viste.

---

## Fase 9b · Modo Tots contra tots (4 jugadores)

Haz esta fase **solo cuando el duel funcione bien en multijugador**. El duel es lo que pide el enunciado; el modo de 4 jugadores es una ampliación. Si vas justo de tiempo, sáltala y pasa a la fase 10.

**Tú (manual):** comenta con el profesor que vas a añadir un modo de 4 jugadores como ampliación, ya que el enunciado habla de 2.

**Prompt:**
```
Implementa el modo Tots contra tots en multijugador según las secciones 5, 8, 9, 10 y 12 de la propuesta (versión 1.2). La lógica de src/game/ ya soporta los dos modos (fase 3.2) y la API de salas ya maneja seats (fase 7). Antes de escribir código, enséñame el plan.
- Lobby: botón "Tots contra tots" que crea una sala de 4 y muestra la ocupación (1/4, 2/4...) en tiempo real; poder salir de la sala mientras espera
- Partida: tablero 9x9, marcadores de los cuatro jugadores alrededor del reloj, panel de clasificación en directo, jugador eliminado que no puede mover pero sigue viendo la partida
- Eliminaciones: PATCH de eliminated_at con filtro eliminated_at=is.null
- Cierre: al llegar a ends_at o quedar un solo jugador, PATCH de games con status=eq.playing y, quien lo consiga, escribe final_position y final_score en game_players con rankPlayers
- Panel de resultado con la clasificación del 1 al 4
Tests de la parte de API nuevos o ampliados (eliminación única, cierre único, escritura de resultados), 100% de cobertura. Haz commit.
```

**Tú (manual):** necesitas cuatro sesiones a la vez: por ejemplo, Chrome normal, Chrome incógnito, otro navegador y el móvil, cada uno con un usuario distinto (o pide ayuda a compañeros). Prueba:
- que la partida empieza solo cuando entra el cuarto jugador;
- que un jugador eliminado ve el resto de la partida y no puede mover;
- que la partida acaba cuando solo queda uno;
- que la clasificación final y el rànquing de 4 jugadores son correctos y se guardan una sola vez;
- que una sala de duel y una de 4 jugadores pueden funcionar a la vez.

---

## Fase 10 · Despliegue y CI/CD

### 10.1 Configuración para Vercel

**Prompt:**
```
Prepara el proyecto para Vercel: vercel.json con rewrite de todas las rutas a index.html (para el router SPA) y que el comando de build ejecute primero los tests con cobertura y después vite build, de modo que si los tests fallan no se despliega. Añade también un workflow de GitHub Actions que ejecute npm ci y npm run coverage en cada push y pull request. Explícame las tres capas (hook pre-push local, GitHub Actions y build de Vercel). Haz commit y push.
```

### 10.2 Conectar Vercel

**Tú (manual):**
1. En Vercel, **Add New → Project** e importa el repositorio de GitHub.
2. Framework: **Vite**. El build command lo toma de `vercel.json`.
3. En **Environment Variables**, añade `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY` con los mismos valores que `.env.local`.
4. **Deploy.** Cuando termine, copia la URL (`https://numwars-xxx.vercel.app`).
5. En Supabase, **Authentication → URL Configuration**, pon esa URL como **Site URL**.

**Comprueba:**
- La web de Vercel carga, puedes registrarte y jugar.
- Recargar la página en `/ranking` no da 404.
- Rompe un test en una rama, súbela y comprueba que GitHub Actions y Vercel fallan. Después bórrala.

---

## Fase 11 · Pulido

Haz estos prompts solo cuando todo lo anterior funcione.

**Prompt (responsive):**
```
Revisa todas las páginas en anchos de 375, 768 y 1280 px según la tabla de la sección 9, con los dos tableros (7x7 y 9x9): tablero cuadrado sin scroll horizontal, marcadores de 4 jugadores en 2x2 en móvil, controles de al menos 44 px cuando quepan, paneles bajo el tablero en pantallas medianas y ayuda plegable en móvil. Haz commit.
```

**Prompt (accesibilidad):**
```
Aplica los puntos de accesibilidad de la sección 10: propiedad de casilla con color y marca B/T/N, navegación del tablero con flechas, Enter/Espacio y Esc, foco visible, región aria-live para errores y resultado (no para cada recarga), formularios con labels y errores asociados. Haz commit.
```

**Prompt (animaciones):**
```
Añade animaciones cortas (120-200 ms) al cambio de propietario, al desgaste y a la puntuación, sin bloquear la entrada y respetando prefers-reduced-motion. Haz commit.
```

**Opcional, solo si sobra tiempo:** la casilla especial **generador** de la sección 6.

---

## Fase 12 · Documentación y entrega

### 12.1 README

**Prompt:**
```
Reescribe README.md con lo que pide el enunciado: descripción del juego y de sus dos modos (Duel 1 vs 1 y Tots contra tots, indicando que el segundo es una ampliación del enunciado) y enlaces (Vercel y repositorio), cómo ejecutarlo en local con .env.example, estructura de la base de datos (con especial detalle en cómo se guardan las partidas, los jugadores de cada partida y las casillas, y por qué una fila por casilla), reglas del juego, cómo se han testeado las funciones del juego y la comunicación (qué se simula y qué casos se cubren), el proceso CI/CD y la limitación conocida de validar las reglas en el cliente. Usa como base docs/NumWars - Proposta i Disseny.md, pero describe lo que realmente está implementado, no lo que se propuso. Haz commit.
```

### 12.2 Capturas

**Tú (manual):**
1. `npm test` → captura de los tests en verde.
2. `npm run coverage` → captura del informe con el 100 %.

### 12.3 Ensayo de la demo

**Tú (manual):**
- Una o dos semanas antes, prueba con varios compañeros a la vez en varias salas en paralelo, desde sus móviles y portátiles.
- Mira en Supabase **Logs** si aparecen errores.
- Repasa cada carpeta del proyecto y asegúrate de que sabrías explicarla. Puedes pedir a Claude Code: «hazme preguntas como si fueras el profesor sobre src/api/realtime.js».

### 12.4 Entrega

- [ ] Enlace al repositorio de GitHub
- [ ] Enlace a Vercel
- [ ] Captura de los tests pasando
- [ ] Captura del coverage
