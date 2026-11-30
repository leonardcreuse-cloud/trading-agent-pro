# Manuscrit — application web (SaaS)

Application Next.js 16 (App Router, TypeScript, next-intl EN/FR) qui commercialise le moteur d'écriture manuscrite du dossier
parent. Le moteur (`../js`) n'est **pas** réécrit : il tourne tel quel côté serveur avec un canvas natif, et dans un Worker
côté navigateur pour l'aperçu.

> État : socle (jalon J1). Les comptes, l'abonnement, le convertisseur et l'administration arrivent aux jalons suivants
> (voir `../docs/SAAS.md` pour l'architecture cible et le plan).

## Démarrer

```bash
cd handwriting/web
npm install
cp .env.example .env.local     # aucune clé n'est nécessaire pour le socle
npm run dev                    # http://localhost:3000  →  redirige vers /en ou /fr
```

| Commande | Rôle |
|---|---|
| `npm run sync-engine` | copie `../js` dans `engine/` + manifeste (lancé automatiquement avant dev/build/test) |
| `npm run typecheck` | `next typegen` + `tsc --noEmit` |
| `npm run lint` | ESLint (`no-explicit-any` en erreur) |
| `npm test` | Vitest : synchronisation du moteur, rendus de référence « golden », déterminisme |
| `npm run golden:update` | régénère les références (à n'utiliser que pour un changement de rendu **voulu**) |
| `npm run test:db` | tests SQL sur un vrai Postgres (RLS, quotas atomiques, file de rendu) : éphémère en local, `PG_TEST_URL` en CI |
| `npm run db:migrate` | applique `db/migrations/*.sql` sur `DATABASE_URL` (transactionnel, empreinte par fichier ; `-- --status` pour voir sans écrire) |
| `npm run db:sync-plans` | synchronise `src/config/plans.ts` vers la table `plans` (à chaque déploiement, après `db:migrate`) |
| `npm run build` / `npm start` | build et serveur de production |
| `npm run smoke` | démarre `next start` et vérifie en HTTP réel : langues, en-têtes, et **rendu du moteur dans le serveur** |

## Le moteur côté serveur

`src/lib/engine/index.ts` charge les modules du moteur avec quatre points d'accroche seulement (`OffscreenCanvas`, `ImageData`,
`toBlob`, `createImageBitmap`) au-dessus de `@napi-rs/canvas`. Mesuré : rendu **identique au pixel près** à celui de Chromium,
déterministe (même graine ⇒ mêmes pixels), ≈ 1,8 s par page scan 200 dpi, ≈ 450 Mo en pointe.

Les tests « golden » (`tests/engine.golden.test.ts`) sont le garde-fou « ne jamais casser le moteur » : empreinte SHA-256 des
pixels, avec repli tolérant par PSNR (≥ 56 dB, seuil mesuré) pour les variations numériques entre plateformes.

## Déploiement (Vercel)

- **Root Directory** : `handwriting/web`.
- Activer **« Include source files outside of the Root Directory in the Build Step »** (Settings → General) : le build copie
  `../js` dans `engine/` (`scripts/sync-engine.mjs`). Sans cela, le build s'arrête avec un message explicite.
- L'offre **Pro** est nécessaire pour un usage commercial (à confirmer sur la page tarifaire de Vercel).
- Variables d'environnement : voir `.env.example`. Ne jamais mettre de secret dans une variable `NEXT_PUBLIC_*`.
- Vérifier un déploiement : définir `ENGINE_SELFTEST_TOKEN` (≥ 16 caractères) puis
  `curl -H "x-selftest-token: …" https://<site>/api/internal/engine-selftest` → doit renvoyer les mêmes pixels que `golden`.
  Sans jeton défini, cette route répond 404.

## Structure

```
web/
  messages/{en,fr}.json       textes (clés typées : une clé inexistante ne compile pas)
  scripts/                    sync-engine, smoke
  src/app/[locale]/           pages localisées
  src/app/api/                health (public), internal/engine-selftest (protégé)
  src/i18n/                   routage, navigation, requête
  src/lib/engine/             adaptateur Node du moteur, types, cas de référence
  src/proxy.ts                (ex-middleware) routage par langue ; CSP et gardes d'accès aux jalons J5/J9
  tests/                      Vitest ; golden/ = empreintes de référence
  engine/                     copie générée de ../js (non versionnée)
```
