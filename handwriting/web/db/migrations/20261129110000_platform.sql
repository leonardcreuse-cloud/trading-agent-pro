-- ============================================================================================================
-- Plateforme : ce dont les migrations suivantes ont besoin, sur N'IMPORTE QUEL Postgres ≥ 15
-- (Neon / Vercel Postgres, local, CI). Aucune dépendance à Supabase.
--
--   * rôles `anon`, `authenticated`, `service_role` (sans connexion) : le serveur ouvre UNE connexion (propriétaire des tables) et,
--     pour lire « comme un utilisateur », bascule dans une transaction avec `set local role authenticated` + `app.user_id`
--     (voir src/lib/db.ts). Les politiques RLS s'appliquent alors exactement comme avant.
--   * schéma `auth` : `auth.users` (identités) et `auth.uid()` = identifiant de l'utilisateur de la transaction en cours.
--     La bibliothèque d'authentification (jalon J5) écrit dans `auth.users`.
-- ============================================================================================================
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    begin
      create role service_role nologin bypassrls;
    exception when insufficient_privilege then
      -- hébergeur qui interdit BYPASSRLS aux rôles créés en SQL : sans conséquence, le serveur utilise la connexion propriétaire
      -- (le propriétaire contourne la RLS) et `service_role` ne sert qu'aux droits d'exécution des fonctions.
      create role service_role nologin;
    end;
  end if;
  -- le rôle de connexion doit pouvoir basculer vers ces rôles (`set local role …`)
  begin
    execute format('grant anon, authenticated, service_role to %I', current_user);
  exception when others then
    raise notice 'impossible d''accorder les rôles à % : %', current_user, sqlerrm;
  end;
end $$;

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists auth_users_email_lower_key on auth.users (lower(email));

-- Identité de la transaction en cours, posée par le serveur après authentification : `set_config('app.user_id', …, true)`.
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

revoke all on schema auth from public;
revoke all on table auth.users from public;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
