# Journal des modifications — passage en SaaS

Format : date · jalon · ce qui change · comment c'est vérifié. Les chiffres viennent de mesures, pas d'estimations.

## 2026-11-29 · Phase 1 — audit (aucun fichier modifié)

- Inventaire : moteur 2 728 lignes (11 modules) + interface 397 lignes, zéro dépendance d'exécution, 22 tests.
- Mesures : moteur exécutable dans Node sans modification (rendu identique à Chromium, déterministe), 1,8 s/page, ≈ 450 Mo.
- Couverture de caractères : alphabet latin 192/211 natifs (manquent å ø ß ¿ ¡ ł ą ę ż ğ ı İ) ; grec/cyrillique/CJK 0/85.
- Plan et décisions D1–D12 validés par l'utilisateur (« go »).

## 2026-11-29 · J3b — « Mon écriture » : moteur (commit `32e4782`)

- Ajouts : `js/sheet.js`, `js/vectorize.js`, `js/capture.js` ; `styles.customStyle()` ; crochet de 5 lignes dans `js/glyphs.js`
  (`forStyle` consulte `S.custom` ; sans jeu personnalisé rien ne change).
- **Non-régression** : empreintes SHA-256 des pixels inchangées sur scan 200, photo 200 et scan 300 dpi (comparées à celles de
  l'audit) ; 22 tests existants toujours verts.
- Tests : +18 (`tests/vectorize.test.js`, `tests/capture.test.js`) ; une fixture de croix issue d'une vraie photo simulée échoue
  si l'on réintroduit la règle de jonction fautive (sensibilité vérifiée).
- Corrigé pendant la mise au point : cordes parasites dans les boucles fermées (nombre de croisements mal défini), croix
  décomposées en deux « L » (jonction = degré ≥ 3 et non composantes ≥ 3), raccourcissement des extrémités (prolongées de 0,3 × épaisseur),
  tailles de capitales incohérentes (normalisation par groupe).
- Validé sur feuilles **simulées** : 181–187/187 cases exploitables (6 écritures), photo en perspective 184/187 ; robuste à la rotation
  (90/180/270°), la résolution (÷3), l'éclairage faible ; point faible : flou de mise au point (169/187).

## 2026-11-29 · J1 — socle web (`handwriting/web/`)

- Ajouts : projet Next 16 (Turbopack, `proxy.ts`), next-intl EN/FR (préfixe de langue toujours présent), jetons de design « papier &
  encre », adaptateur Node du moteur, `scripts/sync-engine.mjs`, route de santé, route d'auto-test protégée (404 sans jeton),
  tests golden, script de fumée, workflow CI, `.env.example`, README.
- Vérifié : `tsc` + ESLint propres ; 6 tests Vitest ; `next build` ; **fumée HTTP de production** (langues, en-têtes de sécurité,
  rendu du moteur dans le serveur Next avec pixels identiques aux golden).
- Le test golden a été **prouvé sensible** : avec +0,5° d'inclinaison dans le moteur il échoue (scan 49,8 dB < 56) ; il repasse une fois
  restauré. Une première version (vignette 40×56, tolérance 1,5/255) était 30 à 50 fois trop laxiste — mesurée puis remplacée.
- Non vérifié ici : le workflow GitHub Actions (non exécutable dans cet environnement) — YAML validé syntaxiquement seulement.

## 2026-11-29 · J2 — base de données, RLS, quotas atomiques, file de rendu

- Ajouts : 5 migrations SQL (`web/supabase/migrations/`), `src/config/plans.ts` (offres, **source unique**), `scripts/db-sync-plans.mjs`,
  `scripts/pg-local.mjs` (Postgres 16 éphémère, socket Unix, sans port réseau), banc de test SQL (`tests/db/`), service Postgres dans la CI.
- Vérifié : **107 tests SQL** sur un vrai Postgres 16 (sécurité, quotas avec 16 à 80 requêtes simultanées, file de rendu, isolation
  entre utilisateurs, « Mon écriture », limitation de débit, suppression de compte) ; 13 tests unitaires (offres, script de synchronisation).
- **Méthode** : chaque suite a été validée par MUTATION (30 mutations introduites volontairement dans une copie des migrations ; chacune
  doit faire échouer au moins un test). Premier passage : 3 mutations survivaient. Deux étaient de vraies lacunes de couverture
  (plancher à zéro du remboursement jamais exercé ; verrou par utilisateur de `begin_conversion` non couvert faute d'assez
  d'entrelacements → 25 manches × 8 requêtes ajoutées, plus un test sur le plafond de conversions actives par demandes différentes).
  La troisième (politique `DELETE` permissive) relevait de la défense en profondeur : la politique `SELECT` masque déjà les lignes
  d'autrui ; en cassant les deux, le test échoue.
- **Défauts réels trouvés par les tests et corrigés** :
  1. `getPlan('constructor')` renvoyait la fonction `Object` (recherche dans un objet ordinaire) → `Object.hasOwn`.
  2. `create_custom_handwriting` signalait « limite atteinte » pour une violation de la contrainte de TAILLE du jeu de glyphes
     (elle capturait toute `check_violation`) → SQLSTATE dédié `MH001` pour la seule limite d'offre.
- Erreurs de mon propre outillage, corrigées : un remplacement de texte qui échouait en silence (caractère `’` littéral vs séquence
  d'échappement) et une boucle de mutation qui réutilisait une variable (seule la 1re mutation tournait) → toute édition scriptée
  est désormais accompagnée d'une assertion ; un test qui bloquait sa propre boucle d'événements (faux serveur HTTP + processus
  fils synchrone) → exécution asynchrone.
- Limites : Postgres nu + imitation de Supabase ; GoTrue (e-mails, sessions) et le vrai Storage ne sont pas testés ici (jalon J5).
  STARTER annonce 10 styles alors que le moteur en a 6 : un test `it.fails` le signale et échouera dès que J3 livrera les styles.

