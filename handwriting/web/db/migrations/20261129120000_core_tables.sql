-- Manuscrit SaaS — tables de base.
-- Les politiques RLS et les privilèges sont dans la migration suivante (20261129120100_rls_grants.sql) : ne jamais déployer
-- celle-ci sans l'autre.
--
-- Principe : les tables sensibles (abonnements, paiements, usage, conversions…) ne sont JAMAIS écrites par le navigateur.
-- Elles sont écrites par le serveur (rôle service_role) après vérification ; l'utilisateur ne peut que LIRE ses propres lignes.

-- ============================================================================================================
-- Utilitaires
-- ============================================================================================================
create function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ============================================================================================================
-- Offres (synchronisées depuis src/config/plans.ts par public.sync_plans — source unique de vérité : le code)
-- ============================================================================================================
create table public.plans (
  id text primary key check (id ~ '^[a-z][a-z0-9_]{1,31}$'),
  name text not null check (char_length(name) between 1 and 40),
  price_cents integer not null check (price_cents >= 0),
  currency text not null default 'eur' check (currency ~ '^[a-z]{3}$'),
  pages_per_day integer check (pages_per_day is null or pages_per_day > 0),
  pages_per_month integer check (pages_per_month is null or pages_per_month > 0),
  max_pages_per_document integer not null check (max_pages_per_document between 1 and 500),
  history_days integer not null check (history_days between 1 and 3650),
  priority integer not null default 0 check (priority between 0 and 100),
  max_custom_handwritings integer not null default 0 check (max_custom_handwritings between 0 and 50),
  sort integer not null default 0,
  features jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  -- une offre a UNE fenêtre de quota : au jour (gratuit) ou à la période de facturation (payant)
  constraint plans_one_window check ((pages_per_day is not null) <> (pages_per_month is not null))
);

-- ============================================================================================================
-- Profils (1:1 avec auth.users) et administrateurs
-- ============================================================================================================
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) <= 80),
  locale text not null default 'en' check (locale in ('en', 'fr')),
  marketing_opt_in boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();

-- Rôle admin HORS de profiles : une colonne modifiable par l'utilisateur serait une élévation de privilège.
create table public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles (id, display_name, locale)
  values (
    new.id,
    nullif(left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 80), ''),
    case when new.raw_user_meta_data ->> 'locale' in ('en', 'fr') then new.raw_user_meta_data ->> 'locale' else 'en' end
  )
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ============================================================================================================
-- Facturation (écrite UNIQUEMENT par les webhooks Stripe vérifiés, via le serveur)
-- ============================================================================================================
create table public.billing_customers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  stripe_customer_id text not null unique,
  created_at timestamptz not null default now()
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id text not null references public.plans (id),
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused')),
  stripe_customer_id text not null,
  stripe_subscription_id text not null unique,
  current_period_start timestamptz not null,
  current_period_end timestamptz not null,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  past_due_since timestamptz,
  unit_amount_cents integer check (unit_amount_cents is null or unit_amount_cents >= 0),
  currency text check (currency is null or currency ~ '^[a-z]{3}$'),
  -- horodatage Stripe (secondes) du dernier événement appliqué : un événement plus ancien n'écrase jamais un plus récent
  last_event_created bigint not null default 0,
  updated_at timestamptz not null default now()
);
create index subscriptions_user_idx on public.subscriptions (user_id);
-- au plus UN abonnement « vivant » par utilisateur (un 2e serait une anomalie ou un abus)
create unique index subscriptions_one_live_per_user on public.subscriptions (user_id) where status in ('trialing', 'active', 'past_due');
create trigger subscriptions_updated_at before update on public.subscriptions for each row execute function public.set_updated_at();

-- Journal d'idempotence des webhooks : on stocke des MÉTADONNÉES uniquement (pas la charge utile : données personnelles).
create table public.stripe_events (
  id text primary key,
  type text not null,
  stripe_created bigint not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  status text not null default 'received' check (status in ('received', 'processed', 'failed', 'ignored')),
  attempts integer not null default 0,
  error text check (error is null or char_length(error) <= 500)
);

-- Factures : conservées à la suppression du compte (obligation comptable) mais détachées de la personne.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  stripe_invoice_id text not null unique,
  stripe_customer_id text,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  status text not null check (status in ('draft', 'open', 'paid', 'uncollectible', 'void', 'failed')),
  period_start timestamptz,
  period_end timestamptz,
  paid_at timestamptz,
  hosted_invoice_url text check (hosted_invoice_url is null or hosted_invoice_url like 'https://%'),
  created_at timestamptz not null default now()
);
create index payments_user_idx on public.payments (user_id, created_at desc);

