-- ============================================================================================================
-- Authentification (Better Auth, jalon J5) : ses tables vivent dans le schéma `auth`, à côté de `auth.users` déjà référencée par toutes les
-- tables de l'application (clés étrangères, cascade à la suppression du compte). AUCUN droit pour anon / authenticated / service_role :
-- ces tables contiennent des empreintes de mots de passe et des jetons ; seule la connexion serveur (propriétaire) y accède.
-- ============================================================================================================
alter table auth.users add column if not exists name text not null default '';
alter table auth.users add column if not exists email_verified boolean not null default false;
alter table auth.users add column if not exists image text;
alter table auth.users add column if not exists updated_at timestamptz not null default now();
-- la colonne initiale « email_confirmed_at » (jamais utilisée) est remplacée par email_verified
alter table auth.users drop column if exists email_confirmed_at;

create table auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  token text not null unique,
  expires_at timestamptz not null,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index auth_sessions_user_idx on auth.sessions (user_id);
create index auth_sessions_expires_idx on auth.sessions (expires_at);

create table auth.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id text not null,
  provider_id text not null,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider_id, account_id)
);
create index auth_accounts_user_idx on auth.accounts (user_id);

create table auth.verifications (
  id uuid primary key default gen_random_uuid(),
  identifier text not null,
  value text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index auth_verifications_identifier_idx on auth.verifications (identifier);

alter table auth.users enable row level security;
alter table auth.sessions enable row level security;
alter table auth.accounts enable row level security;
alter table auth.verifications enable row level security;
revoke all on table auth.users, auth.sessions, auth.accounts, auth.verifications from public, anon, authenticated, service_role;

-- le profil reprend le nom saisi à l'inscription
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles (id, display_name, locale)
  values (
    new.id,
    nullif(left(coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), nullif(new.name, '')), 80), ''),
    case when new.raw_user_meta_data ->> 'locale' in ('en', 'fr') then new.raw_user_meta_data ->> 'locale' else 'en' end
  )
  on conflict (id) do nothing;
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated, service_role;
