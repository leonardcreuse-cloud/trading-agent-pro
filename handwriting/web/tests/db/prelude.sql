-- Prélude de test : reproduit le PIÈGE des hébergeurs Postgres « tout accordé par défaut » (Supabase : anon/authenticated/service_role
-- reçoivent tous les droits sur le schéma public). Nos migrations doivent explicitement les RETIRER puis accorder le strict nécessaire ;
-- tester sur un Postgres nu sans ce piège ne prouverait pas que les REVOKE fonctionnent.
-- Les rôles, le schéma auth (users, uid()) viennent de la migration `…_platform.sql`, pas d'ici.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
