-- =====================================================================================
-- NumWars · Esquema de la base de datos (propuesta v1.2, sección 11)
--
-- Modos: duel (7 × 7, 2 jugadores) y ffa, todos contra todos (9 × 9, 4 jugadores).
-- Las reglas del juego NO están aquí: se validan en el cliente (src/game/). La base de
-- datos solo garantiza la integridad de los datos y quién puede leer o escribir qué.
--
-- Pensado para ejecutarse una vez sobre un proyecto vacío (SQL Editor o migración).
-- =====================================================================================


-- -------------------------------------------------------------------------------------
-- Esquema privado para funciones auxiliares de RLS.
-- No está expuesto en la API REST (solo lo está `public`), así que nadie puede llamar
-- a estas funciones por HTTP; solo las usan las políticas.
-- -------------------------------------------------------------------------------------
create schema if not exists private;


-- =====================================================================================
-- TABLAS
-- =====================================================================================

-- Perfil público de cada usuario (1:1 con auth.users).
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  username   text not null check (char_length(username) between 3 and 20),
  created_at timestamptz not null default now()
);

-- Nombres únicos sin distinguir mayúsculas (Pablo = pablo).
create unique index profiles_username_key on public.profiles (lower(username));


-- Una fila por partida (sala).
create table public.games (
  id          uuid primary key default gen_random_uuid(),
  mode        text not null check (mode in ('duel', 'ffa')),
  board_size  smallint not null,
  max_players smallint not null,
  host_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  status      text not null default 'waiting' check (status in ('waiting', 'playing', 'finished')),
  created_at  timestamptz not null default now(),
  starts_at   timestamptz,
  ends_at     timestamptz,

  -- Cada modo tiene su tamaño de tablero y su número de jugadores.
  constraint games_mode_config check (
    (mode = 'duel' and board_size = 7 and max_players = 2) or
    (mode = 'ffa'  and board_size = 9 and max_players = 4)
  ),
  -- Una partida en juego o terminada tiene inicio y fin.
  constraint games_times_when_started check (
    status = 'waiting' or (starts_at is not null and ends_at is not null)
  ),
  -- Si hay horas, la duración es la del modo: 90 s en duel y 120 s en ffa.
  constraint games_duration check (
    (starts_at is null and ends_at is null) or
    ends_at = starts_at + case mode when 'duel' then interval '90 seconds'
                                    else interval '120 seconds' end
  ),
  -- Necesaria para la clave foránea compuesta de cells (game_id, board_size).
  constraint games_id_board_size_key unique (id, board_size)
);


-- Una fila por jugador y partida: sirve igual para 2 que para 4 jugadores y guarda
-- el resultado individual de cada uno.
create table public.game_players (
  game_id        uuid not null references public.games (id) on delete cascade,
  user_id        uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  seat           smallint not null check (seat between 0 and 3),
  color          text not null check (color in ('blue', 'purple', 'orange', 'pink')),
  joined_at      timestamptz not null default now(),
  eliminated_at  timestamptz,
  final_position smallint check (final_position between 1 and 4),
  final_score    integer check (final_score >= 0),

  primary key (game_id, user_id),
  -- Dos jugadores no pueden ocupar el mismo asiento: si entran a la vez, solo uno gana.
  constraint game_players_seat_key unique (game_id, seat),
  -- El asiento fija el color (y la esquina): 0 azul, 1 violeta, 2 naranja, 3 rosa.
  constraint game_players_seat_color check (
    (seat = 0 and color = 'blue')   or
    (seat = 1 and color = 'purple') or
    (seat = 2 and color = 'orange') or
    (seat = 3 and color = 'pink')
  )
);


-- Una fila por casilla: 49 (duel) o 81 (ffa) por partida.
-- board_size se repite aquí para poder comprobar las coordenadas con un CHECK: la clave
-- foránea compuesta garantiza que coincide con el de la partida.
create table public.cells (
  game_id    uuid not null,
  board_size smallint not null,
  row_index  smallint not null,
  col_index  smallint not null,
  owner      text not null default 'neutral'
             check (owner in ('neutral', 'blue', 'purple', 'orange', 'pink')),
  energy     smallint not null check (energy between 1 and 15),
  last_tick  integer not null default 0 check (last_tick >= 0),
  version    integer not null default 0 check (version >= 0),

  primary key (game_id, row_index, col_index),
  foreign key (game_id, board_size) references public.games (id, board_size) on delete cascade,
  -- Coordenadas entre 0 y board_size - 1.
  constraint cells_coordinates check (
    row_index between 0 and board_size - 1 and
    col_index between 0 and board_size - 1
  ),
  -- En duel (7 × 7) solo existen azul y naranja.
  constraint cells_owner_in_mode check (
    board_size = 9 or owner in ('neutral', 'blue', 'orange')
  )
);


