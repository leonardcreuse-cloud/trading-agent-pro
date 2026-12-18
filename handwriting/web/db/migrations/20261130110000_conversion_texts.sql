-- ============================================================================================================
-- Texte d'une conversion en cours. Les options tiennent dans conversions.params (≤ 20 Ko) ; le TEXTE (jusqu'à 150 000 caractères) vit ici,
-- le temps du rendu seulement : un déclencheur le SUPPRIME dès que la conversion est terminée (réussie, échouée, annulée, expirée).
-- L'historique ne conserve que les images ; le texte tapé par l'utilisateur n'est jamais gardé plus longtemps que nécessaire.
-- Aucun droit pour les rôles d'application : seul le serveur (propriétaire) y accède.
-- ============================================================================================================
create table public.conversion_texts (
  conversion_id uuid primary key references public.conversions (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 150000)
);
alter table public.conversion_texts enable row level security;
revoke all on table public.conversion_texts from public, anon, authenticated, service_role;

create function public.drop_conversion_text() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.conversion_texts where conversion_id = new.id;
  return new;
end $$;
revoke all on function public.drop_conversion_text() from public, anon, authenticated, service_role;

create trigger conversions_drop_text after update of status on public.conversions
  for each row when (new.status in ('done', 'failed', 'canceled', 'expired')) execute function public.drop_conversion_text();
