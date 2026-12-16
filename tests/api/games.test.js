import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  createGamesClient,
  games as appGames,
  seatsForMode,
  freeSeats,
  toGame,
  toPlayer,
  toCellChange,
  boardToRows,
  toRankingEntry,
  withPositions,
  eliminationOrder,
  SEAT_COLOR,
  GAME_ERROR,
  START_DELAY_MS,
  WAITING_MAX_AGE_MS,
} from '../../src/api/games.js'
import { createRestClient } from '../../src/api/rest.js'
import { auth } from '../../src/api/auth.js'
import { createBoard, mulberry32 } from '../../src/game/board.js'

// Configuración, token y usuarios de prueba: no son valores reales.
const config = { url: 'https://proyecto-de-prueba.supabase.co', key: 'clave-publica-de-prueba' }
const ME = 'user-me'
const RIVAL = 'user-rival'
const NOW = Date.UTC(2026, 11, 16, 21, 30, 0)
const SERVER_DATE = 'Wed, 16 Dec 2026 21:30:10 GMT'
const SERVER_MS = Date.UTC(2026, 11, 16, 21, 30, 10)
const iso = (ms) => new Date(ms).toISOString()

let fetchMock
let client

function respond(body, { status = 200, headers = {} } = {}) {
  const text = body === undefined ? null : JSON.stringify(body)
  fetchMock.mockResolvedValueOnce(new Response(text, { status, headers }))
}

function call(n) {
  const [url, init] = fetchMock.mock.calls.at(n)
  const parsed = new URL(url)
  return {
    path: parsed.pathname,
    params: parsed.searchParams,
    method: init.method,
    body: init.body ? JSON.parse(init.body) : undefined,
    headers: init.headers,
  }
}

const notFound = () =>
  respond({ code: 'PGRST116', message: 'x', details: 'The result contains 0 rows' }, { status: 406 })
const seatTaken = () =>
  respond(
    { code: '23505', message: 'duplicate key value violates unique constraint "game_players_seat_key"' },
    { status: 409 },
  )

function gameRow(overrides = {}) {
  return {
    id: 'g1',
    mode: 'duel',
    board_size: 7,
    max_players: 2,
    host_id: RIVAL,
    status: 'waiting',
    created_at: iso(NOW - 60_000),
    starts_at: null,
    ends_at: null,
    ...overrides,
  }
}