-- =====================================================================================
-- ÍNDICES
-- Las claves primarias ya indexan game_players (game_id, ...) y cells (game_id, ...).
-- =====================================================================================

-- Lobby: partidas en espera, las más recientes primero.
create index games_status_created_at_idx on public.games (status, created_at desc);
-- Clave foránea host_id (borrados en cascada y "mis salas").
create index games_host_id_idx on public.games (host_id);
-- "Mis partidas" y comprobaciones de RLS por usuario.
create index game_players_user_id_idx on public.game_players (user_id);


-- =====================================================================================
-- PERFIL AUTOMÁTICO AL REGISTRARSE
-- Con la confirmación de correo activada, el usuario no tiene sesión justo después del
-- registro y no podría insertar su perfil: lo crea este trigger con el nombre enviado
-- en options.data.username al llamar a /auth/v1/signup.
-- =====================================================================================

create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, username)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'username'), ''),
             'jugador_' || left(new.id::text, 8))
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();


-- =====================================================================================
-- FUNCIONES AUXILIARES DE RLS
-- SECURITY DEFINER para que las políticas de game_players puedan consultar la propia
-- game_players sin recursión infinita de RLS. search_path vacío para que no se puedan
-- suplantar tablas o funciones.
-- =====================================================================================

-- ¿El usuario actual es jugador de la partida?
create function private.is_game_player(p_game_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.game_players
    where game_id = p_game_id and user_id = (select auth.uid())
  );
$$;

-- Estado de la partida ('waiting', 'playing', 'finished') o null si no existe.
create function private.game_status(p_game_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select status from public.games where id = p_game_id;
$$;

-- ¿La partida está en espera y le queda algún asiento libre?
create function private.game_open(p_game_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select g.status = 'waiting'
       and (select count(*) from public.game_players gp where gp.game_id = g.id) < g.max_players
    from public.games g
    where g.id = p_game_id
  ), false);
$$;

-- Número de jugadores apuntados a la partida.
create function private.player_count(p_game_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.game_players where game_id = p_game_id;
$$;

-- ¿El asiento existe en el modo de la partida? El duelo solo usa 0 (azul) y 2 (naranja),
-- para que azul y naranja empiecen en esquinas opuestas; ffa usa 0-3.
create function private.seat_in_mode(p_game_id uuid, p_seat smallint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case g.mode when 'duel' then p_seat in (0, 2) else p_seat between 0 and 3 end
    from public.games g
    where g.id = p_game_id
  ), false);
$$;

revoke all on function private.is_game_player(uuid), private.game_status(uuid),
  private.game_open(uuid), private.player_count(uuid), private.seat_in_mode(uuid, smallint)
  from public;
grant usage on schema private to authenticated;
grant execute on function private.is_game_player(uuid), private.game_status(uuid),
  private.game_open(uuid), private.player_count(uuid), private.seat_in_mode(uuid, smallint)
  to authenticated;


-- =====================================================================================
-- PERMISOS POR COLUMNA
-- Además de RLS (qué filas), se limita qué columnas se pueden modificar. Así un jugador
-- no puede cambiar, por ejemplo, el modo de una partida o el asiento de otro.
-- Los usuarios anónimos (sin sesión) no tienen acceso a nada.
-- =====================================================================================

revoke all on public.profiles, public.games, public.game_players, public.cells from anon;

-- Permisos de tabla de los usuarios con sesión. Los proyectos nuevos de Supabase no los
-- conceden por defecto: sin ellos Postgres responde "permission denied" (42501) antes
-- de llegar a RLS. Qué filas se pueden leer o escribir lo deciden las políticas.
grant select on public.profiles, public.games, public.game_players, public.cells to authenticated;
grant insert on public.games, public.game_players, public.cells to authenticated;
grant delete on public.game_players to authenticated;
-- TRUNCATE se salta RLS: nadie lo necesita desde el cliente.
revoke truncate on public.profiles, public.games, public.game_players, public.cells from authenticated;

