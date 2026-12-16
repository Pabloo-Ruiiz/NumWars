# CLAUDE.md

Proyecto de clase (DWEC, 2º GS): un juego multijugador en tiempo real estilo **.io** con un tablero de números tipo 2048, sin turnos. Tiene dos modos: **Duel** (1 vs 1, tablero 7 × 7), que es el que pide el enunciado, y **Tots contra tots** (4 jugadores, tablero 9 × 9), como ampliación. Las reglas de movimiento son las mismas en los dos; la lógica de `src/game/` no debe suponer un tamaño de tablero ni un número de jugadores fijos.

**El enunciado completo está en [docs/enunciat.md](docs/enunciat.md). Léelo antes de diseñar o implementar cualquier cosa.**

**La propuesta del juego (NumWars: reglas, modelo de datos, pantallas, diseño visual y plan) está en [docs/NumWars - Proposta i Disseny.md](docs/NumWars%20-%20Proposta%20i%20Disseny.md).** Es la especificación a seguir al implementar.

**El orden de trabajo por fases está en [docs/guia-prompts.md](docs/guia-prompts.md).** El usuario avanza paso a paso con esos prompts: haz solo lo que pide el paso actual, sin adelantar fases.

## Idioma

- Habla con el usuario en **español**.
- El enunciado está en valenciano/catalán.

## Restricciones del enunciado (obligatorias)

- **Frontend en JavaScript Vanilla** (Vite). Ningún framework (ni React, ni Vue...). Solo alguna biblioteca puntual si hace falta.
- **Backend en Supabase**, pero **sin usar el SDK de Supabase** (`@supabase/supabase-js` prohibido). Hay que comunicarse con `fetch` (REST/Auth) y WebSocket (Realtime) a mano.
- **Las claves de Supabase no se suben a GitHub.** Van en `.env.local` (`VITE_...`), que ya está ignorado por `*.local` en `.gitignore`.
- **Tests con Vitest**:
  - La lógica del juego debe tener un **100% de cobertura**.
  - La comunicación con el servidor también debe estar testeada.
  - La interfaz no hace falta testearla.
- **CI/CD**: no se despliega a producción (Vercel) si los tests no pasan.
- **Las reglas del juego se validan en el cliente.** Hay que inventarlas, no copiar 2048 ni ExponenTile.
- La **estructura de datos del tablero** es la parte clave: debe ser rápida y permitir modificaciones parciales en tiempo real.
- Páginas: menús, rutas, login y registro, página principal (ranking y partidas a la espera de rival) y página del juego.
- El `README.md` debe documentar:
  - La estructura de la base de datos (sobre todo cómo se guardan las partidas).
  - Las reglas del juego.
  - Cómo se han testeado las funciones del juego.

## Arquitectura recomendada

Mantener la lógica del juego **separada del DOM**, en funciones puras, para poder testearla al 100% sin tocar la interfaz:

- Lógica pura del juego (tablero, movimientos, puntuación) → testeada al 100%.
- Comunicación con Supabase (REST, Auth, Realtime) → testeada con mocks de `fetch`/WebSocket.
- Vistas y router → sin tests obligatorios.

## Comandos

```
npm run dev       # servidor de desarrollo
npm run build     # build de producción
npm run preview   # previsualizar el build
npm run vercel-build  # lo que ejecuta Vercel: tests con cobertura y, si pasan, vite build
npm test          # ejecutar los tests (vitest run)
npm run coverage  # tests + cobertura de src/game y src/api (falla si < 100%)
```

## Notas

- Todos los comandos se ejecutan desde la raíz del repositorio.
- Hay un hook de git `pre-push` (husky, en `.husky/pre-push`) que ejecuta `npm run coverage` y bloquea el push si falla. Se instala solo con `npm install` (script `prepare`).
