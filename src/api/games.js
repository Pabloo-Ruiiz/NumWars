// Salas, jugadores, tablero y ranking con la API REST de Supabase (sección 8 y 11).
// Construido sobre rest.js (PostgREST con http.js). Sin @supabase/supabase-js.

import { createBoard, getModeConfig, MODE, OWNER } from '../game/board.js'
import { auth } from './auth.js'
import { ApiError } from './http.js'
import { eq, gte, isNull, PG_ERROR, rest as defaultRest, TABLE } from './rest.js'

/** Las salas en espera de más de 10 minutos se consideran abandonadas (sección 8). */
export const WAITING_MAX_AGE_MS = 10 * 60_000
/** La partida empieza unos segundos después de llenarse, con cuenta atrás visible. */
export const START_DELAY_MS = 5_000

/** Asiento → color (y esquina de salida). En duel solo se usan 0 y 2: azul contra naranja. */
export const SEAT_COLOR = Object.freeze([OWNER.BLUE, OWNER.PURPLE, OWNER.ORANGE, OWNER.PINK])
const MODE_SEATS = Object.freeze({
  [MODE.DUEL]: Object.freeze([0, 2]),
  [MODE.FFA]: Object.freeze([0, 1, 2, 3]),
})

/** Asientos que existen en el modo, en orden de ocupación. */
export function seatsForMode(mode) {
  getModeConfig(mode) // RangeError si el modo no existe
  return MODE_SEATS[mode]
}

/** Errores propios de las salas (además de los de http.js y rest.js). */
export const GAME_ERROR = Object.freeze({
  NOT_AUTHENTICATED: 'NOT_AUTHENTICATED',
  GAME_NOT_FOUND: 'GAME_NOT_FOUND',
  GAME_FULL: 'GAME_FULL',
  NOT_IN_GAME: 'NOT_IN_GAME',
  MOVE_CONFLICT: 'MOVE_CONFLICT',
  MOVE_PARTIAL: 'MOVE_PARTIAL',
})

const ERROR_MESSAGE = {
  [GAME_ERROR.NOT_AUTHENTICATED]: 'Tienes que iniciar sesión.',
  [GAME_ERROR.GAME_NOT_FOUND]: 'La sala ya no existe o ya ha empezado.',
  [GAME_ERROR.GAME_FULL]: 'La sala está llena o ya ha empezado.',
  [GAME_ERROR.NOT_IN_GAME]: 'No puedes salir: no estás en la sala o la partida ya ha empezado.',
  [GAME_ERROR.MOVE_CONFLICT]: 'Otro jugador ha cambiado la casilla antes que tú. Se recupera el estado oficial.',
  [GAME_ERROR.MOVE_PARTIAL]:
    'El movimiento se ha quedado a medias y no se ha podido deshacer. Se recupera el estado oficial.',
}

function gameError(code, status = 409, details = null, cause) {
  return new ApiError(ERROR_MESSAGE[code], { status, code, details, cause })
}

const GAME_COLUMNS = 'id,mode,board_size,max_players,host_id,status,created_at,starts_at,ends_at'
const CELL_COLUMNS = 'row_index,col_index,owner,energy,last_tick,version'
const PLAYER_COLUMNS = 'game_id,user_id,seat,color,joined_at,eliminated_at,final_position,final_score'

// ---------------------------------------------------------------------------
// Conversión entre filas de la base de datos (snake_case) y objetos de la aplicación.

/** Fila de games → { id, mode, boardSize, maxPlayers, hostId, status, createdAt, startsAt, endsAt }. */
export function toGame(row) {
  return {
    id: row.id,
    mode: row.mode,
    boardSize: row.board_size,
    maxPlayers: row.max_players,
    hostId: row.host_id,
    status: row.status,
    createdAt: Date.parse(row.created_at),
    startsAt: row.starts_at ? Date.parse(row.starts_at) : null,
    endsAt: row.ends_at ? Date.parse(row.ends_at) : null,
  }
}

