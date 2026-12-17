# NumWars

**Juega en: <https://numwars.vercel.app>**

Repositorio: <https://github.com/Pabloo-Ruiiz/NumWars>

NumWars es un juego multijugador en tiempo real, sin turnos, sobre un tablero de números. Cada jugador empieza en una esquina con una casilla de 10 de energía y se expande hacia las casillas vecinas: las conquista, las desgasta o refuerza las suyas. Todos mueven a la vez y la energía de los territorios se recarga sola cada 3 segundos. Gana quien tenga más puntos al acabar el tiempo o quien se quede solo en el tablero.

Proyecto de DWEC (2º DAW): frontend en JavaScript Vanilla con Vite y backend en Supabase **sin el SDK de Supabase** (todo con `fetch` y un WebSocket propio).

## Índice

- [Modos de juego](#modos-de-juego)
- [Páginas](#páginas)
- [Ejecutar en local](#ejecutar-en-local)
- [Reglas del juego](#reglas-del-juego)
- [Estructura de la base de datos](#estructura-de-la-base-de-datos)
- [Cómo se juega una partida en línea](#cómo-se-juega-una-partida-en-línea)
- [Tests](#tests)
- [CI/CD](#cicd)
- [Limitación conocida: las reglas se validan en el cliente](#limitación-conocida-las-reglas-se-validan-en-el-cliente)
- [Estructura del proyecto](#estructura-del-proyecto)

## Modos de juego

| Modo | Jugadores | Tablero | Duración | Origen |
|---|---|---|---|---|
| **Duelo 1 vs 1** (`duel`) | 2: azul contra naranja, en esquinas opuestas | 7 × 7 | 90 s | El que pide el enunciado |
| **Todos contra todos** (`ffa`) | 4: azul, violeta, naranja y rosa, uno en cada esquina | 9 × 9 | 120 s | **Ampliación** del enunciado |

Las reglas de movimiento son las mismas en los dos modos. La lógica del juego (`src/game/`) no supone ningún tamaño de tablero ni número de jugadores: los saca de la configuración del modo.

Además hay un **modo entrenamiento** local (`/entrenamiento`), sin servidor y sin sesión, contra **bots de nivel medio**, para practicar en cualquiera de los dos tableros. Cada bot mueve cada 1,5 s aproximadamente (escalonados entre sí): prueba todos sus movimientos legales y los valora (territorios, energía, generadores, recarga pendiente y casillas amenazadas por un vecino rival). El 60% de las veces elige el mejor; el resto, uno al azar entre los que también le mejoran la posición, así que nunca hace jugadas que le perjudiquen, pero deja pasar ocasiones.

## Páginas

| Ruta | Acceso | Contenido |
|---|---|---|
| `/login`, `/registro` | Sin sesión | Inicio de sesión y registro (nombre, correo y contraseña), con los requisitos de cada campo marcados mientras se escribe y un botón para mostrar u ocultar la contraseña |
| `/` | Con sesión | Página principal: crear sala de cada modo, salas que esperan rival (en tiempo real), tus salas y un ranking resumido |
| `/ranking` | Con sesión | Ranking global con una pestaña por modo |
| `/partida/:id` | Con sesión | La partida en línea: el tablero es el protagonista (en ordenador ocupa toda la altura libre de la ventana, sin desplazarse) con el marcador y el reloj encima, una tarjeta igual por jugador a cada lado (1 + 1 en duelo, 2 + 2 en todos contra todos), la modalidad y el estado de la conexión a los lados del marcador y el logo de NumWars de fondo en la esquina inferior derecha |
| `/entrenamiento` | Pública | Entrenamiento local contra bots, con la misma disposición que la partida en línea: tablero grande en el centro, selector de modo y «Reiniciar» a los lados del marcador y el logo abajo a la derecha |

El router es propio (History API) y el `rewrite` de `vercel.json` sirve `index.html` en cualquier ruta.

## Ejecutar en local

Requisitos: Node.js 20.19 o 22.12 o superior (el CI usa el 24) y un proyecto de Supabase.

```bash
git clone https://github.com/Pabloo-Ruiiz/NumWars.git
cd NumWars
npm install            # también instala el hook de git pre-push (husky)
cp .env.example .env.local
```

Rellena `.env.local` con los datos de tu proyecto (Supabase → Project Settings → API):

```ini
VITE_SUPABASE_URL=https://tu-proyecto.supabase.co
VITE_SUPABASE_KEY=sb_publishable_...
```

- Usa la clave **publishable**, nunca la `service_role` ni la secreta: el frontend es público.
- `.env.local` está ignorado por git (`*.local` en `.gitignore`). Las claves no se suben al repositorio.

Crea la base de datos ejecutando [`supabase/schema.sql`](supabase/schema.sql) en el SQL Editor de un proyecto vacío. Crea las tablas, las políticas RLS, la vista del ranking, el trigger de perfiles y la publicación de Realtime.

```bash
npm run dev           # servidor de desarrollo (http://localhost:5173)
npm test              # tests
npm run coverage      # tests + cobertura de src/game y src/api (falla si < 100%)
npm run build         # build de producción en dist/
npm run preview       # previsualizar el build
```

## Reglas del juego

Las reglas son propias, no copian 2048 ni ExponenTile.

### Tablero inicial

- Cada jugador empieza en su esquina con **10 de energía**.
- El resto de casillas son **neutrales** con una defensa aleatoria entre **1 y 5**.
- El tablero es **simétrico** para que ninguna esquina tenga ventaja: rotación de 180° en el duelo y de 90° en todos contra todos. Se sortea una defensa por grupo de simetría y se copia a todas sus casillas.

### Movimientos

Un movimiento va de una casilla **propia con al menos 2 de energía** a una casilla **adyacente** (arriba, abajo, izquierda o derecha; sin diagonales). Lo que pasa depende del destino:

| Destino | Movimiento | Resultado |
|---|---|---|
| Propio | **Refuerzo** | Se pasa toda la energía que quepa, `min(origen − 1, 15 − destino)`. El origen siempre conserva al menos 1. No se puede reforzar una casilla que ya tiene 15. |
| Neutral o rival, con ataque > defensa | **Conquista** | El ataque es `origen − 1`. El destino pasa a ser tuyo con `ataque − defensa` de energía. El origen se queda con 1. |
| Neutral o rival, con ataque ≤ defensa | **Desgaste** | El destino sigue siendo de su dueño, con `max(1, defensa − ataque)`. El origen se queda con 1. |

Un ataque que no conquistaría contra una casilla que ya tiene 1 se rechaza, porque no tendría ningún efecto.

### Energía

- Cada **3 segundos** (un *tick*) todas las casillas con dueño ganan **+1** de energía, con un máximo de **15**. Las neutrales no se recargan.
- La recarga no se escribe en la base de datos cada 3 s. Cada casilla guarda su energía y el tick de su último cambio (`last_tick`). La energía real se calcula con el reloj común de la partida: `min(15, energy + (tickActual − last_tick))`.
- Antes de cada movimiento se materializa la energía de las dos casillas en el tick actual.

### Generadores ⚡

Son casillas especiales (la ampliación propuesta en la sección 6). Un generador **con dueño recupera 2 de energía por tick en vez de 1**, también con un máximo de 15. Mientras es neutral no se recarga, como cualquier otra neutral, y se conquista y se defiende con las reglas normales.

| Modo | Generadores | Posición |
|---|---|---|
| Duelo 1 vs 1 (7 × 7) | 2 | (1,5) y (5,1): cada uno a 6 pasos de azul y de naranja |
| Todos contra todos (9 × 9) | 4 | (2,4), (4,6), (6,4) y (4,2): cada uno a 6 pasos de las dos esquinas vecinas |

- **Simetría:** los generadores forman un grupo de simetría del tablero, así que empiezan con la misma defensa y ningún jugador tiene ventaja.
- **En pantalla:** se ven con un icono ⚡ y un borde ámbar, y el lector de pantalla los anuncia como «generador».
- **Recarga real:** con su ritmo, la energía es `min(15, energy + 2 × (tickActual − last_tick))`.

### Puntuación y final

- **Puntos = territorios × 5 + suma de la energía de tus territorios.**
- Un jugador sin territorios queda **eliminado**: ya no puede mover, pero puede seguir mirando la partida.
- La partida termina cuando **solo queda un jugador** con territorios o cuando **se acaba el tiempo** (90 s o 120 s). En ese caso cuenta la recarga del último instante.
- **Clasificación:**
  - primero los supervivientes, por puntos (con los mismos puntos comparten posición: 1, 1, 3…);
  - después los eliminados, del último en caer al primero.
- **En el ranking:**
  - victoria es acabar 1º en solitario;
  - empate es compartir la 1ª posición;
  - derrota es cualquier otra posición.

## Estructura de la base de datos

Todo el esquema está en [`supabase/schema.sql`](supabase/schema.sql). La base de datos **no conoce las reglas del juego**: solo garantiza la integridad de los datos y quién puede leer o escribir qué (RLS y permisos por columna).

```text
auth.users ─1:1─ profiles ─1:N─ games (host_id)
                    │              │
                    └──1:N── game_players ──N:1──┘      (una fila por jugador y partida)
                                   games ──1:N── cells   (una fila por casilla)
```

### `profiles`: usuarios

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | = `auth.users.id` |
| `username` | text | 3-20 caracteres, único sin distinguir mayúsculas |
| `created_at` | timestamptz | |

Al registrarse, un trigger (`private.handle_new_user`) crea el perfil con el nombre enviado en el `signup`. Así funciona aunque la confirmación de correo deje al usuario sin sesión.

### `games`: una fila por partida

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `mode` | text | `duel` o `ffa` |
| `board_size` | smallint | 7 en `duel`, 9 en `ffa` |
| `max_players` | smallint | 2 en `duel`, 4 en `ffa` |
| `host_id` | uuid → profiles | Quien creó la sala |
| `status` | text | `waiting` → `playing` → `finished` |
| `created_at` | timestamptz | Las salas en espera de más de 10 min no se listan |
| `starts_at`, `ends_at` | timestamptz | Reloj común de la partida |

Las restricciones `CHECK` atan cada modo a su tamaño y número de jugadores. También obligan a que una partida empezada tenga `starts_at` y `ends_at`, y a que dure exactamente 90 s (duel) o 120 s (ffa).

**Ciclo de vida de una partida:**

1. **Crear sala.** El anfitrión inserta la fila de `games` (`waiting`), su fila de `game_players` (asiento 0, azul) y las 49 u 81 casillas del tablero inicial en una sola petición.
2. **Unirse.** Cada jugador inserta su fila en `game_players`. Cuando la sala se llena, el último en entrar la pasa a `playing` y fija `starts_at = hora del servidor + 5 s` (la cuenta atrás) y `ends_at`.
3. **Jugar.** Solo se modifican filas de `cells`.
4. **Cerrar.** Al acabar, cualquier cliente cambia `status` a `finished` y escribe el resultado de cada jugador en `game_players`.

En el cambio a `playing` y en el cierre, el `PATCH` lleva el filtro del estado anterior (`status=eq.waiting` o `status=eq.playing`). Así solo se aplica una vez aunque lo intenten varios clientes a la vez.

### `game_players`: los jugadores de cada partida

| Columna | Tipo | Notas |
|---|---|---|
| `game_id` + `user_id` | PK | Un usuario solo puede estar una vez en cada partida |
| `seat` | smallint 0-3 | Único por partida: si dos jugadores cogen el mismo asiento a la vez, solo entra uno y el otro prueba el siguiente |
| `color` | text | Lo fija el asiento: 0 azul, 1 violeta, 2 naranja, 3 rosa. En el duelo solo existen los asientos 0 y 2 (esquinas opuestas). |
| `joined_at` | timestamptz | |
| `eliminated_at` | timestamptz | Cuándo se quedó sin territorios (todos contra todos). Ordena a los eliminados en la clasificación. |
| `final_position` | smallint 1-4 | Resultado. Una vez escrito, la fila ya no se puede modificar. |
| `final_score` | integer | Puntos finales |

Una fila por jugador sirve igual para 2 que para 4 jugadores. Además, guarda el resultado individual de cada uno sin columnas del tipo `player1`, `player2`…

### `cells`: el tablero, una fila por casilla

| Columna | Tipo | Notas |
|---|---|---|
| `game_id`, `row_index`, `col_index` | PK | Coordenadas entre 0 y `board_size − 1` (comprobado con `CHECK`) |
| `board_size` | smallint | Repetido para el `CHECK` de coordenadas; una clave foránea compuesta `(game_id, board_size)` garantiza que coincide con el de la partida |
| `owner` | text | `neutral`, `blue`, `purple`, `orange` o `pink` (en un 7 × 7 solo `neutral`, `blue` u `orange`) |
| `energy` | smallint 1-15 | Energía en el tick `last_tick` |
| `last_tick` | integer | Tick del último cambio, para calcular la recarga |
| `version` | integer | Contador de cambios de la casilla, para el control de concurrencia |

Los generadores **no se guardan** en la base de datos. Sus posiciones son fijas para cada modo y están en la configuración del juego (`src/game/board.js`), igual que las esquinas de salida. Todos los clientes las conocen y calculan la misma recarga a partir de `energy` y `last_tick`, sin columnas nuevas.

#### Por qué una fila por casilla (y no el tablero entero en un JSON)

- **Modificaciones parciales.** Un movimiento solo cambia 2 casillas, y se escriben esas 2 filas, no el tablero entero.
- **Concurrencia por casilla.** Cada `PATCH` lleva el filtro `version=eq.N` y solo se aplica si nadie ha tocado esa casilla desde que el cliente la leyó. Dos jugadores que mueven en zonas distintas del tablero no chocan nunca. Con un JSON del tablero entero, cualquier par de movimientos simultáneos sería un conflicto y uno de los dos se perdería o se tendría que repetir.
- **Realtime pequeño.** Cada cliente se suscribe a los cambios de `cells` filtrados por `game_id` y recibe solo las filas que cambian (2 por movimiento), con su versión. Así descarta los eventos viejos o duplicados.
- **Validación en la base de datos.** Los `CHECK` validan cada casilla (energía 1-15, coordenadas, colores del modo), algo que no se puede hacer bien dentro de un JSON.
- **Lectura sencilla.** Al entrar o al reconectar, el tablero se descarga con un solo `SELECT` ordenado.

En el cliente, el tablero es un array plano de `size × size` (índice `fila × size + columna`), con el mismo contenido que una fila: `{ owner, energy, lastTick, version }`. Todas las funciones del juego son puras y devuelven solo las casillas que cambian. Esa lista es justo lo que se envía al servidor.

### `ranking`: vista por modo

No hay tabla de estadísticas: la vista `ranking` las calcula a partir de `game_players` de las partidas terminadas. Da victorias, derrotas, empates, partidas jugadas y proporción de victorias por usuario y modo. Es `security_invoker`, así que aplica la RLS de quien consulta. El cliente la ordena por victorias, después por proporción y después por nombre.

### Seguridad (RLS y permisos)

- Los usuarios sin sesión no tienen acceso a nada.
- **Permisos por columna (`GRANT UPDATE (...)`).** Limitan qué se puede modificar:
  - en `games`, solo `status`, `starts_at` y `ends_at`;
  - en `game_players`, solo `eliminated_at`, `final_position` y `final_score`;
  - en `cells`, solo `owner`, `energy`, `last_tick` y `version`.
- **Políticas RLS:**
  - **Salas:** cada uno crea solo sus salas y se apunta solo a sí mismo. Solo se puede entrar en una sala en espera con asientos libres, y salir solo mientras está en espera.
  - **Tablero:** solo lo ven los jugadores de la partida, y solo se modifica mientras está en `playing`.
  - **Inicio y cierre:** una partida solo empieza si está llena. Una partida terminada y un resultado escrito ya no se pueden cambiar.
- **Funciones auxiliares:** están en un esquema `private` no expuesto por la API. Son `SECURITY DEFINER` para evitar la recursión de RLS en `game_players`.

## Cómo se juega una partida en línea

1. **Reloj.** Al abrir la partida, el cliente mide su desfase con el servidor: hace 3 peticiones, lee la cabecera `Date` de cada una y se queda con la mediana. Así todos los clientes calculan los mismos ticks y la misma cuenta atrás.
2. **Carga y suscripción.** Se descarga el tablero y el cliente se suscribe por WebSocket (Supabase Realtime, protocolo de canales de Phoenix programado a mano) a los cambios de `cells` de la partida.
3. **Movimiento optimista.** Al mover, el cliente valida el movimiento con las reglas, lo pinta al instante y lo envía con REST: un `PATCH` por casilla con `version=eq.N`.
   - Si el servidor lo acepta, queda confirmado.
   - Si otro jugador ha cambiado una de las casillas antes, el `PATCH` no afecta a ninguna fila. El cliente deshace la casilla que sí se había escrito (le vuelve a escribir el estado anterior con una versión más alta), avisa al jugador y recupera el estado oficial.
4. **Movimientos seguidos.** Dos movimientos rápidos sobre la misma casilla encadenan versiones: el segundo no se envía hasta que se confirma el primero y, si el primero falla, se descarta.
5. **Cambios de los rivales.** Llegan por Realtime y se aplican si su versión es la siguiente. Si se detecta un salto de versión o se pierde la conexión (reconexión automática a 1, 2, 5 y 10 s), se vuelve a descargar el tablero.
6. **Final.** Cuando el reloj llega a `ends_at` o queda un solo jugador, el cliente cierra la partida (`status=eq.playing` → `finished`), guarda la posición y los puntos de cada jugador y muestra el resultado en una capa encima del tablero (en móvil, a pantalla completa).

## Tests

Hay **442 tests** con Vitest en 14 archivos. La cobertura de `src/game/` y `src/api/` es del **100%** en sentencias, ramas, funciones y líneas. `vite.config.js` lo exige como umbral: si baja de 100, `npm run coverage` falla. La interfaz (`src/views/`) no se testea, como permite el enunciado.

### Funciones del juego (`tests/game/`)

Son funciones puras: se testean con datos, sin DOM, sin red y sin relojes reales.

- **Tiempo:** el instante actual se pasa siempre como parámetro (`clock = { now, startsAt, endsAt }`).
- **Azar:** los tableros aleatorios usan un generador con semilla (`mulberry32`), así que el resultado es reproducible.

| Archivo | Tests | Qué cubre |
|---|---|---|
| `board.test.js` | 54 | Configuración de los dos modos; conversión fila/columna ↔ índice; lectura y escritura **sin mutar** el tablero original; tablero inicial de 7 × 7 y 9 × 9: esquinas con 10, defensas entre 1 y 5, simetría de 180° y de 90°, y misma semilla → mismo tablero; generadores simétricos, a la misma distancia de los jugadores, neutrales al empezar y con la misma defensa |
| `energy.test.js` | 22 | Tick actual (antes de empezar, durante, al final y después); recarga con tope de 15; las neutrales no se recargan; `last_tick` nunca retrocede; errores con ticks no válidos; recarga de 2 por tick en los generadores (y 0 si son neutrales) |
| `moves.test.js` | 65 | Adyacencia (sin diagonales); todos los errores de validación (fuera del tablero, no adyacente, origen ajeno, energía insuficiente, destino lleno, ataque sin efecto, jugador no válido, partida terminada); conquista y desgaste con sus fórmulas exactas, incluidos los límites (ataque = defensa); refuerzo hasta 15; movimientos con la energía recargada por los ticks; el mismo juego en el 9 × 9 con 4 jugadores; ataque, defensa y refuerzo con la energía de un generador |
| `score.test.js` | 37 | Puntos (territorios × 5 + energía); la secuencia de ejemplo de la propuesta paso a paso; final por tiempo y por eliminación; empates y posiciones compartidas; orden de los eliminados en todos contra todos; puntos de un generador propio |
| `bot.test.js` | 23 | Valoración del tablero (simetría = 0, las neutrales no cuentan, recarga pendiente con tope, bonus de los generadores, penalización de las casillas amenazadas, peso de los rivales en todos contra todos); movimientos legales en orden y sin los inválidos; el bot va a por el generador, **defiende** reforzando una casilla amenazada, conquista al rival, no mueve si nada mejora; nivel medio: cuando falla elige otro movimiento que también mejora (nunca uno que empeore); desempata con un azar inyectable y no muta el tablero |
| `sync.test.js` | 18 | Movimiento optimista y tablero mostrado; **dos movimientos rápidos seguidos sobre la misma casilla** (versiones encadenadas y dependencia); confirmar y rechazar (vuelta al estado oficial y descarte de los dependientes); cambios remotos aplicados, ignorados (versión vieja o duplicada) o con salto de versión; desfase del reloj con la mediana |

### Comunicación con el servidor (`tests/api/`)

No se llama nunca a Supabase de verdad. Los clientes de la API reciben sus dependencias como parámetro, así que en los tests se sustituyen por dobles:

- **`fetch` simulado:** devuelve respuestas `Response` construidas en el test. Así se comprueba qué petición sale (método, URL, filtros de PostgREST, cabeceras `apikey`, `Authorization` y `Prefer`, y cuerpo) y cómo se interpreta cada respuesta.
- **WebSocket falso** (`FakeWebSocket`): permite abrir, cerrar y fallar la conexión, y entregar mensajes del servidor a mano.
- **Relojes y temporizadores falsos de Vitest:** para el heartbeat, la reconexión, la renovación del token y los tiempos de espera.
- **`localStorage` en memoria:** para la sesión.

| Archivo | Tests | Qué cubre |
|---|---|---|
| `http.test.js` | 25 | Construcción de peticiones; respuestas JSON y vacías; lectura de la hora del servidor (`Date`); errores HTTP de PostgREST y Auth traducidos a mensajes; errores de red |
| `config.test.js` | 11 | Lectura y validación de `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY`: ausentes o vacías, URL no válida, barra final, `https` obligatorio salvo en `localhost`, y que el mensaje de error nunca muestre la clave |
| `auth.test.js` | 35 | Registro, login y logout; sesión guardada y restaurada; renovación del token antes de caducar; sesión caducada; avisos de cambio de sesión |
| `rest.test.js` | 39 | `select`, `insert`, `update`, `delete` y `rpc` contra PostgREST; todos los filtros (`eq`, `in`, `is.null`…); orden, límite y conteo; tablas embebidas; traducción de errores de Postgres (duplicado, permisos, restricciones) |
| `games.test.js` | 56 | Crear, listar, unirse y salir de salas; asiento ocupado a la vez por dos jugadores; sala llena; inicio de la partida una sola vez; lectura del tablero y del ranking; `applyMove` con control de versión: conflicto, deshacer y fallo al deshacer; cierre y resultados escritos una sola vez; eliminaciones de todos contra todos |
| `realtime.test.js` | 36 | Conexión y unión al canal (`phx_join`, respuesta y tiempo de espera); conversión de los eventos de `cells`; heartbeat cada 25 s; reconexión con espera creciente y nueva suscripción; cambio de token; salida y desconexión |
| `clock.test.js` | 4 | Medición del desfase con varias muestras y la mediana; respuestas de error que sí traen hora; sin ninguna hora del servidor |

Además, `tests/router.test.js` (17 tests) cubre el router: rutas con parámetros, rutas privadas y de invitado, redirecciones seguras después del login y los alias de las rutas antiguas.

## CI/CD

Hay tres capas, y en las tres los tests son una condición:

| Capa | Cuándo | Qué hace |
|---|---|---|
| **Hook `pre-push`** (husky) | Antes de cada `git push` | Ejecuta `npm run coverage`. Si falla un test o la cobertura baja del 100%, el push se cancela. |
| **GitHub Actions** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) | En cada push y cada pull request | `npm ci` y `npm run coverage` en Ubuntu con Node 24 |
| **Vercel** ([`vercel.json`](vercel.json)) | En cada push a `main` | Ejecuta `npm run vercel-build` = `npm run coverage && vite build`. Si los tests no pasan, el build falla y **no se publica** nada: sigue en línea la versión anterior. |

Las variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY` de producción se configuran en el panel de Vercel, no en el repositorio.

## Limitación conocida: las reglas se validan en el cliente

Como pide el enunciado, las reglas del juego se comprueban en el navegador (`src/game/`). La base de datos solo sabe quién puede escribir y en qué columnas, no si un movimiento es legal. Esto tiene consecuencias:

- **Se puede hacer trampa.** Un jugador de la partida podría saltarse la interfaz y enviar con REST un `PATCH` a cualquier casilla de su tablero mientras la partida está en `playing`, por ejemplo poniéndose 15 de energía o adueñándose de una casilla lejana. RLS solo comprueba que sea jugador de esa partida, que la partida esté en juego y que la casilla tenga valores válidos (energía 1-15, color del modo). De la misma manera, podría escribir un resultado falso al cerrar la partida.
- **El reloj es de los clientes.** El inicio, los ticks y el final se calculan en cada navegador con el desfase medido. El servidor no impide un movimiento después de `ends_at` si la partida aún no se ha cerrado.
- **Movimientos a medias.** Un movimiento son 2 `PATCH` independientes, sin transacción. Si la pestaña se cierra o falla la red justo entre los dos, puede quedar aplicado solo uno. El cliente lo detecta en los casos normales (conflicto de versión) y lo deshace, pero si se pierde la conexión no puede.
- **Salas huérfanas.** Las salas en espera abandonadas no se borran. Simplemente dejan de listarse a los 10 minutos.

La solución sería mover la validación al servidor: una función de Postgres (`rpc`) o una Edge Function que aplique el movimiento en una transacción, calcule el tick con la hora del servidor y escriba el resultado. Queda fuera del alcance del enunciado.

## Estructura del proyecto

```text
src/
  game/      lógica pura del juego: board, energy, moves, score, sync y bot (100% de cobertura)
  api/       comunicación con Supabase: config, http, auth, rest, games, realtime y clock (100%)
  views/     páginas y componentes de la interfaz (sin tests, como permite el enunciado);
             arena.js tiene las piezas comunes de la partida y el entrenamiento
  styles/    CSS: tokens, base, layout, componentes y páginas; arena.css es el diseño
             compartido de /partida/:id y /entrenamiento
  router.js  router SPA con History API
  main.js    rutas y arranque
tests/       tests de Vitest (game/, api/ y router)
supabase/    schema.sql: esquema completo de la base de datos
docs/        enunciado y propuesta de diseño
```

**Accesibilidad:**
- la propiedad de cada casilla se indica con color, con una marca (B/T/V/R/N) y con texto para los lectores de pantalla;
- el tablero se recorre con teclado (flechas, Enter/Espacio y Esc) y el foco siempre es visible;
- los errores y el resultado se anuncian con una región `aria-live`;
- las animaciones son cortas y se desactivan con `prefers-reduced-motion`;
- la pantalla de juego no se mueve mientras se juega: el mensaje de estado tiene altura fija, el resultado se superpone al tablero y las animaciones no cambian el tamaño ni la posición de nada.
