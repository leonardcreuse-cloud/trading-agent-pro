-- Manuscrit SaaS — offres, droits, quotas atomiques.
--
-- Toutes les fonctions « serveur » sont SECURITY DEFINER avec un search_path figé, et réservées au rôle service_role :
-- ni anon ni authenticated ne peuvent les appeler. Les limites viennent de la table `plans` (synchronisée depuis le code),
-- jamais d'un paramètre fourni par l'appelant.

-- ============================================================================================================
-- Droits courants d'un utilisateur : offre effective + fenêtre de quota
-- ============================================================================================================
create type public.entitlement as (
  plan_id text,
  sub_status text,
  pages_per_day integer,
  pages_per_month integer,
  max_pages_per_document integer,
  history_days integer,
  priority integer,
  max_custom_handwritings integer,
  window_kind text,        -- 'day' (offre gratuite : jour UTC) ou 'period' (offre payante : période de facturation Stripe)
  window_key text,
  window_start timestamptz,
  window_end timestamptz,
  page_limit integer
);

create function public.current_entitlement(p_user uuid, p_now timestamptz default now())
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

  if p.pages_per_day is not null then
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
-- Consommation atomique et idempotente de pages
-- ============================================================================================================
-- Garanties :
--  * ATOMIQUE : le compteur n'est incrémenté que par un UPDATE conditionnel (used + n <= limite) ; deux requêtes
--    simultanées ne peuvent jamais dépasser la limite (verrou de ligne + réévaluation de la condition).
--  * IDEMPOTENT : la ligne du journal (unique par conversation) est insérée AVANT le compteur ; un rejeu (même
--    conversion_id) ne compte jamais deux fois, même en parallèle.
--  * Un id de conversion remboursé ne peut pas être rejoué gratuitement.
create function public.consume_pages(p_user uuid, p_pages integer, p_conversion uuid, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e public.entitlement;
  v_event_id bigint;
  v_prev public.usage_events%rowtype;
  v_used integer;
begin
  if p_user is null or p_conversion is null or p_pages is null or p_pages < 1 then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  e := public.current_entitlement(p_user, p_now);
  if p_pages > e.max_pages_per_document then
    return jsonb_build_object('ok', false, 'reason', 'document_too_long', 'plan', e.plan_id, 'max_pages_per_document', e.max_pages_per_document);
  end if;

  insert into public.usage_events (user_id, conversion_id, kind, pages, window_kind, window_key, plan_id)
  values (p_user, p_conversion, 'consume', p_pages, e.window_kind, e.window_key, e.plan_id)
  on conflict (conversion_id, kind) do nothing
  returning id into v_event_id;

  if v_event_id is null then                      -- rejeu : déjà compté
    select * into v_prev from public.usage_events where conversion_id = p_conversion and kind = 'consume';
    if v_prev.user_id <> p_user then
      return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    if exists (select 1 from public.usage_events where conversion_id = p_conversion and kind = 'refund') then
      return jsonb_build_object('ok', false, 'reason', 'refunded');
    end if;
    return jsonb_build_object('ok', true, 'idempotent', true, 'pages', v_prev.pages, 'plan', v_prev.plan_id);
  end if;

  insert into public.usage_tracking (user_id, window_kind, window_key, used)
  values (p_user, e.window_kind, e.window_key, 0)
  on conflict do nothing;

  update public.usage_tracking
     set used = used + p_pages, updated_at = now()
   where user_id = p_user and window_kind = e.window_kind and window_key = e.window_key
     and used + p_pages <= e.page_limit
  returning used into v_used;

  if v_used is null then                          -- quota dépassé : on annule la réservation d'idempotence
    delete from public.usage_events where id = v_event_id;
    select used into v_used from public.usage_tracking
     where user_id = p_user and window_kind = e.window_kind and window_key = e.window_key;
    return jsonb_build_object('ok', false, 'reason', 'quota_exceeded', 'plan', e.plan_id, 'window_kind', e.window_kind,
      'window_end', e.window_end, 'used', coalesce(v_used, 0), 'limit', e.page_limit, 'remaining', greatest(0, e.page_limit - coalesce(v_used, 0)));
  end if;

  return jsonb_build_object('ok', true, 'plan', e.plan_id, 'window_kind', e.window_kind, 'window_end', e.window_end,
    'used', v_used, 'limit', e.page_limit, 'remaining', e.page_limit - v_used, 'pages', p_pages);
end $$;

-- Remboursement (échec de rendu) : idempotent, une seule fois par conversion, jamais sous zéro.
create function public.refund_pages(p_conversion uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ev public.usage_events%rowtype;
  v_new bigint;
  v_used integer;
begin
  select * into v_ev from public.usage_events where conversion_id = p_conversion and kind = 'consume';
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  insert into public.usage_events (user_id, conversion_id, kind, pages, window_kind, window_key, plan_id)
  values (v_ev.user_id, p_conversion, 'refund', v_ev.pages, v_ev.window_kind, v_ev.window_key, v_ev.plan_id)
  on conflict (conversion_id, kind) do nothing
  returning id into v_new;
  if v_new is null then
    return jsonb_build_object('ok', true, 'idempotent', true);
  end if;
  update public.usage_tracking
     set used = greatest(0, used - v_ev.pages), updated_at = now()
   where user_id = v_ev.user_id and window_kind = v_ev.window_kind and window_key = v_ev.window_key
  returning used into v_used;
  return jsonb_build_object('ok', true, 'refunded', v_ev.pages, 'used', v_used);
end $$;

-- ============================================================================================================
-- Démarrer une conversion : quota + ligne d'historique + tâches de rendu, dans UNE transaction
-- ============================================================================================================
create function public.begin_conversion(
  p_user uuid, p_id uuid, p_title text, p_params jsonb, p_pages integer, p_seed text,
  p_engine_version text, p_text_chars integer, p_max_active integer default 3, p_now timestamptz default now()
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e public.entitlement;
  r jsonb;
  v_active integer;
  v_existing public.conversions%rowtype;
begin
  if p_user is null or p_id is null or p_pages is null or p_pages < 1 or jsonb_typeof(p_params) is distinct from 'object' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  -- les demandes d'un même utilisateur sont sérialisées (anti-course sur le nombre de conversions actives et sur le rejeu)
  perform pg_advisory_xact_lock(hashtextextended('begin_conversion:' || p_user::text, 0));

  select * into v_existing from public.conversions where id = p_id;
  if found then
    if v_existing.user_id <> p_user then
      return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    return jsonb_build_object('ok', true, 'idempotent', true, 'conversion_id', p_id, 'status', v_existing.status, 'pages', v_existing.pages);
  end if;

  select count(*) into v_active from public.conversions where user_id = p_user and status in ('queued', 'rendering');
  if v_active >= p_max_active then
    return jsonb_build_object('ok', false, 'reason', 'too_many_active', 'max_active', p_max_active);
  end if;

  r := public.consume_pages(p_user, p_pages, p_id, p_now);
  if not (r ->> 'ok')::boolean then
    return r;
  end if;

  e := public.current_entitlement(p_user, p_now);
  insert into public.conversions (id, user_id, title, status, pages, params, seed, engine_version, text_chars, priority, expires_at)
  values (p_id, p_user, p_title, 'queued', p_pages, p_params, p_seed, p_engine_version, p_text_chars, e.priority,
          p_now + make_interval(days => e.history_days));
  insert into public.conversion_pages (conversion_id, idx) select p_id, g from generate_series(0, p_pages - 1) as g;
  return r || jsonb_build_object('conversion_id', p_id, 'status', 'queued');
end $$;

-- ============================================================================================================
-- Lecture de son propre usage (tableau de bord) — seule fonction « métier » appelable par un utilisateur connecté
-- ============================================================================================================
create function public.my_usage() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := auth.uid();
  e public.entitlement;
  v_used integer;
begin
  if v_user is null then
    raise exception 'non authentifié' using errcode = '28000';
  end if;
  e := public.current_entitlement(v_user);
  select used into v_used from public.usage_tracking
   where user_id = v_user and window_kind = e.window_kind and window_key = e.window_key;
  v_used := coalesce(v_used, 0);
  return jsonb_build_object('plan', e.plan_id, 'status', e.sub_status, 'window_kind', e.window_kind, 'window_end', e.window_end,
    'used', v_used, 'limit', e.page_limit, 'remaining', greatest(0, e.page_limit - v_used),
    'max_pages_per_document', e.max_pages_per_document, 'history_days', e.history_days, 'max_custom_handwritings', e.max_custom_handwritings);
end $$;

-- ============================================================================================================
-- Administration
-- ============================================================================================================
create function public.is_admin() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid())
$$;

-- ============================================================================================================
-- Synchronisation des offres depuis le code (src/config/plans.ts est la source de vérité)
-- ============================================================================================================
create function public.sync_plans(p_plans jsonb) returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r jsonb;
  n integer := 0;
begin
  if jsonb_typeof(p_plans) is distinct from 'array' then
    raise exception 'sync_plans : tableau JSON attendu';
  end if;
  for r in select * from jsonb_array_elements(p_plans) loop
    insert into public.plans (id, name, price_cents, currency, pages_per_day, pages_per_month, max_pages_per_document,
                              history_days, priority, max_custom_handwritings, sort, features, updated_at)
    values (r ->> 'id', r ->> 'name', (r ->> 'price_cents')::integer, coalesce(r ->> 'currency', 'eur'),
            (r ->> 'pages_per_day')::integer, (r ->> 'pages_per_month')::integer, (r ->> 'max_pages_per_document')::integer,
            (r ->> 'history_days')::integer, coalesce((r ->> 'priority')::integer, 0), coalesce((r ->> 'max_custom_handwritings')::integer, 0),
            coalesce((r ->> 'sort')::integer, 0), coalesce(r -> 'features', '{}'::jsonb), now())
    on conflict (id) do update set
      name = excluded.name, price_cents = excluded.price_cents, currency = excluded.currency,
      pages_per_day = excluded.pages_per_day, pages_per_month = excluded.pages_per_month,
      max_pages_per_document = excluded.max_pages_per_document, history_days = excluded.history_days,
      priority = excluded.priority, max_custom_handwritings = excluded.max_custom_handwritings,
      sort = excluded.sort, features = excluded.features, updated_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;

-- ============================================================================================================
-- « Mon écriture » : limite par offre, appliquée à la fois par la fonction ET par un déclencheur (filet de sécurité)
-- ============================================================================================================
create function public.enforce_handwriting_limit() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e public.entitlement;
  n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('handwriting:' || new.user_id::text, 0));
  e := public.current_entitlement(new.user_id);
  select count(*) into n from public.custom_handwritings where user_id = new.user_id;
  if n >= e.max_custom_handwritings then
    -- SQLSTATE dédié : create_custom_handwriting ne doit capturer QUE cette erreur (et pas, par exemple, la contrainte de taille du jeu)
    raise exception 'limite atteinte : % écriture(s) personnalisée(s) avec l''offre %', e.max_custom_handwritings, e.plan_id using errcode = 'MH001';
  end if;
  return new;
end $$;
create trigger custom_handwritings_limit before insert on public.custom_handwritings for each row execute function public.enforce_handwriting_limit();

create function public.create_custom_handwriting(
  p_user uuid, p_name text, p_glyphs jsonb, p_pen_width_mm real, p_engine_version text, p_consent boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e public.entitlement;
  v_id uuid;
begin
  if p_consent is not true then
    return jsonb_build_object('ok', false, 'reason', 'consent_required');
  end if;
  e := public.current_entitlement(p_user);
  if e.max_custom_handwritings < 1 then
    return jsonb_build_object('ok', false, 'reason', 'not_in_plan', 'plan', e.plan_id);
  end if;
  begin
    insert into public.custom_handwritings (user_id, name, glyphs, pen_width_mm, engine_version, consent_at)
    values (p_user, p_name, p_glyphs, p_pen_width_mm, p_engine_version, now())
    returning id into v_id;
  exception when sqlstate 'MH001' then
    return jsonb_build_object('ok', false, 'reason', 'limit_reached', 'plan', e.plan_id, 'limit', e.max_custom_handwritings);
  end;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- ============================================================================================================
-- Limitation de débit (fenêtre fixe, atomique) — évite d'ajouter un service (Redis) au lancement
-- ============================================================================================================
create function public.rate_limit_hit(p_key text, p_limit integer, p_window_seconds integer, p_now timestamptz default now())
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_start timestamptz;
  v_hits integer;
begin
  if p_key is null or char_length(p_key) not between 1 and 200 or p_limit < 1 or p_window_seconds < 1 then
    raise exception 'rate_limit_hit : paramètres invalides';
  end if;
  v_start := to_timestamp(floor(extract(epoch from p_now) / p_window_seconds) * p_window_seconds);
  insert into public.rate_limits (key, window_start, hits) values (p_key, v_start, 1)
  on conflict (key, window_start) do update set hits = public.rate_limits.hits + 1
  returning hits into v_hits;
  return v_hits <= p_limit;
end $$;

-- ============================================================================================================
-- Privilèges d'exécution : service_role seulement (sauf my_usage et is_admin, appelables par un utilisateur connecté)
-- ============================================================================================================
revoke all on function public.current_entitlement(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.consume_pages(uuid, integer, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.refund_pages(uuid, text) from public, anon, authenticated;
revoke all on function public.begin_conversion(uuid, uuid, text, jsonb, integer, text, text, integer, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.sync_plans(jsonb) from public, anon, authenticated;
revoke all on function public.enforce_handwriting_limit() from public, anon, authenticated;
revoke all on function public.create_custom_handwriting(uuid, text, jsonb, real, text, boolean) from public, anon, authenticated;
revoke all on function public.rate_limit_hit(text, integer, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.my_usage() from public, anon;
revoke all on function public.is_admin() from public, anon;

grant execute on function public.current_entitlement(uuid, timestamptz) to service_role;
grant execute on function public.consume_pages(uuid, integer, uuid, timestamptz) to service_role;
grant execute on function public.refund_pages(uuid, text) to service_role;
grant execute on function public.begin_conversion(uuid, uuid, text, jsonb, integer, text, text, integer, integer, timestamptz) to service_role;
grant execute on function public.sync_plans(jsonb) to service_role;
grant execute on function public.create_custom_handwriting(uuid, text, jsonb, real, text, boolean) to service_role;
grant execute on function public.rate_limit_hit(text, integer, integer, timestamptz) to service_role;
grant execute on function public.my_usage() to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, service_role;
