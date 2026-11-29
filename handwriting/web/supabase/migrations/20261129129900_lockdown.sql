-- Manuscrit SaaS — verrouillage final (TOUJOURS la dernière migration).
--
-- Filet de sécurité contre l'oubli : quoi qu'une migration précédente (ou future, via un défaut) ait accordé, plus aucune
-- fonction de `public` n'est appelable par anon/authenticated, sauf la liste blanche ci-dessous. Un test vérifie ce
-- verrouillage (tests/db/security.test.ts) : ajouter une fonction appelable par un utilisateur exige de modifier cette liste.
--
-- LISTE BLANCHE (appelable par un utilisateur connecté, chacune filtre sur auth.uid()) :
--   my_usage() — son propre usage ; is_admin() — savoir s'il est administrateur.

revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function public.my_usage() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant all on all functions in schema public to service_role;
