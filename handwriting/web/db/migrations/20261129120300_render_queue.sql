-- Manuscrit SaaS — file de rendu (tâches par page), échecs, expiration de l'historique.
--
-- N'importe quel nombre de workers (invocations serverless ou conteneur dédié) peuvent appeler claim_render_task en même
-- temps : FOR UPDATE SKIP LOCKED garantit qu'une page n'est attribuée qu'à un seul worker. L'ordre est
-- priorité de l'offre (PREMIUM d'abord), puis ancienneté de la conversion, puis numéro de page.

-- ---------------------------------------------------------------- échec d'une conversion (+ remboursement)
create function public.fail_conversion(p_conversion uuid, p_error text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  update public.conversions
     set status = 'failed', error_code = left(coalesce(p_error, 'error'), 80), finished_at = now()
   where id = p_conversion and status in ('queued', 'rendering')
  returning id into v_id;
  if v_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_active');
  end if;
  update public.conversion_pages set status = 'failed' where conversion_id = p_conversion and status <> 'done';
  perform public.refund_pages(p_conversion, p_error);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- balayage : pages bloquées, tentatives épuisées
create function public.sweep_render_tasks(p_lease_seconds integer default 300, p_max_attempts integer default 3)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select distinct cp.conversion_id
      from public.conversion_pages cp join public.conversions c on c.id = cp.conversion_id
     where c.status in ('queued', 'rendering') and cp.status = 'rendering'
       and cp.claimed_at < now() - make_interval(secs => p_lease_seconds) and cp.attempts >= p_max_attempts
  loop
    perform public.fail_conversion(r.conversion_id, 'render_timeout');
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- attribution d'une tâche
create function public.claim_render_task(p_lease_seconds integer default 300, p_max_attempts integer default 3)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t record;
  c public.conversions%rowtype;
begin
  perform public.sweep_render_tasks(p_lease_seconds, p_max_attempts);
  select cp.conversion_id, cp.idx into t
    from public.conversion_pages cp join public.conversions cv on cv.id = cp.conversion_id
   where cv.status in ('queued', 'rendering')
     and (cp.status = 'queued' or (cp.status = 'rendering' and cp.claimed_at < now() - make_interval(secs => p_lease_seconds)))
     and cp.attempts < p_max_attempts
   order by cv.priority desc, cv.created_at asc, cp.idx asc
   for update of cp skip locked
   limit 1;
  if not found then
    return null;
  end if;
  update public.conversion_pages set status = 'rendering', claimed_at = now(), attempts = attempts + 1
   where conversion_id = t.conversion_id and idx = t.idx;
  update public.conversions set status = 'rendering', started_at = coalesce(started_at, now())
   where id = t.conversion_id and status = 'queued';
  select * into c from public.conversions where id = t.conversion_id;
  return jsonb_build_object('conversion_id', c.id, 'idx', t.idx, 'user_id', c.user_id, 'pages', c.pages,
    'params', c.params, 'seed', c.seed, 'engine_version', c.engine_version,
    'attempt', (select attempts from public.conversion_pages where conversion_id = t.conversion_id and idx = t.idx));
end $$;

-- ---------------------------------------------------------------- fin d'une page
create function public.complete_render_task(p_conversion uuid, p_idx integer, p_path text, p_width integer, p_height integer, p_bytes integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_status text;
  v_total bigint;
begin
  update public.conversion_pages
     set status = 'done', storage_path = p_path, width = p_width, height = p_height, bytes = p_bytes, claimed_at = null
   where conversion_id = p_conversion and idx = p_idx and status = 'rendering'
  returning status into v_status;
  if v_status is null then
    if exists (select 1 from public.conversion_pages where conversion_id = p_conversion and idx = p_idx and status = 'done') then
      return jsonb_build_object('ok', true, 'idempotent', true);
    end if;
    return jsonb_build_object('ok', false, 'reason', 'not_rendering');
  end if;
  if not exists (select 1 from public.conversion_pages where conversion_id = p_conversion and status <> 'done') then
    select coalesce(sum(bytes), 0) into v_total from public.conversion_pages where conversion_id = p_conversion;
    update public.conversions set status = 'done', finished_at = now(), bytes = v_total
     where id = p_conversion and status in ('queued', 'rendering');
    return jsonb_build_object('ok', true, 'conversion_done', true);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- échec d'une page : nouvel essai, ou échec définitif + remboursement
create function public.fail_render_task(p_conversion uuid, p_idx integer, p_error text, p_max_attempts integer default 3)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_status text;
begin
  update public.conversion_pages
     set status = case when attempts >= p_max_attempts then 'failed' else 'queued' end, claimed_at = null
   where conversion_id = p_conversion and idx = p_idx and status = 'rendering'
  returning status into v_status;
  if v_status is null then
    return jsonb_build_object('ok', false, 'reason', 'not_rendering');
  end if;
  if v_status = 'failed' then
    perform public.fail_conversion(p_conversion, p_error);
    return jsonb_build_object('ok', true, 'final', true);
  end if;
  return jsonb_build_object('ok', true, 'retry', true);
end $$;

-- ---------------------------------------------------------------- expiration de l'historique (en deux temps : le serveur supprime
-- d'abord les fichiers du Storage, puis marque la conversion expirée — jamais l'inverse, pour ne laisser aucun fichier orphelin)
create function public.list_expired_conversions(p_now timestamptz default now(), p_limit integer default 100)
returns table (conversion_id uuid, user_id uuid, paths text[]) language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, c.user_id, coalesce(array_agg(cp.storage_path) filter (where cp.storage_path is not null), '{}'::text[])
    from public.conversions c left join public.conversion_pages cp on cp.conversion_id = c.id
   where c.expires_at < p_now and c.status in ('done', 'failed', 'canceled')
   group by c.id
   order by c.expires_at
   limit greatest(1, least(p_limit, 1000))
$$;

create function public.mark_conversions_expired(p_ids uuid[]) returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  update public.conversions set status = 'expired' where id = any (p_ids) and status in ('done', 'failed', 'canceled');
  get diagnostics n = row_count;
  update public.conversion_pages set storage_path = null where conversion_id = any (p_ids);
  return n;
end $$;

create function public.purge_expired_documents(p_now timestamptz default now()) returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  delete from public.documents where expires_at < p_now;
  get diagnostics n = row_count;
  return n;
end $$;

create function public.purge_operational_data(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a integer; b integer; c integer;
begin
  delete from public.rate_limits where window_start < p_now - interval '2 days';
  get diagnostics a = row_count;
  delete from public.app_errors where created_at < p_now - interval '90 days';
  get diagnostics b = row_count;
  delete from public.stripe_events where received_at < p_now - interval '400 days';
  get diagnostics c = row_count;
  return jsonb_build_object('rate_limits', a, 'app_errors', b, 'stripe_events', c);
end $$;

-- ---------------------------------------------------------------- privilèges : service_role seulement
do $$
declare f text;
begin
  foreach f in array array[
    'public.fail_conversion(uuid, text)', 'public.sweep_render_tasks(integer, integer)', 'public.claim_render_task(integer, integer)',
    'public.complete_render_task(uuid, integer, text, integer, integer, integer)', 'public.fail_render_task(uuid, integer, text, integer)',
    'public.list_expired_conversions(timestamptz, integer)', 'public.mark_conversions_expired(uuid[])',
    'public.purge_expired_documents(timestamptz)', 'public.purge_operational_data(timestamptz)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