/** Fila de game_players (con profiles embebido o no) → jugador. */
export function toPlayer(row) {
  return {
    userId: row.user_id,
    username: row.profiles?.username ?? null,
    seat: row.seat,
    color: row.color,
    joinedAt: row.joined_at ? Date.parse(row.joined_at) : null,
    eliminatedAt: row.eliminated_at ? Date.parse(row.eliminated_at) : null,
    finalPosition: row.final_position ?? null,
    finalScore: row.final_score ?? null,
  }
}

/** Fila de cells → { row, col, cell }, el formato de applyChanges (src/game/board.js). */
export function toCellChange(row) {
  return {
    row: row.row_index,
    col: row.col_index,
    cell: { owner: row.owner, energy: row.energy, lastTick: row.last_tick, version: row.version },
  }
}

/** Tablero → filas de cells para insertarlas todas en una sola petición. */
export function boardToRows(gameId, board) {
  return board.cells.map((cell, index) => ({
    game_id: gameId,
    board_size: board.size,
    row_index: Math.floor(index / board.size),
    col_index: index % board.size,
    owner: cell.owner,
    energy: cell.energy,
    last_tick: cell.lastTick,
    version: cell.version,
  }))
}

/** Fila de la vista ranking → { userId, username, wins, losses, draws, played, winRate }. */
export function toRankingEntry(row) {
  return {
    userId: row.user_id,
    username: row.username,
    wins: row.wins,
    losses: row.losses,
    draws: row.draws,
    played: row.played,
    winRate: Number(row.win_rate),
  }
}

/**
 * Añade la posición a un ranking ya ordenado. Los jugadores con las mismas victorias y
 * la misma proporción comparten posición (1, 2, 2, 4...).
 */
export function withPositions(entries) {
  let position = 0
  return entries.map((entry, index) => {
    const previous = entries[index - 1]
    if (!previous || previous.wins !== entry.wins || previous.winRate !== entry.winRate) {
      position = index + 1
    }
    return { ...entry, position }
  })
}

/**
 * Orden de eliminación para rankPlayers: colores de los jugadores eliminados, del
 * primero al último según eliminated_at.
 */
export function eliminationOrder(players) {
  return players
    .filter((player) => player.eliminatedAt !== null)
    .sort((a, b) => a.eliminatedAt - b.eliminatedAt)
    .map((player) => player.color)
}

/** Asientos libres de una sala, en orden. */
export function freeSeats(mode, players) {
  const taken = new Set(players.map((player) => player.seat))
  return seatsForMode(mode).filter((seat) => !taken.has(seat))
}

// ---------------------------------------------------------------------------

/**
 * Cliente de salas. Se le pueden inyectar el cliente REST, el usuario actual, el
 * generador aleatorio del tablero y el reloj para los tests.
 */