function playerRow(userId, seat, extra = {}) {
  return {
    game_id: 'g1',
    user_id: userId,
    seat,
    color: SEAT_COLOR[seat],
    joined_at: iso(NOW),
    eliminated_at: null,
    final_position: null,
    final_score: null,
    profiles: { username: userId },
    ...extra,
  }
}

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  client = createGamesClient({
    rest: createRestClient({ getToken: async () => 'token-de-prueba', config }),
    getUserId: () => ME,
    rng: mulberry32(2024),
    now: () => NOW,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('asientos', () => {
  it('duel usa los asientos 0 y 2; todos contra todos, del 0 al 3', () => {
    expect(seatsForMode('duel')).toEqual([0, 2])
    expect(seatsForMode('ffa')).toEqual([0, 1, 2, 3])
    expect(() => seatsForMode('battle')).toThrow(RangeError)
    expect(SEAT_COLOR).toEqual(['blue', 'purple', 'orange', 'pink'])
  })

  it('freeSeats devuelve los asientos libres en orden', () => {
    expect(freeSeats('duel', [{ seat: 0 }])).toEqual([2])
    expect(freeSeats('ffa', [{ seat: 0 }, { seat: 2 }])).toEqual([1, 3])
    expect(freeSeats('duel', [{ seat: 0 }, { seat: 2 }])).toEqual([])
  })
})

describe('conversiones', () => {
  it('toGame pasa a camelCase y las fechas a milisegundos', () => {
    expect(toGame(gameRow())).toEqual({
      id: 'g1',
      mode: 'duel',
      boardSize: 7,
      maxPlayers: 2,
      hostId: RIVAL,
      status: 'waiting',
      createdAt: NOW - 60_000,
      startsAt: null,
      endsAt: null,
    })
    const started = toGame(gameRow({ starts_at: iso(NOW), ends_at: iso(NOW + 90_000) }))
    expect([started.startsAt, started.endsAt]).toEqual([NOW, NOW + 90_000])
  })

  it('toPlayer con y sin perfil ni resultado', () => {
    expect(toPlayer(playerRow(ME, 0, { eliminated_at: iso(NOW), final_position: 2, final_score: 40 }))).toEqual({
      userId: ME,
      username: ME,
      seat: 0,
      color: 'blue',
      joinedAt: NOW,
      eliminatedAt: NOW,
      finalPosition: 2,
      finalScore: 40,
    })
    expect(toPlayer({ user_id: ME, seat: 2, color: 'orange' })).toEqual({
      userId: ME,
      username: null,
      seat: 2,
      color: 'orange',
      joinedAt: null,
      eliminatedAt: null,
      finalPosition: null,
      finalScore: null,
    })
  })

  it('toCellChange y boardToRows son inversas', () => {
    const board = createBoard('duel', mulberry32(1))
    const rows = boardToRows('g1', board)
    expect(rows).toHaveLength(49)
    expect(rows[8]).toEqual({
      game_id: 'g1',
      board_size: 7,
      row_index: 1,
      col_index: 1,
      owner: board.cells[8].owner,
      energy: board.cells[8].energy,
      last_tick: 0,
      version: 0,
    })
    expect(rows.map(toCellChange).map((change) => change.cell)).toEqual(board.cells)
    expect(toCellChange(rows[48])).toMatchObject({ row: 6, col: 6 })
  })

  it('toRankingEntry convierte win_rate (numeric llega como texto o número)', () => {
    expect(
      toRankingEntry({ user_id: 'u', username: 'ana', wins: 3, losses: 1, draws: 0, played: 4, win_rate: '0.750' }),
    ).toEqual({ userId: 'u', username: 'ana', wins: 3, losses: 1, draws: 0, played: 4, winRate: 0.75 })
  })

  it('withPositions comparte la posición con las mismas victorias y proporción', () => {
    const entries = [
      { username: 'a', wins: 5, winRate: 0.5 },
      { username: 'b', wins: 3, winRate: 0.6 },
      { username: 'c', wins: 3, winRate: 0.6 },
      { username: 'd', wins: 3, winRate: 0.3 },
      { username: 'e', wins: 1, winRate: 0.3 },
    ]
    expect(withPositions(entries).map((e) => e.position)).toEqual([1, 2, 2, 4, 5])
    expect(withPositions([])).toEqual([])
  })
})

describe('getGame y getPlayers', () => {
  it('getGame filtra por id y devuelve un objeto', async () => {
    respond(gameRow())
    const game = await client.getGame('g1')
    const { path, params, headers } = call(0)
    expect(path).toBe('/rest/v1/games')
    expect(params.get('id')).toBe('eq.g1')
    expect(headers.Accept).toBe('application/vnd.pgrst.object+json')
    expect(game.id).toBe('g1')
  })

  it('getGame lanza GAME_NOT_FOUND si no existe o no es visible', async () => {
    notFound()
    await expect(client.getGame('g9')).rejects.toMatchObject({ status: 404, code: GAME_ERROR.GAME_NOT_FOUND })
  })

  it('getPlayers trae el nombre del perfil, ordenados por asiento', async () => {
    respond([playerRow(RIVAL, 0), playerRow(ME, 2)])
    const players = await client.getPlayers('g1')
    const { path, params } = call(0)
    expect(path).toBe('/rest/v1/game_players')
    expect(params.get('game_id')).toBe('eq.g1')
    expect(params.get('order')).toBe('seat.asc')
    expect(params.get('select')).toMatch(/profiles\(username\)$/)
    expect(players.map((p) => [p.username, p.color])).toEqual([[RIVAL, 'blue'], [ME, 'orange']])
  })
})

describe('listWaitingGames', () => {
  it('pide las salas en espera de los últimos 10 minutos con anfitrión y ocupación', async () => {
    respond([])
    await client.listWaitingGames()
    const { path, params } = call(0)
    expect(path).toBe('/rest/v1/games')
    expect(params.get('status')).toBe('eq.waiting')
    expect(params.get('created_at')).toBe(`gte.${iso(NOW - WAITING_MAX_AGE_MS)}`)
    expect(params.get('order')).toBe('created_at.desc')
    expect(params.get('select')).toMatch(/host:profiles!games_host_id_fkey\(username\),game_players\(user_id,seat\)$/)
  })

  it('quita las mías, las vacías y las llenas', async () => {
    respond([
      { ...gameRow({ id: 'libre' }), host: { username: 'alex' }, game_players: [{ user_id: RIVAL, seat: 0 }] },
      { ...gameRow({ id: 'mia' }), host: { username: 'yo' }, game_players: [{ user_id: ME, seat: 0 }] },
      { ...gameRow({ id: 'vacia' }), host: null, game_players: [] },
      { ...gameRow({ id: 'llena' }), host: null, game_players: [{ user_id: RIVAL, seat: 0 }, { user_id: 'x', seat: 2 }] },
      {
        ...gameRow({ id: 'ffa', mode: 'ffa', board_size: 9, max_players: 4 }),
        host: null,
        game_players: [{ user_id: RIVAL, seat: 0 }, { user_id: 'x', seat: 1 }, { user_id: 'y', seat: 2 }],
      },
    ])
    const list = await client.listWaitingGames()
    expect(list.map((g) => [g.id, g.mode, g.hostName, g.players, g.occupancy])).toEqual([
      ['libre', 'duel', 'alex', 1, '1/2'],
      ['ffa', 'ffa', null, 3, '3/4'],
    ])
  })

  it('sin sesión no hace ninguna petición', async () => {
    const anonymous = createGamesClient({ rest: createRestClient({ getToken: async () => null, config }), getUserId: () => null })
    await expect(anonymous.listWaitingGames()).rejects.toMatchObject({ status: 401, code: GAME_ERROR.NOT_AUTHENTICATED })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('createGame', () => {
  it('duel: crea la partida, el anfitrión en el asiento 0 y las 49 casillas en una petición', async () => {
    respond([gameRow({ host_id: ME })], { status: 201 })
    respond(undefined, { status: 201 })
    respond(undefined, { status: 201 })
    const game = await client.createGame('duel')

    expect(fetchMock).toHaveBeenCalledTimes(3)
    const created = call(0)
    expect(created.path).toBe('/rest/v1/games')
    expect(created.method).toBe('POST')
    expect(created.body).toEqual({ mode: 'duel', board_size: 7, max_players: 2, host_id: ME })

    const host = call(1)
    expect(host.path).toBe('/rest/v1/game_players')
    expect(host.body).toEqual({ game_id: 'g1', user_id: ME, seat: 0, color: 'blue' })
    expect(host.headers.Prefer).toBe('return=minimal')

    const cells = call(2)
    expect(cells.path).toBe('/rest/v1/cells')
    expect(cells.body).toEqual(boardToRows('g1', createBoard('duel', mulberry32(2024))))
    expect(cells.headers.Prefer).toBe('return=minimal')
    expect(game).toMatchObject({ id: 'g1', mode: 'duel', status: 'waiting' })
  })

  it('todos contra todos: 9 × 9 para 4 jugadores, 81 casillas', async () => {
    respond([gameRow({ mode: 'ffa', board_size: 9, max_players: 4, host_id: ME })], { status: 201 })
    respond(undefined, { status: 201 })
    respond(undefined, { status: 201 })
    await client.createGame('ffa')
    expect(call(0).body).toEqual({ mode: 'ffa', board_size: 9, max_players: 4, host_id: ME })
    expect(call(2).body).toHaveLength(81)
    expect(call(2).body.every((row) => row.board_size === 9)).toBe(true)
  })

  it('rechaza un modo desconocido sin llamar al servidor', async () => {
    await expect(client.createGame('battle')).rejects.toThrow(RangeError)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('si falla el tablero, el anfitrión sale de la sala y se propaga el error', async () => {
    respond([gameRow({ host_id: ME })], { status: 201 })
    respond(undefined, { status: 201 })
    respond({ code: '23514', message: 'new row violates check constraint "cells_coordinates"' }, { status: 400 })
    respond(undefined, { status: 204 })
    await expect(client.createGame('duel')).rejects.toMatchObject({ code: '23514', constraint: 'cells_coordinates' })
    const cleanup = call(3)
    expect(cleanup.method).toBe('DELETE')
    expect(cleanup.path).toBe('/rest/v1/game_players')
    expect(cleanup.params.get('game_id')).toBe('eq.g1')
    expect(cleanup.params.get('user_id')).toBe(`eq.${ME}`)
  })

  it('si también falla la limpieza, se propaga el error original', async () => {
    respond([gameRow({ host_id: ME })], { status: 201 })
    respond(undefined, { status: 201 })
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(client.createGame('duel')).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('un error al crear la partida no sigue con el resto', async () => {
    respond({ code: '42501', message: 'new row violates row-level security policy for table "games"' }, { status: 403 })
    await expect(client.createGame('duel')).rejects.toMatchObject({ status: 403, message: 'No tienes permiso para hacer esto.' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('joinGame', () => {
  it('ocupa el siguiente asiento libre sin empezar si aún faltan jugadores', async () => {
    respond(gameRow({ mode: 'ffa', board_size: 9, max_players: 4 }))
    respond([playerRow(RIVAL, 0)])
    respond(undefined, { status: 201 })
    respond([playerRow(RIVAL, 0), playerRow(ME, 1)])
    const result = await client.joinGame('g1')

    const insert = call(2)
    expect(insert.method).toBe('POST')
    expect(insert.path).toBe('/rest/v1/game_players')
    expect(insert.body).toEqual({ game_id: 'g1', user_id: ME, seat: 1, color: 'purple' })
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(result).toMatchObject({ seat: 1, color: 'purple', started: false })
    expect(result.players).toHaveLength(2)
  })

  it('duel: el último jugador cierra la sala y fija la hora de inicio según el servidor', async () => {
    respond(gameRow())
    respond([playerRow(RIVAL, 0)])
    respond(undefined, { status: 201, headers: { Date: SERVER_DATE } })
    respond([playerRow(RIVAL, 0), playerRow(ME, 2)])
    const startsAt = SERVER_MS + START_DELAY_MS
    respond([gameRow({ status: 'playing', starts_at: iso(startsAt), ends_at: iso(startsAt + 90_000) })])
    const result = await client.joinGame('g1')

    expect(call(2).body).toEqual({ game_id: 'g1', user_id: ME, seat: 2, color: 'orange' })
    const patch = call(4)
    expect(patch.method).toBe('PATCH')
    expect(patch.path).toBe('/rest/v1/games')
    expect(patch.params.get('id')).toBe('eq.g1')
    expect(patch.params.get('status')).toBe('eq.waiting')
    expect(patch.body).toEqual({ status: 'playing', starts_at: iso(startsAt), ends_at: iso(startsAt + 90_000) })
    expect(result).toMatchObject({ seat: 2, color: 'orange', started: true })
    expect(result.game).toMatchObject({ status: 'playing', startsAt, endsAt: startsAt + 90_000 })
  })

  it('todos contra todos: el cuarto jugador empieza con 120 s; sin cabecera Date usa el reloj local', async () => {
    respond(gameRow({ mode: 'ffa', board_size: 9, max_players: 4 }))
    respond([playerRow(RIVAL, 0), playerRow('x', 1), playerRow('y', 2)])
    respond(undefined, { status: 201 })
    respond([playerRow(RIVAL, 0), playerRow('x', 1), playerRow('y', 2), playerRow(ME, 3)])
    respond([gameRow({ mode: 'ffa', status: 'playing', starts_at: iso(NOW + 5000), ends_at: iso(NOW + 125_000) })])
    const result = await client.joinGame('g1')
    expect(call(4).body).toEqual({ status: 'playing', starts_at: iso(NOW + 5000), ends_at: iso(NOW + 125_000) })
    expect(result).toMatchObject({ seat: 3, color: 'pink', started: true })
  })

  it('si otro jugador ya la ha empezado, el PATCH no cambia nada y se lee la partida', async () => {
    respond(gameRow())
    respond([playerRow(RIVAL, 0)])
    respond(undefined, { status: 201 })
    respond([playerRow(RIVAL, 0), playerRow(ME, 2)])
    respond([])
    respond(gameRow({ status: 'playing', starts_at: iso(NOW + 4000), ends_at: iso(NOW + 94_000) }))
    const result = await client.joinGame('g1')
    expect(call(5).params.get('id')).toBe('eq.g1')
    expect(result.started).toBe(false)
    expect(result.game.startsAt).toBe(NOW + 4000)
  })

  it('conflicto de asiento: lo intenta con el siguiente libre', async () => {
    respond(gameRow({ mode: 'ffa', board_size: 9, max_players: 4 }))
    respond([playerRow(RIVAL, 0)])
    seatTaken()
    respond(undefined, { status: 201 })
    respond([playerRow(RIVAL, 0), playerRow('x', 1), playerRow(ME, 2)])
    const result = await client.joinGame('g1')
    expect(call(2).body.seat).toBe(1)
    expect(call(3).body).toEqual({ game_id: 'g1', user_id: ME, seat: 2, color: 'orange' })
    expect(result).toMatchObject({ seat: 2, started: false })
  })

  it('si todos los asientos libres se ocupan a la vez, la sala está llena', async () => {
    respond(gameRow())
    respond([playerRow(RIVAL, 0)])
    seatTaken()
    await expect(client.joinGame('g1')).rejects.toMatchObject({ code: GAME_ERROR.GAME_FULL, status: 409 })
  })

  it('sala llena según RLS (se ha llenado o ha empezado entre medias)', async () => {
    respond(gameRow())
    respond([playerRow(RIVAL, 0)])
    respond({ code: '42501', message: 'new row violates row-level security policy for table "game_players"' }, { status: 403 })
    await expect(client.joinGame('g1')).rejects.toMatchObject({
      code: GAME_ERROR.GAME_FULL,
      message: 'La sala está llena o ya ha empezado.',
    })
  })

  it('sala sin asientos libres o que ya no está en espera', async () => {
    respond(gameRow())
    respond([playerRow(RIVAL, 0), playerRow('x', 2)])
    await expect(client.joinGame('g1')).rejects.toMatchObject({ code: GAME_ERROR.GAME_FULL })

    respond(gameRow({ status: 'finished' }))
    respond([playerRow(RIVAL, 0), playerRow('x', 2)])
    await expect(client.joinGame('g1')).rejects.toMatchObject({ code: GAME_ERROR.GAME_FULL })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('sala que no existe', async () => {
    notFound()
    await expect(client.joinGame('g9')).rejects.toMatchObject({ code: GAME_ERROR.GAME_NOT_FOUND })
  })

  it('si ya estoy en la sala, devuelve mi asiento sin insertar nada', async () => {
    respond(gameRow())
    respond([playerRow(RIVAL, 0), playerRow(ME, 2)])
    const result = await client.joinGame('g1')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result).toMatchObject({ seat: 2, color: 'orange', started: false })
  })

  it('otros errores se propagan', async () => {
    respond(gameRow())
    respond([playerRow(RIVAL, 0)])
    respond(
      { code: '23505', message: 'duplicate key value violates unique constraint "game_players_pkey"' },
      { status: 409 },
    )
    await expect(client.joinGame('g1')).rejects.toMatchObject({ code: '23505', constraint: 'game_players_pkey' })

    respond(gameRow())
    respond([playerRow(RIVAL, 0)])
    respond({ message: 'boom' }, { status: 500 })
    await expect(client.joinGame('g1')).rejects.toMatchObject({ status: 500 })
  })
})

describe('leaveGame', () => {
  it('borra mi fila de la sala', async () => {
    respond([{ game_id: 'g1' }])
    await client.leaveGame('g1')
    const { method, path, params, headers } = call(0)
    expect(method).toBe('DELETE')
    expect(path).toBe('/rest/v1/game_players')
    expect(params.get('game_id')).toBe('eq.g1')
    expect(params.get('user_id')).toBe(`eq.${ME}`)
    expect(headers.Prefer).toBe('return=representation')
  })

  it('si RLS no deja borrar (la partida ha empezado) avisa', async () => {
    respond([])
    await expect(client.leaveGame('g1')).rejects.toMatchObject({ code: GAME_ERROR.NOT_IN_GAME })
  })
})

describe('getCells', () => {
  it('devuelve las casillas en el formato de applyChanges, ordenadas', async () => {
    respond([{ row_index: 0, col_index: 0, owner: 'blue', energy: 10, last_tick: 2, version: 3 }])
    const cells = await client.getCells('g1')
    const { path, params } = call(0)
    expect(path).toBe('/rest/v1/cells')
    expect(params.get('game_id')).toBe('eq.g1')
    expect(params.get('order')).toBe('row_index.asc,col_index.asc')
    expect(cells).toEqual([{ row: 0, col: 0, cell: { owner: 'blue', energy: 10, lastTick: 2, version: 3 } }])
  })
})

describe('getRanking', () => {
  it('lee la vista ranking del modo, ordenada y con posiciones', async () => {
    respond([
      { user_id: 'a', username: 'marta', wins: 12, losses: 2, draws: 1, played: 15, win_rate: 0.8 },
      { user_id: 'b', username: 'alex', wins: 9, losses: 3, draws: 0, played: 12, win_rate: 0.75 },
    ])
    const ranking = await client.getRanking('ffa', { limit: 5 })
    const { path, params } = call(0)
    expect(path).toBe('/rest/v1/ranking')
    expect(params.get('mode')).toBe('eq.ffa')
    expect(params.get('order')).toBe('wins.desc,win_rate.desc,username.asc')
    expect(params.get('limit')).toBe('5')
    expect(ranking.map((e) => [e.position, e.username, e.wins])).toEqual([
      [1, 'marta', 12],
      [2, 'alex', 9],
    ])
  })

  it('sin límite y con modo desconocido', async () => {
    respond([])
    expect(await client.getRanking('duel')).toEqual([])
    expect(call(0).params.has('limit')).toBe(false)
    await expect(client.getRanking('battle')).rejects.toThrow(RangeError)
  })
})

describe('listMyWaitingGames', () => {
  it('filtra mis filas por la partida embebida en espera y las ordena', async () => {
    respond([
      { game_id: 'a', games: { ...gameRow({ id: 'a', created_at: iso(NOW - 120_000) }), game_players: [{ user_id: ME }] } },
      { game_id: 'b', games: { ...gameRow({ id: 'b' }), game_players: [{ user_id: ME }] } },
    ])
    const mine = await client.listMyWaitingGames()
    const { path, params } = call(0)
    expect(path).toBe('/rest/v1/game_players')
    expect(params.get('user_id')).toBe(`eq.${ME}`)
    expect(params.get('games.status')).toBe('eq.waiting')
    expect(params.get('games.created_at')).toBe(`gte.${iso(NOW - WAITING_MAX_AGE_MS)}`)
    expect(params.get('select')).toMatch(/^game_id,games!inner\(/)
    expect(mine.map((g) => [g.id, g.occupancy])).toEqual([
      ['b', '1/2'],
      ['a', '1/2'],
    ])
  })
})

describe('valores por defecto', () => {
  it('usa el usuario de auth, el cliente REST de la aplicación, Math.random y Date.now', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', config.url)
    vi.stubEnv('VITE_SUPABASE_KEY', config.key)
    vi.spyOn(auth, 'getSession').mockResolvedValue(null)
    const getUser = vi.spyOn(auth, 'getUser').mockReturnValue({ id: ME })
    const defaults = createGamesClient()

    respond([])
    await defaults.listWaitingGames()
    expect(new URL(fetchMock.mock.calls[0][0]).origin).toBe(config.url)
    expect(getUser).toHaveBeenCalled()

    respond([gameRow({ host_id: ME })], { status: 201 })
    respond(undefined, { status: 201 })
    respond(undefined, { status: 201 })
    await defaults.createGame('duel')
    expect(call(3).body).toHaveLength(49)

    getUser.mockReturnValue(null)
    await expect(appGames.leaveGame('g1')).rejects.toMatchObject({ code: GAME_ERROR.NOT_AUTHENTICATED })
  })
})

describe('applyMove (solo REST, con control de versión)', () => {
  const before = (owner, energy, version, lastTick = 0) => ({ owner, energy, lastTick, version })
  // Ataque de (0,0) a (0,1): el origen se queda con 1 y el destino pasa a azul.
  const move = [
    { row: 0, col: 0, before: before('blue', 10, 3, 2), after: { owner: 'blue', energy: 1, lastTick: 4, version: 3 } },
    { row: 0, col: 1, before: before('neutral', 4, 0), after: { owner: 'blue', energy: 5, lastTick: 4, version: 0 } },
  ]
  const saved = (row, col, cell) => ({ row_index: row, col_index: col, owner: cell.owner, energy: cell.energy, last_tick: cell.lastTick, version: cell.version })
  const conflictResponse = () => respond([])
  const patches = () => fetchMock.mock.calls.map((_, i) => call(i))

  it('éxito: un PATCH por casilla con filtro de versión y return=representation', async () => {
    respond([saved(0, 0, { ...move[0].after, version: 4 })])
    respond([saved(0, 1, { ...move[1].after, version: 1 })], { headers: { Date: SERVER_DATE } })
    const result = await client.applyMove('g1', move)

    const [first, second] = patches()
    expect(first.method).toBe('PATCH')
    expect(first.path).toBe('/rest/v1/cells')
    expect(first.headers.Prefer).toBe('return=representation')
    expect(Object.fromEntries(first.params)).toEqual({
      select: 'row_index,col_index,owner,energy,last_tick,version',
      game_id: 'eq.g1',
      row_index: 'eq.0',
      col_index: 'eq.0',
      version: 'eq.3',
    })
    expect(first.body).toEqual({ owner: 'blue', energy: 1, last_tick: 4, version: 4 })
    expect(second.params.get('col_index')).toBe('eq.1')
    expect(second.params.get('version')).toBe('eq.0')
    expect(second.body).toEqual({ owner: 'blue', energy: 5, last_tick: 4, version: 1 })

    expect(result).toEqual({
      cells: [
        { row: 0, col: 0, cell: { owner: 'blue', energy: 1, lastTick: 4, version: 4 } },
        { row: 0, col: 1, cell: { owner: 'blue', energy: 5, lastTick: 4, version: 1 } },
      ],
      serverTime: SERVER_MS,
    })
    expect(move[0]).not.toHaveProperty('saved') // no modifica lo que recibe
  })

  it('conflicto en la primera casilla: no se aplica nada', async () => {
    conflictResponse()
    const error = await client.applyMove('g1', move).catch((e) => e)
    expect(error).toMatchObject({ status: 409, code: GAME_ERROR.MOVE_CONFLICT, details: { row: 0, col: 0 }, reverted: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('fallo a medias por conflicto: deshace la primera con before y version + 2', async () => {
    respond([saved(0, 0, { ...move[0].after, version: 4 })])
    conflictResponse()
    respond([saved(0, 0, { ...move[0].before, version: 5 })])
    const error = await client.applyMove('g1', move).catch((e) => e)

    expect(error).toMatchObject({ code: GAME_ERROR.MOVE_CONFLICT, details: { row: 0, col: 1 }, reverted: true })
    const revert = call(2)
    expect(revert.method).toBe('PATCH')
    expect(revert.params.get('row_index')).toBe('eq.0')
    expect(revert.params.get('col_index')).toBe('eq.0')
    expect(revert.params.get('version')).toBe('eq.4')
    expect(revert.body).toEqual({ owner: 'blue', energy: 10, last_tick: 2, version: 5 })
  })

  it('fallo a medias por error de red: deshace la primera y propaga el error original', async () => {
    respond([saved(0, 0, { ...move[0].after, version: 4 })])
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    respond([saved(0, 0, { ...move[0].before, version: 5 })])
    const error = await client.applyMove('g1', move).catch((e) => e)
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR', reverted: true })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('error en la primera casilla (por ejemplo, partida terminada o sin permiso): nada que deshacer', async () => {
    respond({ code: '42501', message: 'permission denied for table cells' }, { status: 403 })
    const error = await client.applyMove('g1', move).catch((e) => e)
    expect(error).toMatchObject({ status: 403, code: '42501', reverted: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('si al deshacer otro jugador ya ha cambiado la casilla: MOVE_PARTIAL', async () => {
    respond([saved(0, 0, { ...move[0].after, version: 4 })])
    conflictResponse()
    respond([]) // la versión ya no es 4
    const error = await client.applyMove('g1', move).catch((e) => e)
    expect(error).toMatchObject({
      status: 409,
      code: GAME_ERROR.MOVE_PARTIAL,
      reverted: false,
      details: { applied: [{ row: 0, col: 0 }] },
    })
    expect(error.cause).toMatchObject({ code: GAME_ERROR.MOVE_CONFLICT })
  })

  it('si la reversión falla por red: MOVE_PARTIAL', async () => {
    respond([saved(0, 0, { ...move[0].after, version: 4 })])
    respond({ message: 'boom' }, { status: 500 })
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const error = await client.applyMove('g1', move).catch((e) => e)
    expect(error).toMatchObject({ code: GAME_ERROR.MOVE_PARTIAL, reverted: false })
    expect(error.cause).toMatchObject({ status: 500 })
  })

  it('con más casillas deshace las aplicadas en orden inverso', async () => {
    const three = [...move, { row: 0, col: 2, before: before('neutral', 2, 7), after: { owner: 'blue', energy: 1, lastTick: 4, version: 7 } }]
    respond([saved(0, 0, { ...move[0].after, version: 4 })])
    respond([saved(0, 1, { ...move[1].after, version: 1 })])
    conflictResponse()
    respond([saved(0, 1, { ...move[1].before, version: 2 })])
    respond([saved(0, 0, { ...move[0].before, version: 5 })])
    const error = await client.applyMove('g1', three).catch((e) => e)
    expect(error.reverted).toBe(true)
    expect([call(3), call(4)].map((c) => [c.params.get('col_index'), c.params.get('version'), c.body.version])).toEqual([
      ['eq.1', 'eq.1', 2],
      ['eq.0', 'eq.4', 5],
    ])
  })

  it('rechaza una lista vacía sin llamar al servidor', async () => {
    await expect(client.applyMove('g1', [])).rejects.toThrow(TypeError)
    await expect(client.applyMove('g1')).rejects.toThrow(/al menos una casilla/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('finishGame y saveResults', () => {
  const results = [
    { userId: ME, position: 1, score: 46 },
    { userId: RIVAL, position: 2, score: 44 },
  ]

  it('cierra con status=eq.playing y escribe el resultado de cada jugador', async () => {
    respond([gameRow({ status: 'finished', starts_at: iso(NOW), ends_at: iso(NOW + 90_000) })])
    respond(undefined, { status: 204 })
    respond(undefined, { status: 204 })
    const result = await client.finishGame('g1', results)

    const close = call(0)
    expect(close.method).toBe('PATCH')
    expect(close.path).toBe('/rest/v1/games')
    expect(close.params.get('id')).toBe('eq.g1')
    expect(close.params.get('status')).toBe('eq.playing')
    expect(close.body).toEqual({ status: 'finished' })

    const first = call(1)
    expect(first.path).toBe('/rest/v1/game_players')
    expect(first.params.get('game_id')).toBe('eq.g1')
    expect(first.params.get('user_id')).toBe(`eq.${ME}`)
    expect(first.params.get('final_position')).toBe('is.null')
    expect(first.body).toEqual({ final_position: 1, final_score: 46 })
    expect(first.headers.Prefer).toBe('return=minimal')
    expect(call(2).body).toEqual({ final_position: 2, final_score: 44 })
    expect(result).toMatchObject({ closed: true, game: { status: 'finished' } })
  })

  it('si otro jugador ya la ha cerrado, no escribe nada', async () => {
    respond([])
    expect(await client.finishGame('g1', results)).toEqual({ closed: false, game: null })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('propaga los errores al escribir el resultado', async () => {
    respond([gameRow({ status: 'finished' })])
    respond({ code: '42501', message: 'new row violates row-level security policy' }, { status: 403 })
    await expect(client.finishGame('g1', results)).rejects.toMatchObject({ status: 403 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('saveResults sirve para completar un resultado a medias', async () => {
    respond(undefined, { status: 204 })
    await client.saveResults('g1', [results[1]])
    expect(call(0).params.get('user_id')).toBe(`eq.${RIVAL}`)
  })
})

describe('todos contra todos: eliminaciones y cierre', () => {
  it('eliminationOrder ordena los eliminados del primero al último', () => {
    const players = [
      { color: 'blue', eliminatedAt: null },
      { color: 'purple', eliminatedAt: NOW + 30_000 },
      { color: 'orange', eliminatedAt: NOW + 10_000 },
      { color: 'pink', eliminatedAt: NOW + 20_000 },
    ]
    expect(eliminationOrder(players)).toEqual(['orange', 'pink', 'purple'])
    expect(eliminationOrder([{ color: 'blue', eliminatedAt: null }])).toEqual([])
  })

  it('markEliminated guarda eliminated_at con el filtro eliminated_at=is.null', async () => {
    respond([{ user_id: RIVAL, eliminated_at: iso(NOW) }])
    const result = await client.markEliminated('g1', RIVAL, NOW)
    const { method, path, params, body, headers } = call(0)
    expect(method).toBe('PATCH')
    expect(path).toBe('/rest/v1/game_players')
    expect(params.get('game_id')).toBe('eq.g1')
    expect(params.get('user_id')).toBe(`eq.${RIVAL}`)
    expect(params.get('eliminated_at')).toBe('is.null')
    expect(body).toEqual({ eliminated_at: iso(NOW) })
    expect(headers.Prefer).toBe('return=representation')
    expect(result).toEqual({ marked: true })
  })

  it('eliminación única: si otro cliente ya la guardó, no cambia nada', async () => {
    respond([])
    expect(await client.markEliminated('g1', RIVAL, NOW + 500)).toEqual({ marked: false })
  })

  it('markEliminated propaga los errores (por ejemplo, partida ya cerrada)', async () => {
    respond({ code: '42501', message: 'new row violates row-level security policy' }, { status: 403 })
    await expect(client.markEliminated('g1', RIVAL, NOW)).rejects.toMatchObject({ status: 403 })
  })

  it('cierre con 4 jugadores: escribe las cuatro posiciones, también las compartidas', async () => {
    const results = [
      { userId: 'a', position: 1, score: 52 },
      { userId: 'b', position: 1, score: 52 },
      { userId: 'c', position: 3, score: 31 },
      { userId: 'd', position: 4, score: 0 },
    ]
    respond([gameRow({ mode: 'ffa', board_size: 9, max_players: 4, status: 'finished' })])
    for (let i = 0; i < 4; i++) respond(undefined, { status: 204 })
    const result = await client.finishGame('g1', results)
    expect(result.closed).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(5)
    expect([1, 2, 3, 4].map((i) => [call(i).params.get('user_id'), call(i).body])).toEqual([
      ['eq.a', { final_position: 1, final_score: 52 }],
      ['eq.b', { final_position: 1, final_score: 52 }],
      ['eq.c', { final_position: 3, final_score: 31 }],
      ['eq.d', { final_position: 4, final_score: 0 }],
    ])
  })

  it('cierre único con 4 jugadores: el segundo cliente no escribe resultados', async () => {
    respond([])
    const result = await client.finishGame('g1', [{ userId: 'a', position: 1, score: 10 }])
    expect(result).toEqual({ closed: false, game: null })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