-- ============================================================================================================
-- Contenu de l'utilisateur
-- ============================================================================================================
-- Textes enregistrés pour être rouverts dans le convertisseur (suppression possible à tout moment).
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) <= 200000),
  params jsonb not null default '{}'::jsonb check (octet_length(params::text) <= 20000),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index documents_user_idx on public.documents (user_id, updated_at desc);
create index documents_expiry_idx on public.documents (expires_at);
create trigger documents_updated_at before update on public.documents for each row execute function public.set_updated_at();

-- « Mon écriture » : jeu de glyphes extrait de la feuille de l'utilisateur. Écrit UNIQUEMENT par le serveur, qui valide
-- (validateGlyphSet) ; le rendu le revalide à chaque chargement. La photo ne quitte jamais l'appareil.
create table public.custom_handwritings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  glyphs jsonb not null check (octet_length(glyphs::text) <= 450000),
  pen_width_mm real check (pen_width_mm is null or pen_width_mm between 0.1 and 3),
  engine_version text not null,
  consent_at timestamptz not null,               -- case « c'est mon écriture, ou j'ai l'accord de son auteur »
  created_at timestamptz not null default now()
);
create index custom_handwritings_user_idx on public.custom_handwritings (user_id, created_at desc);

-- ============================================================================================================
-- Conversions et file de rendu
-- ============================================================================================================
create table public.conversions (
  id uuid primary key,                           -- fourni par le serveur : sert de clé d'idempotence du quota
  user_id uuid not null references auth.users (id) on delete cascade,
  title text check (title is null or char_length(title) <= 120),
  status text not null default 'queued' check (status in ('queued', 'rendering', 'done', 'failed', 'canceled', 'expired')),
  pages integer not null check (pages between 1 and 500),
  params jsonb not null check (octet_length(params::text) <= 20000),
  seed text not null check (char_length(seed) between 1 and 64),
  engine_version text not null,
  text_chars integer not null check (text_chars >= 0),
  priority integer not null default 0,
  error_code text check (error_code is null or char_length(error_code) <= 80),
  bytes bigint not null default 0,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  expires_at timestamptz not null
);
create index conversions_user_idx on public.conversions (user_id, created_at desc);
create index conversions_queue_idx on public.conversions (priority desc, created_at) where status in ('queued', 'rendering');
create index conversions_expiry_idx on public.conversions (expires_at) where status <> 'expired';

create table public.conversion_pages (
  conversion_id uuid not null references public.conversions (id) on delete cascade,
  idx integer not null check (idx >= 0),
  status text not null default 'queued' check (status in ('queued', 'rendering', 'done', 'failed')),
  attempts integer not null default 0,
  claimed_at timestamptz,
  storage_path text,
  width integer,
  height integer,
  bytes integer,
  primary key (conversion_id, idx)
);
create index conversion_pages_status_idx on public.conversion_pages (status, claimed_at);

-- ============================================================================================================
-- Quotas : compteurs par fenêtre + journal immuable (idempotence et remboursements)
-- ============================================================================================================
create table public.usage_tracking (
  user_id uuid not null references auth.users (id) on delete cascade,
  window_kind text not null check (window_kind in ('day', 'period')),
  window_key text not null,
  used integer not null default 0 check (used >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, window_kind, window_key)
);

-- Pas de clé étrangère vers conversions : supprimer une conversion de son historique ne rend JAMAIS de crédit.
create table public.usage_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  conversion_id uuid not null,
  kind text not null check (kind in ('consume', 'refund')),
  pages integer not null check (pages > 0),
  window_kind text not null check (window_kind in ('day', 'period')),
  window_key text not null,
  plan_id text not null,
  created_at timestamptz not null default now(),
  unique (conversion_id, kind)
);
create index usage_events_user_idx on public.usage_events (user_id, created_at desc);

-- ============================================================================================================
-- Sécurité et exploitation (serveur uniquement)
-- ============================================================================================================
create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);

create table public.app_errors (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  source text not null check (char_length(source) <= 80),
  level text not null default 'error' check (level in ('info', 'warn', 'error', 'fatal')),
  message text not null check (char_length(message) <= 2000),
  context jsonb check (context is null or octet_length(context::text) <= 8000),
  user_id uuid references auth.users (id) on delete set null,
  fingerprint text check (fingerprint is null or char_length(fingerprint) <= 64)
);
create index app_errors_created_idx on public.app_errors (created_at desc);

create table public.audit_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor uuid references auth.users (id) on delete set null,
  action text not null check (char_length(action) <= 80),
  target_user uuid references auth.users (id) on delete set null,
  details jsonb check (details is null or octet_length(details::text) <= 8000)
);
create index audit_log_created_idx on public.audit_log (created_at desc);