export function createGamesClient({
  rest = defaultRest,
  getUserId = () => auth.getUser()?.id ?? null,
  rng = Math.random,
  now = () => Date.now(),
} = {}) {
  function me() {
    const id = getUserId()
    if (!id) throw gameError(GAME_ERROR.NOT_AUTHENTICATED, 401)
    return id
  }

  async function getGame(gameId) {
    const { data } = await rest.select(TABLE.GAMES, {
      columns: GAME_COLUMNS,
      filters: { id: eq(gameId) },
      maybeSingle: true,
    })
    if (!data) throw gameError(GAME_ERROR.GAME_NOT_FOUND, 404)
    return toGame(data)
  }

  async function getPlayers(gameId) {
    const { data } = await rest.select(TABLE.GAME_PLAYERS, {
      columns: `${PLAYER_COLUMNS},profiles(username)`,
      filters: { game_id: eq(gameId) },
      order: 'seat.asc',
    })
    return data.map(toPlayer)
  }

  // Si la sala se ha llenado, la cierra a terceros y fija la hora de inicio. El filtro
  // status=eq.waiting hace que solo se aplique una vez aunque dos jugadores lo intenten.
  async function startIfFull(game, serverTime) {
    const players = await getPlayers(game.id)
    if (players.length < game.maxPlayers) return { game, players, started: false }

    const startsAt = (serverTime ?? now()) + START_DELAY_MS
    const endsAt = startsAt + getModeConfig(game.mode).durationMs
    const { data } = await rest.update(
      TABLE.GAMES,
      {
        status: 'playing',
        starts_at: new Date(startsAt).toISOString(),
        ends_at: new Date(endsAt).toISOString(),
      },
      { filters: { id: eq(game.id), status: eq('waiting') }, columns: GAME_COLUMNS },
    )
    // Vacío: otro jugador la ha empezado antes; se lee la hora que fijó él.
    const started = data.length ? toGame(data[0]) : await getGame(game.id)
    return { game: started, players, started: data.length > 0 }
  }

  return {
    getGame,
    getPlayers,

    /**
     * Salas en espera de menos de 10 minutos, sin las mías y sin las vacías, con su
     * modo, anfitrión y ocupación: [{ ...game, hostName, players, occupancy }].
     */
    async listWaitingGames() {
      const userId = me()
      const since = new Date(now() - WAITING_MAX_AGE_MS)
      const { data } = await rest.select(TABLE.GAMES, {
        columns: `${GAME_COLUMNS},host:profiles!games_host_id_fkey(username),game_players(user_id,seat)`,
        filters: { status: eq('waiting'), created_at: gte(since) },
        order: 'created_at.desc',
        limit: 50,
      })
      return data
        .filter((row) => row.game_players.length > 0)
        .filter((row) => !row.game_players.some((player) => player.user_id === userId))
        .filter((row) => row.game_players.length < row.max_players)
        .map((row) => ({
          ...toGame(row),
          hostName: row.host?.username ?? null,
          players: row.game_players.length,
          occupancy: `${row.game_players.length}/${row.max_players}`,
        }))
    },

    /**
     * Crea una sala: la partida, la fila del anfitrión (asiento 0, azul) y las 49 u 81
     * casillas del tablero inicial en una sola petición. Devuelve la partida.
     * Si falla el tablero, el anfitrión sale de la sala (vacía, no se lista en el lobby).
     */
    async createGame(mode) {
      const userId = me()
      const { size, players } = getModeConfig(mode)
      const { data } = await rest.insert(
        TABLE.GAMES,
        { mode, board_size: size, max_players: players.length, host_id: userId },
        { columns: GAME_COLUMNS },
      )
      const game = toGame(data[0])
      await rest.insert(
        TABLE.GAME_PLAYERS,
        { game_id: game.id, user_id: userId, seat: 0, color: SEAT_COLOR[0] },
        { returning: false },
      )
      try {
        await rest.insert(TABLE.CELLS, boardToRows(game.id, createBoard(mode, rng)), { returning: false })
      } catch (error) {
        await rest
          .remove(TABLE.GAME_PLAYERS, { filters: { game_id: eq(game.id), user_id: eq(userId) } })
          .catch(() => {})
        throw error
      }
      return game
    },

    /**
     * Ocupa el siguiente asiento libre. Si otro jugador lo coge a la vez (restricción
     * única), lo intenta con el siguiente. Si es el último, empieza la partida.
     * Devuelve { game, players, seat, color, started }.
     */
    async joinGame(gameId) {
      const userId = me()
      const game = await getGame(gameId)
      const current = await getPlayers(gameId)
      const mine = current.find((player) => player.userId === userId)
      if (mine) return { game, players: current, seat: mine.seat, color: mine.color, started: false }
      if (game.status !== 'waiting') throw gameError(GAME_ERROR.GAME_FULL)

      for (const seat of freeSeats(game.mode, current)) {
        const color = SEAT_COLOR[seat]
        let response
        try {
          response = await rest.insert(
            TABLE.GAME_PLAYERS,
            { game_id: gameId, user_id: userId, seat, color },
            { returning: false },
          )
        } catch (error) {
          if (error.code === PG_ERROR.UNIQUE_VIOLATION && error.constraint === 'game_players_seat_key') continue
          // RLS rechaza la fila si la sala ya está llena o ha empezado.
          if (error.code === PG_ERROR.INSUFFICIENT_PRIVILEGE) throw gameError(GAME_ERROR.GAME_FULL)
          throw error
        }
        const result = await startIfFull(game, response.serverTime)
        return { ...result, seat, color }
      }
      throw gameError(GAME_ERROR.GAME_FULL)
    },

    /** Sale de una sala en espera. */
    async leaveGame(gameId) {
      const userId = me()
      const { data } = await rest.remove(TABLE.GAME_PLAYERS, {
        filters: { game_id: eq(gameId), user_id: eq(userId) },
        returning: true,
        columns: 'game_id',
      })
      if (!data.length) throw gameError(GAME_ERROR.NOT_IN_GAME)
    },

    /**
     * Aplica un movimiento solo con REST (opción B de la sección 11): un PATCH por casilla
     * con el filtro version=eq.N, que solo se aplica si nadie la ha cambiado antes.
     *
     * changes: [{ row, col, before, after }]. `before` es el estado oficial (con su
     * version) y `after`, el estado final calculado por playMove. Cada casilla pasa a
     * version + 1. Devuelve { cells: [{ row, col, cell }], serverTime } con las filas
     * guardadas.
     *
     * Si una casilla falla (conflicto de versión o error), deshace las ya aplicadas en
     * orden inverso: les vuelve a escribir `before` con version + 2, para que la versión
     * nunca retroceda (los clientes ignoran por Realtime las versiones antiguas). El error
     * lanzado lleva `reverted`: true si todo ha quedado como estaba. Si no se ha podido
     * deshacer, lanza MOVE_PARTIAL. En cualquier error, el cliente debe volver a leer las
     * casillas (getCells).
     */
    async applyMove(gameId, changes) {
      if (!Array.isArray(changes) || changes.length === 0) {
        throw new TypeError('applyMove necesita al menos una casilla.')
      }
      const applied = []
      let serverTime = null

      async function patchCell({ row, col }, cell, expectedVersion) {
        const response = await rest.update(
          TABLE.CELLS,
          { owner: cell.owner, energy: cell.energy, last_tick: cell.lastTick, version: expectedVersion + 1 },
          {
            filters: {
              game_id: eq(gameId),
              row_index: eq(row),
              col_index: eq(col),
              version: eq(expectedVersion),
            },
            columns: CELL_COLUMNS,
          },
        )
        return { saved: response.data[0] ?? null, serverTime: response.serverTime }
      }

      // Deshace las casillas ya aplicadas y devuelve el error que hay que lanzar.
      async function rollback(error) {
        let reverted = true
        for (const change of applied.slice().reverse()) {
          try {
            const { saved } = await patchCell(change, change.before, change.before.version + 1)
            if (!saved) reverted = false // alguien la ha vuelto a cambiar entre medias
          } catch {
            reverted = false
          }
        }
        if (!reverted) {
          const partial = gameError(GAME_ERROR.MOVE_PARTIAL, 409, { applied: applied.map(({ row, col }) => ({ row, col })) }, error)
          partial.reverted = false
          return partial
        }
        error.reverted = true
        return error
      }

      for (const change of changes) {
        let result
        try {
          result = await patchCell(change, change.after, change.before.version)
        } catch (error) {
          throw await rollback(error)
        }
        if (!result.saved) {
          throw await rollback(gameError(GAME_ERROR.MOVE_CONFLICT, 409, { row: change.row, col: change.col }))
        }
        applied.push({ ...change, saved: result.saved })
        serverTime = result.serverTime
      }
      return { cells: applied.map((change) => toCellChange(change.saved)), serverTime }
    },

    /**
     * Guarda el instante en que un jugador se queda sin territorios (todos contra todos).
     * El filtro eliminated_at=is.null hace que solo se guarde una vez aunque varios
     * clientes lo detecten a la vez. Devuelve { marked }: false si ya estaba guardado.
     */
    async markEliminated(gameId, userId, at) {
      const { data } = await rest.update(
        TABLE.GAME_PLAYERS,
        { eliminated_at: new Date(at).toISOString() },
        {
          filters: { game_id: eq(gameId), user_id: eq(userId), eliminated_at: isNull() },
          columns: 'user_id,eliminated_at',
        },
      )
      return { marked: data.length > 0 }
    },

    /**
     * Cierra la partida: PATCH a games con el filtro status=eq.playing, que solo coincide
     * la primera vez. Quien lo consigue escribe el resultado de cada jugador.
     * results: [{ userId, position, score }]. Devuelve { closed, game }: closed es false
     * si otro jugador ya la había cerrado (entonces el resultado lo escribe él).
     */
    async finishGame(gameId, results) {
      const { data } = await rest.update(
        TABLE.GAMES,
        { status: 'finished' },
        { filters: { id: eq(gameId), status: eq('playing') }, columns: GAME_COLUMNS },
      )
      if (!data.length) return { closed: false, game: null }
      await this.saveResults(gameId, results)
      return { closed: true, game: toGame(data[0]) }
    },

    /**
     * Escribe la posición y la puntuación finales de cada jugador. El filtro
     * final_position=is.null hace que un resultado ya escrito no se cambie nunca. Sirve
     * también para completar el resultado si quien cerró la partida se desconectó a medias.
     */
    async saveResults(gameId, results) {
      for (const { userId, position, score } of results) {
        await rest.update(
          TABLE.GAME_PLAYERS,
          { final_position: position, final_score: score },
          {
            filters: { game_id: eq(gameId), user_id: eq(userId), final_position: isNull() },
            returning: false,
          },
        )
      }
    },

    /** Casillas de la partida en el formato de applyChanges: [{ row, col, cell }]. */
    async getCells(gameId) {
      const { data } = await rest.select(TABLE.CELLS, {
        columns: CELL_COLUMNS,
        filters: { game_id: eq(gameId) },
        order: ['row_index.asc', 'col_index.asc'],
      })
      return data.map(toCellChange)
    },

    /** Ranking de un modo con posiciones: victorias y, con empate, mejor proporción. */
    async getRanking(mode, { limit } = {}) {
      getModeConfig(mode)
      const { data } = await rest.select(TABLE.RANKING, {
        columns: 'user_id,username,wins,losses,draws,played,win_rate',
        filters: { mode: eq(mode) },
        order: ['wins.desc', 'win_rate.desc', 'username.asc'],
        limit,
      })
      return withPositions(data.map(toRankingEntry))
    },

    /**
     * Mis salas en espera de menos de 10 minutos (para verlas y salir desde el lobby):
     * [{ ...game, players, occupancy }].
     */
    async listMyWaitingGames() {
      const userId = me()
      const since = new Date(now() - WAITING_MAX_AGE_MS)
      const { data } = await rest.select(TABLE.GAME_PLAYERS, {
        columns: `game_id,games!inner(${GAME_COLUMNS},game_players(user_id))`,
        filters: { user_id: eq(userId), 'games.status': eq('waiting'), 'games.created_at': gte(since) },
      })
      return data
        .map(({ games: row }) => ({
          ...toGame(row),
          players: row.game_players.length,
          occupancy: `${row.game_players.length}/${row.max_players}`,
        }))
        .sort((a, b) => b.createdAt - a.createdAt)
    },
  }
}

/** Cliente de la aplicación. */
export const games = createGamesClient()
