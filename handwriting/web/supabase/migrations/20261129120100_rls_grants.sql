-- Manuscrit SaaS — RLS et privilèges.
--
-- 1. Supabase accorde PAR DÉFAUT tous les droits sur les tables de `public` à anon/authenticated (en comptant sur la RLS).
--    On retire ce défaut, puis on accorde le strict minimum : défense en profondeur (RLS ET privilèges).
-- 2. La RLS est activée sur TOUTES les tables. Sans politique = aucun accès pour anon/authenticated.
-- 3. Le serveur utilise le rôle service_role (contourne la RLS) ; il vérifie toujours l'identité et les droits AVANT d'écrire.

-- ---------------------------------------------------------------- défauts : plus rien d'automatique pour les futurs objets
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ---------------------------------------------------------------- objets existants
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- ---------------------------------------------------------------- RLS partout
alter table public.plans enable row level security;
alter table public.profiles enable row level security;
alter table public.admin_users enable row level security;
alter table public.billing_customers enable row level security;
alter table public.subscriptions enable row level security;
alter table public.stripe_events enable row level security;
alter table public.payments enable row level security;
alter table public.documents enable row level security;
alter table public.custom_handwritings enable row level security;
alter table public.conversions enable row level security;
alter table public.conversion_pages enable row level security;
alter table public.usage_tracking enable row level security;
alter table public.usage_events enable row level security;
alter table public.rate_limits enable row level security;
alter table public.app_errors enable row level security;
alter table public.audit_log enable row level security;

-- ---------------------------------------------------------------- privilèges minimaux (la RLS filtre ensuite les lignes)
grant select on public.plans to anon, authenticated;                          -- les tarifs sont publics
grant select on public.profiles to authenticated;
grant update (display_name, locale, marketing_opt_in) on public.profiles to authenticated;   -- pas d'autre colonne
grant select on public.subscriptions, public.payments, public.usage_tracking to authenticated;
grant select on public.conversions, public.conversion_pages to authenticated;  -- lecture seule : le serveur écrit
grant select, delete on public.custom_handwritings to authenticated;           -- créée par le serveur (validation) ; l'utilisateur peut supprimer
grant select, insert, update, delete on public.documents to authenticated;
-- RIEN pour anon/authenticated sur : admin_users, billing_customers, stripe_events, usage_events, rate_limits, app_errors, audit_log

-- ---------------------------------------------------------------- politiques : chacun ne voit QUE ses lignes
create policy plans_public_read on public.plans for select to anon, authenticated using (true);

create policy profiles_select_own on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy subscriptions_select_own on public.subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy payments_select_own on public.payments for select to authenticated using (user_id = (select auth.uid()));
create policy usage_select_own on public.usage_tracking for select to authenticated using (user_id = (select auth.uid()));

create policy conversions_select_own on public.conversions for select to authenticated using (user_id = (select auth.uid()));
create policy conversion_pages_select_own on public.conversion_pages for select to authenticated
  using (exists (select 1 from public.conversions c where c.id = conversion_id and c.user_id = (select auth.uid())));

create policy handwritings_select_own on public.custom_handwritings for select to authenticated using (user_id = (select auth.uid()));
create policy handwritings_delete_own on public.custom_handwritings for delete to authenticated using (user_id = (select auth.uid()));

create policy documents_select_own on public.documents for select to authenticated using (user_id = (select auth.uid()));
create policy documents_insert_own on public.documents for insert to authenticated with check (user_id = (select auth.uid()));
create policy documents_update_own on public.documents for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy documents_delete_own on public.documents for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- Storage : bucket privé, lecture limitée au dossier de l'utilisateur
-- Chemin des fichiers : <user_id>/<conversion_id>/<page>.jpg. Les envois et suppressions passent par le serveur (service_role).
insert into storage.buckets (id, name, public) values ('conversions', 'conversions', false) on conflict (id) do nothing;

create policy conversions_storage_read_own on storage.objects for select to authenticated
  using (bucket_id = 'conversions' and (storage.foldername(name))[1] = (select auth.uid())::text);