revoke update on public.profiles from authenticated;
grant update (username) on public.profiles to authenticated;

revoke update on public.games from authenticated;
grant update (status, starts_at, ends_at) on public.games to authenticated;

revoke update on public.game_players from authenticated;
grant update (eliminated_at, final_position, final_score) on public.game_players to authenticated;

revoke update on public.cells from authenticated;
grant update (owner, energy, last_tick, version) on public.cells to authenticated;


-- =====================================================================================
-- ROW LEVEL SECURITY
-- Con RLS activado, todo lo que no permita una política está prohibido.
-- =====================================================================================

alter table public.profiles     enable row level security;
alter table public.games        enable row level security;
alter table public.game_players enable row level security;
alter table public.cells        enable row level security;


-- ---------------------------------------- profiles ----------------------------------

-- Protege: que solo los usuarios con sesión vean los nombres (lobby, ranking, rivales).
-- Los perfiles solo contienen el nombre visible, así que todos pueden leerlos.
create policy "profiles: lectura para autenticados"
  on public.profiles for select
  to authenticated
  using (true);

-- Protege: que nadie cambie el nombre de otro usuario. Solo se puede modificar la fila
-- propia y no se puede "mover" a otro id. (La inserción la hace el trigger de registro
-- y el borrado llega en cascada desde auth.users.)
create policy "profiles: cada uno modifica el suyo"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));


-- ---------------------------------------- games -------------------------------------

-- Protege: el lobby. Cualquier usuario con sesión ve las salas que esperan rivales,
-- pero no las partidas en juego de otros.
create policy "games: salas en espera visibles para autenticados"
  on public.games for select
  to authenticated
  using (status = 'waiting');

-- Protege: que cada jugador vea sus propias partidas en cualquier estado (necesario
-- para jugar y para ver el resultado).
create policy "games: los jugadores ven su partida"
  on public.games for select
  to authenticated
  using ((select private.is_game_player(id)));

-- Protege: el ranking y los resultados. Las partidas terminadas son públicas para los
-- autenticados porque la vista ranking (security_invoker) las necesita para contar
-- victorias de todos los usuarios. Solo exponen modo y horas, nada privado.
create policy "games: partidas terminadas visibles para autenticados"
  on public.games for select
  to authenticated
  using (status = 'finished');

-- Protege: que nadie cree salas en nombre de otro ni salas ya empezadas. La sala se
-- crea en espera, sin horas y con el usuario actual como anfitrión.
create policy "games: crear la propia sala"
  on public.games for insert
  to authenticated
  with check (
    host_id = (select auth.uid())
    and status = 'waiting'
    and starts_at is null
    and ends_at is null
  );

-- Protege: que solo los jugadores cambien su partida (empezarla al llenarse, cerrarla
-- al acabar), que no se pueda empezar con asientos libres y que una partida terminada
-- ya no se pueda tocar: los resultados no se modifican una vez cerrados, y una partida
-- nunca vuelve a 'waiting'.
-- Las columnas modificables (status, starts_at, ends_at) las limitan los GRANT.
create policy "games: solo los jugadores la modifican"
  on public.games for update
  to authenticated
  using ((select private.is_game_player(id)) and status <> 'finished')
  with check (
    (select private.is_game_player(id))
    and (
      status = 'finished'
      or (status = 'playing' and (select private.player_count(id)) = max_players)
    )
  );


-- ---------------------------------------- game_players ------------------------------

-- Protege: que solo los autenticados vean quién juega en cada sala (ocupación 1/2,
-- rivales, clasificación). La vista ranking también la necesita.
create policy "game_players: lectura para autenticados"
  on public.game_players for select
  to authenticated
  using (true);

-- Protege: que nadie apunte a otro usuario a una partida, ni entre en una sala que ya
-- ha empezado o está llena, ni use un asiento que no existe en el modo (en duel solo
-- 0 y 2). Que dos jugadores no cojan el mismo asiento lo garantiza la restricción única.
create policy "game_players: unirse a una sala abierta"
  on public.game_players for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and (select private.game_open(game_id))
    and (select private.seat_in_mode(game_id, seat))
    and eliminated_at is null
    and final_position is null
    and final_score is null
  );

