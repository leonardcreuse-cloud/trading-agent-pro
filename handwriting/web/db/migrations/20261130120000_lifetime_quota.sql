-- Calamo — quota « à vie » : l'offre gratuite donne N pages de bienvenue, UNE SEULE FOIS, sans jamais se renouveler.
--
-- Une troisième fenêtre de quota, 'lifetime', à côté de 'day' et 'period' : un compteur unique par utilisateur, qui ne se remet jamais
-- à zéro. Les migrations déjà appliquées ne sont pas modifiées : tout passe par des contraintes recréées et des `create or replace`
-- (qui conservent les privilèges d'exécution : service_role seulement, sauf my_usage et is_admin — voir le verrouillage final).
--
-- Compatibilité de déploiement : tant que `sync_plans` n'a pas été rejoué avec la nouvelle configuration, l'offre gratuite garde son
-- ancien quota au jour (pages_per_day) ; la contrainte « une seule fenêtre par offre » reste vraie à chaque instant.

-- ============================================================================================================
-- Offres : une troisième fenêtre possible, toujours exactement UNE par offre
-- ============================================================================================================
alter table public.plans add column pages_total integer check (pages_total is null or pages_total > 0);
alter table public.plans drop constraint plans_one_window;
alter table public.plans add constraint plans_one_window check (num_nonnulls(pages_per_day, pages_per_month, pages_total) = 1);

alter table public.usage_tracking drop constraint usage_tracking_window_kind_check;
alter table public.usage_tracking add constraint usage_tracking_window_kind_check check (window_kind in ('day', 'period', 'lifetime'));
alter table public.usage_events drop constraint usage_events_window_kind_check;
alter table public.usage_events add constraint usage_events_window_kind_check check (window_kind in ('day', 'period', 'lifetime'));

-- Les pages déjà consommées sous l'ancien quota gratuit (au jour) comptent dans le total « à vie » : personne ne regagne des pages de
-- bienvenue en passant au nouveau régime. Idempotent (rejouable sans effet).
insert into public.usage_tracking (user_id, window_kind, window_key, used)
select user_id, 'lifetime', 'lifetime', sum(used)::integer
  from public.usage_tracking
 where window_kind = 'day'
 group by user_id
on conflict (user_id, window_kind, window_key) do nothing;

-- ============================================================================================================
-- Droits courants : la fenêtre « à vie » n'a ni début ni fin ; sa clé est constante
-- ============================================================================================================
create or replace function public.current_entitlement(p_user uuid, p_now timestamptz default now())
returns public.entitlement language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  s public.subscriptions%rowtype;
  p public.plans%rowtype;
  e public.entitlement;
  has_sub boolean;
begin
  -- Un abonnement compte tant qu'il est actif (2 jours de tolérance pour le délai du webhook de renouvellement), ou en
  -- impayé pendant 7 jours (période de relance de Stripe) ; ensuite, retour à l'offre gratuite.
  select * into s from public.subscriptions
   where user_id = p_user
     and ((status in ('active', 'trialing') and p_now < current_period_end + interval '2 days')
          or (status = 'past_due' and p_now < coalesce(past_due_since, current_period_start) + interval '7 days'))
   order by current_period_end desc
   limit 1;
  has_sub := found;
  if has_sub then
    select * into p from public.plans where id = s.plan_id;
  end if;
  if not has_sub or p.id is null then
    has_sub := false;
    select * into p from public.plans where id = 'free';
    if p.id is null then
      raise exception 'plan « free » manquant : synchronisez les offres (npm run db:sync-plans)';
    end if;
  end if;

  e.plan_id := p.id;
  e.sub_status := case when has_sub then s.status else null end;
  e.pages_per_day := p.pages_per_day;
  e.pages_per_month := p.pages_per_month;
  e.max_pages_per_document := p.max_pages_per_document;
  e.history_days := p.history_days;
  e.priority := p.priority;
  e.max_custom_handwritings := p.max_custom_handwritings;

  if p.pages_total is not null then
    -- pages de bienvenue : un compteur unique pour toute la vie du compte (jamais remis à zéro, ni par jour ni par mois)
    e.window_kind := 'lifetime';
    e.window_key := 'lifetime';
    e.window_start := null;
    e.window_end := null;
    e.page_limit := p.pages_total;
  elsif p.pages_per_day is not null then
    e.window_kind := 'day';
    e.window_start := date_trunc('day', p_now at time zone 'UTC') at time zone 'UTC';
    e.window_end := e.window_start + interval '1 day';
    e.window_key := to_char(p_now at time zone 'UTC', 'YYYY-MM-DD');
    e.page_limit := p.pages_per_day;
  else
    e.window_kind := 'period';
    if has_sub then
      e.window_start := s.current_period_start;
      e.window_end := s.current_period_end;
      e.window_key := (extract(epoch from s.current_period_start))::bigint::text;
    else   -- offre mensuelle sans abonnement vivant (incohérence) : mois civil UTC, par prudence
      e.window_start := date_trunc('month', p_now at time zone 'UTC') at time zone 'UTC';
      e.window_end := e.window_start + interval '1 month';
      e.window_key := 'm' || to_char(p_now at time zone 'UTC', 'YYYY-MM');
    end if;
    e.page_limit := p.pages_per_month;
  end if;
  return e;
end $$;

-- ============================================================================================================
-- Synchronisation des offres depuis le code : la colonne pages_total en plus
-- ============================================================================================================
create or replace function public.sync_plans(p_plans jsonb) returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r jsonb;
  n integer := 0;
begin
  if jsonb_typeof(p_plans) is distinct from 'array' then
    raise exception 'sync_plans : tableau JSON attendu';
  end if;
  for r in select * from jsonb_array_elements(p_plans) loop
    insert into public.plans (id, name, price_cents, currency, pages_per_day, pages_per_month, pages_total, max_pages_per_document,
                              history_days, priority, max_custom_handwritings, sort, features, updated_at)
    values (r ->> 'id', r ->> 'name', (r ->> 'price_cents')::integer, coalesce(r ->> 'currency', 'eur'),
            (r ->> 'pages_per_day')::integer, (r ->> 'pages_per_month')::integer, (r ->> 'pages_total')::integer, (r ->> 'max_pages_per_document')::integer,
            (r ->> 'history_days')::integer, coalesce((r ->> 'priority')::integer, 0), coalesce((r ->> 'max_custom_handwritings')::integer, 0),
            coalesce((r ->> 'sort')::integer, 0), coalesce(r -> 'features', '{}'::jsonb), now())
    on conflict (id) do update set
      name = excluded.name, price_cents = excluded.price_cents, currency = excluded.currency,
      pages_per_day = excluded.pages_per_day, pages_per_month = excluded.pages_per_month, pages_total = excluded.pages_total,
      max_pages_per_document = excluded.max_pages_per_document, history_days = excluded.history_days,
      priority = excluded.priority, max_custom_handwritings = excluded.max_custom_handwritings,
      sort = excluded.sort, features = excluded.features, updated_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;

-- Privilèges : inchangés (create or replace les conserve) ; réaffirmés ici par prudence, comme le fait chaque migration de fonctions.
revoke all on function public.current_entitlement(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.sync_plans(jsonb) from public, anon, authenticated;
grant execute on function public.current_entitlement(uuid, timestamptz) to service_role;
grant execute on function public.sync_plans(jsonb) to service_role;