-- Protege: que un jugador solo pueda salir él mismo de una sala, y solo mientras está
-- en espera y no está llena (cuando se llena, la partida empieza).
create policy "game_players: salir de una sala abierta"
  on public.game_players for delete
  to authenticated
  using (
    user_id = (select auth.uid())
    and (select private.game_open(game_id))
  );

-- Protege: que solo los jugadores de la partida escriban las eliminaciones y el
-- resultado, que la posición y la puntuación finales solo se escriban con la partida
-- terminada y que, una vez escrita la posición, la fila ya no cambie (resultado
-- registrado una única vez).
-- Las columnas modificables (eliminated_at, final_position, final_score) las limitan
-- los GRANT.
create policy "game_players: los jugadores escriben el resultado"
  on public.game_players for update
  to authenticated
  using (
    (select private.is_game_player(game_id))
    and final_position is null
  )
  with check (
    (select private.is_game_player(game_id))
    and (
      (final_position is null and final_score is null)
      or (select private.game_status(game_id)) = 'finished'
    )
  );


-- ---------------------------------------- cells -------------------------------------

-- Protege: el tablero de cada partida. Solo lo ven sus jugadores (también vale para
-- Realtime: Postgres Changes solo envía las filas que el usuario puede leer).
create policy "cells: los jugadores ven su tablero"
  on public.cells for select
  to authenticated
  using ((select private.is_game_player(game_id)));

-- Protege: que solo un jugador de la sala cree las casillas, y solo mientras la sala
-- está en espera (el anfitrión inserta las 49 u 81 casillas al crearla).
create policy "cells: los jugadores crean el tablero de su sala"
  on public.cells for insert
  to authenticated
  with check (
    (select private.is_game_player(game_id))
    and (select private.game_status(game_id)) = 'waiting'
  );

-- Protege: que solo los jugadores de la partida muevan, y solo mientras se juega.
-- Las columnas modificables (owner, energy, last_tick, version) las limitan los GRANT;
-- el control de versión lo hace el cliente con el filtro version=eq.N en el PATCH.
create policy "cells: los jugadores modifican su tablero"
  on public.cells for update
  to authenticated
  using (
    (select private.is_game_player(game_id))
    and (select private.game_status(game_id)) = 'playing'
  )
  with check ((select private.is_game_player(game_id)));


-- =====================================================================================
-- RANKING POR MODO
-- Calculado a partir de game_players de las partidas terminadas: no hay tabla de
-- estadísticas. Victoria = posición 1 en solitario; empate = posición 1 compartida;
-- derrota = cualquier otra posición.
-- security_invoker: la vista aplica la RLS del usuario que consulta (no la del dueño).
-- El orden lo pide el cliente: ?order=wins.desc,win_rate.desc,username.asc
-- =====================================================================================

create view public.ranking
with (security_invoker = true)
as
with results as (
  select
    g.mode,
    gp.user_id,
    gp.final_position,
    count(*) over (partition by gp.game_id, gp.final_position) as players_in_position
  from public.game_players gp
  join public.games g on g.id = gp.game_id
  where g.status = 'finished'
    and gp.final_position is not null
)
select
  r.mode,
  p.id       as user_id,
  p.username,
  count(*) filter (where r.final_position = 1 and r.players_in_position = 1) as wins,
  count(*) filter (where r.final_position > 1)                               as losses,
  count(*) filter (where r.final_position = 1 and r.players_in_position > 1) as draws,
  count(*)                                                                   as played,
  round(
    count(*) filter (where r.final_position = 1 and r.players_in_position = 1)::numeric
      / count(*),
    3
  ) as win_rate
from results r
join public.profiles p on p.id = r.user_id
group by r.mode, p.id, p.username;

revoke all on public.ranking from anon;
grant select on public.ranking to authenticated;


-- =====================================================================================
-- REALTIME
-- Postgres Changes sobre cells: cada cliente se suscribe filtrando por game_id y recibe
-- solo las casillas que cambian (y solo si RLS le deja leerlas).
-- =====================================================================================

alter publication supabase_realtime add table public.cells;

-- Ocupación de las salas en tiempo real en el lobby (1/4, 2/4...): cada vez que un
-- jugador entra o sale de una sala llega un evento. game_players es legible para todos
-- los usuarios con sesión (ver su política de SELECT), así que no se expone nada nuevo.
alter publication supabase_realtime add table public.game_players;
