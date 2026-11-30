# Calamo en SaaS — architecture cible, décisions et état

Document vivant. Le détail du moteur est dans `ARCHITECTURE.md` ; l'historique des modifications dans `SAAS_CHANGELOG.md`.

## 1. Décisions validées

| # | Décision | Choix |
|---|---|---|
| D1 | Où vit le SaaS | `handwriting/web/` (extractible plus tard dans un dépôt dédié) |
| D2 | Rendu | fonctions serverless, une page par appel, file prioritaire en base ; worker dédié seulement si le volume l'exige |
| D3 | Nom / domaine | **Calamo** (choisi le 2026-11-30 ; du latin *calamus*, roseau taillé pour écrire). Marque (INPI, TMview, OMPI : classes 9, 41, 42) et domaines (.com, .fr, .app) **à vérifier avant lancement** ; nom centralisé dans `web/src/config/brand.ts` |
| D4 | Offres | FREE 0 € (**3 pages de bienvenue, une seule fois**) · STARTER 4,99 € (150 p/mois) · PRO 8,99 € (600) · PREMIUM 17,99 € (2 000) ; annuel 41,90 / 71,90 / 143,90 € — grille dans `web/src/config/plans.ts` (source unique), justification dans `PRICING.md` ; **micro-entreprise** (franchise en base de TVA : prix sans TVA) |
| D5 | Comptage | 1 page A4 rendue = 1 crédit ; pagination calculée par le serveur ; échec = remboursement automatique ; re-téléchargement et PNG gratuits ; FREE : total « à vie » (jamais renouvelé) ; payants : période de facturation Stripe |
| D6 | Paiement échoué | accès conservé pendant les relances Stripe (~7 j) puis retour à FREE |
| D7 | Conservation | historique : FREE 7 j · STARTER 30 j · PRO/PREMIUM 12 mois ; suppression à tout moment |
| D8 | Visiteurs | aperçu seul (1 page, basse résolution) ; export après inscription gratuite |
| D9 | Prix | EUR, TTC ; mensuel au lancement ; pas d'essai (le plan FREE en tient lieu) |
| D10 | SEO | accueil + 4 pages à intentions distinctes (« Convert Text to Handwriting Online » fusionnée dans la page principale) |
| D11 | Modes moteur | surligneurs, soulignement/entourage/barré, stylos gel/feutre/plume/crayon |
| D12 | Alphabets | latin complet ; cyrillique/grec en feuille de route ; avertissement dans l'interface |
| **C** | **« Mon écriture »** | **ajoutée à la demande de l'utilisateur** : 1 profil en PRO, 5 en PREMIUM (modifiable) ; lettres détachées en v1 ; consentement obligatoire |

## 2. Architecture

```
Navigateur ─► Next.js 16 (Vercel) ─┬─► Postgres Vercel (Neon) : RLS · quotas · file de rendu   |  Vercel Blob privé (URLs signées)
 aperçu : moteur dans un Worker     ├─► Stripe : Checkout · Portal · webhooks signés et idempotents
 (≤ 110 dpi, sans quota)            └─► Rendu final : moteur inchangé + canvas natif, 1 page par appel
```

Règles non négociables (toutes côté serveur) :
1. Le serveur recalcule la pagination et vérifie l'offre (zod, depuis `config/plans.ts`), **puis** consomme le quota
   (`consume_pages()` SQL atomique et idempotent) *avant* de rendre ; un échec déclenche un remboursement automatique.
2. L'abonnement n'est écrit **que** par le webhook Stripe vérifié ; la page de succès affiche « en attente de confirmation ».
3. RLS sur toutes les tables ; écritures sensibles par la connexion serveur (`withService`) ; fichiers dans un store Vercel Blob PRIVÉ, appartenance vérifiée en base puis URL signée courte.
4. Admin = rôle en base vérifié côté serveur (404 pour les autres) + journal d'audit.
5. Secrets uniquement en variables serveur ; `.env.example` sans valeur ; la CI échoue si un nom de secret apparaît côté client.

## 3. Le moteur côté serveur

Le moteur (JavaScript « navigateur », modules UMD) tourne dans Node **sans modification** : `web/src/lib/engine/index.ts`
ajoute quatre points d'accroche (`OffscreenCanvas`, `ImageData`, `toBlob`, `createImageBitmap`) au-dessus de `@napi-rs/canvas`.

| Mesure (container 4 cœurs) | Résultat |
|---|---|
| Rendu serveur vs Chromium | identique au pixel près (écart 0,00/255) |
| Déterminisme | même graine ⇒ même empreinte SHA-256 |
| Vitesse, 1 cœur | scan 200 dpi ≈ 1,8 s/page ; photo 200 dpi ≈ 4,7 s ; scan 300 dpi ≈ 5,4 s |
| Mémoire | ≈ 450–480 Mo en pointe, stable (pas de fuite sur 15 rendus) |
| Dans le serveur Next de production | pixels identiques aux tests golden (`npm run smoke`) |

Garde-fou « ne jamais casser le moteur » : `web/tests/engine.golden.test.ts` (empreintes SHA-256, repli PSNR ≥ 56 dB — seuil
mesuré : bruit numérique ±1 niveau = 60,2 dB ; plus petits changements réels essayés = 49,8–51,9 dB) + les 40 tests de `../tests`.

## 4. « Mon écriture » (option C)

Parcours : feuille modèle A4 imprimable (`js/sheet.js`, 187 cases, 4 repères dont un percé pour l'orientation) → photo ou scan →
`js/capture.js` (redressement par homographie, seuil d'encre adaptatif, squelette, étalonnage) → jeu de glyphes au format natif
du moteur → `styles.customStyle()` → utilisé comme n'importe quel style.

- Traitement d'image **pur** (`js/vectorize.js`, aucune API navigateur) : s'exécute dans un Worker, donc la photo ne quitte pas
  l'appareil ; seul le jeu de glyphes (~35 Ko) est enregistré.
- `capture.validateGlyphSet()` : liste blanche + bornes ; **seule** porte d'entrée d'un jeu venu du client (le serveur ne stocke
  et ne rend que la copie nettoyée).
- Validé sur feuilles **simulées** (6 écritures, scan et photo en perspective : 181–187 cases exploitables sur 187, 86 caractères
  sur 86). **Non encore validé sur une vraie main.**
- Limites v1 : lettres détachées (pas d'écriture liée) ; symboles à traits courts qui se croisent (`*`) à refaire plus grands ;
  photo floue dégradée ; pas d'export de fichier de police (décision à prendre).
- Consentement : case « c'est mon écriture, ou j'ai l'accord de son auteur » obligatoire (risque de faux).

## 5. Base de données, quotas et file de rendu (J2)

Migrations dans `web/db/migrations/` (6 fichiers, `…110000_platform.sql` en premier : rôles, `auth.users`, `auth.uid()` ; sur n'importe quel Postgres ≥ 15, aucune dépendance à un hébergeur ; ordre alphabétique = ordre d'application ; `…129900_lockdown.sql` est TOUJOURS la dernière).

**Tables** (16, toutes en RLS) : `plans`, `profiles`, `admin_users`, `billing_customers`, `subscriptions`, `stripe_events`, `payments`,
`documents`, `custom_handwritings`, `conversions`, `conversion_pages`, `usage_tracking`, `usage_events`, `rate_limits`, `app_errors`, `audit_log`.

**Principes**
- Le navigateur ne **lit** que ses propres lignes (RLS `user_id = auth.uid()`) et n'**écrit** que ses documents et 3 colonnes de son profil.
  Abonnements, paiements, usage, conversions, « Mon écriture » : écrits par le serveur uniquement (rôle `service_role`).
- Certains hébergeurs accordent par défaut tous les droits à `anon`/`authenticated` (le test le reproduit) : les migrations les **retirent** puis accordent le strict minimum
  (RLS *et* privilèges). Le rôle admin vit dans une table à part (une colonne de profil modifiable serait une élévation de privilège).
- Toutes les fonctions sont `SECURITY DEFINER` avec `search_path` figé et réservées à `service_role`, sauf `my_usage()` et `is_admin()`
  (liste blanche appliquée par la migration de verrouillage **et** vérifiée par un test).

**Quotas (`consume_pages`)** : atomique (UPDATE conditionnel `used + n <= limite`, verrou de ligne), idempotent (journal `usage_events`
unique par conversion, inséré *avant* le compteur), remboursement automatique en cas d'échec (jamais sous zéro), identifiant remboursé
non rejouable gratuitement. Les limites viennent de la table `plans`, jamais d'un paramètre de l'appelant.
Fenêtres : offre gratuite = total « à vie » (`lifetime` : 3 pages de bienvenue, jamais remises à zéro, copie unique de l'usage passé par la migration `20261130120000`) ;
offres payantes = période de facturation Stripe (`period`) ; la base sait aussi gérer un quota au jour (`day`, testé) mais aucune offre n'en utilise. Tolérance de renouvellement : 2 jours ;
impayé : 7 jours de relance puis retour à FREE (D6).

**`begin_conversion`** : quota + ligne d'historique + tâches de rendu dans UNE transaction ; demandes d'un même utilisateur sérialisées
(verrou consultatif) ; au plus 3 conversions actives ; rejeu idempotent. Supprimer une conversion de l'historique ne rend jamais de crédit.

**File de rendu** (`claim_render_task`) : `FOR UPDATE SKIP LOCKED` (aucune double attribution, n'importe quel nombre de workers),
priorité de l'offre puis ancienneté puis numéro de page, bail de 5 min, 3 tentatives, balayage des tâches abandonnées (échec +
remboursement). L'historique expire en deux temps (le serveur supprime les fichiers, *puis* marque la conversion) : aucun fichier orphelin.

**RGPD** : supprimer l'utilisateur efface tout (cascade) sauf les factures, conservées (obligation comptable) mais détachées de la personne.

**Appliquer** : `DATABASE_URL=… npm run db:migrate` (transaction par fichier, empreinte SHA-256 : une migration appliquée puis modifiée est
refusée), puis `DATABASE_URL=… npm run db:sync-plans` (synchronise `src/config/plans.ts` → table `plans`). `--status` n'écrit rien.

**Accès depuis l'application** (`src/lib/db.ts`) : une seule connexion serveur ; `withUser(id, …)` ouvre une transaction, bascule vers le rôle
`authenticated` et pose `app.user_id` (`set local` : rien ne survit à la transaction, compatible avec le pooleur de Neon) ; `withService(…)`
pour les opérations du serveur. **Authentification** (J5) : **Better Auth 1.7** (bibliothèque open source, la même que celle gérée par Neon Auth) branchée directement sur vos
tables `auth.users / sessions / accounts / verifications` (migration `…130000_auth_tables`, aucun droit pour les rôles d'application) ; e-mails
transactionnels par Resend (API HTTP). Neon Auth lui-même n'a pas été retenu : la documentation de Neon n'est pas joignable depuis l'environnement
de développement, donc son API n'a pas pu être vérifiée.
**Fichiers** : Vercel Blob en store privé (le mode d'accès est fixé à la création du store).


**Tests** (`npm run test:db`, 121 tests, vrai Postgres 16, ~6 s) : sécurité (RLS partout, liste blanche de fonctions), quotas avec
**concurrence réelle** (16 à 80 requêtes simultanées), conversions/file, isolation entre utilisateurs (scénario 12), « Mon écriture »,
limitation de débit, suppression de compte. Chaque suite a été **validée par mutation** : on introduit volontairement l'erreur
que le test prétend détecter (lecture puis écriture au lieu d'un UPDATE atomique, RLS oubliée, fonction exposée…) et on vérifie
que le test échoue. Environnement : Postgres nu avec un prélude qui reproduit le piège des privilèges permissifs par défaut (`tests/db/prelude.sql`) ;
`storage`) ; le comportement de GoTrue et du vrai Storage sera vérifié au jalon J5.

## 5bis. Annotations : surligneurs, soulignés, barrés, entourés, encadrés (moteur, jalon J3)

Option **`marks`** de `layout.buildDocument` (désactivée par défaut : sans elle, le texte est traité exactement comme avant et les
sorties sont identiques au pixel près — vérifié par les empreintes golden `scan150` / `photo150`).

| Marquage | Effet |
|---|---|
| `==texte==` | surligneur jaune ; `==pink:…==` / `==green:…==` / `==blue:…==` / `==orange:…==` (alias `rose`, `vert`, `bleu`, `jaune`) |
| `++texte++` | souligné ; `++double:…++`, `++wavy:…++` (alias `ondule`) |
| `~~texte~~` | barré |
| `{{texte}}` | entouré (boucle à main levée qui ne se referme jamais exactement) |
| `[[texte]]` | encadré |

Règles (toutes couvertes par test) : un délimiteur fait exactement 2 caractères et doit être **accolé** au texte et **en bordure de
mot** ; `a == b`, `c++`, `x==y`, `====`, `{{}}`, un délimiteur orphelin ou un argument inconnu restent du **texte littéral** — le
texte n'est jamais altéré (contrôle d'intégrité conservé). Une paire tient sur une ligne source ; l'imbrication est permise
(`==pink:++rose et souligné++==`) ; un passage qui s'étend sur plusieurs lignes d'écriture donne une bande par ligne.

Rendu : le surligneur (`js/marker.js`) est peint sur une couche **séparée en mode multiplicatif**, puis multipliée sur le papier
**avant** l'encre : l'écriture reste lisible dessus et les pipelines scan/photo traitent la couleur comme celle du papier. Bords
irréguliers, bouts en biseau, second passage partiel qui fonce au recouvrement, traînées, accumulation d'encre aux extrémités.
Souligné/barré/entouré/encadré sont des **traits à main levée** (`synth.synthMark`) tracés avec le stylo de la page (même encre, même
pression) ; ils sont déterministes (même graine ⇒ mêmes traits). Surligneur, souligné et barré s'arrêtent exactement au marquage
(`==mot==,` ne surligne pas la virgule) ; cadre et cercle gardent le mot entier avec sa ponctuation collée, qui tombe dans leur marge.

## 5ter. Stylos et styles (moteur, jalon J3)

Option de rendu `pen` : `ballpoint` (défaut, **chemin de code d'origine inchangé**, prouvé par une signature mesurée sur la version
précédente), `gel` (dense, régulier), `felt` (feutre fin : trait constant, bavure, boulettes), `fountain` (plume : pleins en
descendant, déliés en montant, encre qui s'accumule), `pencil` (graphite grenu ; crayon + encre « noir » = graphite, + une autre
couleur = crayon de couleur). Droits par offre : `features.pens` et `features.annotations` dans `src/config/plans.ts`. Le serveur
connaît les annotations d'un texte avant tout rendu (`layout.listMarks`) pour refuser ce que l'offre n'inclut pas sans consommer de quota.

12 styles (ordre significatif : les offres donnent accès aux N premiers) : semi, cursive, script, rapide, gaucher, ronde, écolier,
compacte, technique, aérée, brouillon, élégante.

## 5quater. Hébergement Vercel (créé le 2026-11-30)

- **Projet Vercel `manuscrit`** (`prj_PDXyyNbmbYPAWF8KjVQhdJuyd2Tk`), hébergé provisoirement dans une équipe de transition (formule Pro) : **à déplacer dans une équipe
  dédiée à Calamo** (marche à suivre et liste de contrôle : `DEPLOY.md`). Root Directory `handwriting/web`, Node 22, fichiers hors racine inclus. **Non relié à git, aucun déploiement** : rien
  n'est public. **Dépôt GitHub relié le 2026-11-30** (application Vercel limitée au seul dépôt) ; branche de production encore `main` (qui contient
  autre chose) : à régler sur la branche de développement tant qu'il n'y a pas de branche de production dédiée.
- **Store Blob privé `manuscrit-conversions`** (Francfort), connecté au projet (`BLOB_READ_WRITE_TOKEN` en production, preview, development).
- **Base Neon `neon-lime-car`** installée par l'utilisateur depuis le tableau de bord (conditions à accepter à la main) et connectée au projet :
  `DATABASE_URL` (poolée), `DATABASE_URL_UNPOOLED` (directe, utilisée par les migrations) et les variables `PG*`/`POSTGRES_*`. L'installation a aussi
  activé **Neon Auth** (`NEON_AUTH_BASE_URL`) : option sérieuse pour l'authentification du jalon J5, à évaluer à ce moment-là.
- **E-mails (Resend)** : `RESEND_API_KEY` (sensible, ajoutée par l'utilisateur dans Vercel) et `EMAIL_FROM` = `onboarding@resend.dev` (expéditeur de test :
  n'écrit qu'à l'adresse du compte Resend). **Un domaine vérifié sera nécessaire avant toute ouverture au public** ; les inscriptions de tiers échoueront d'ici là.
- **Migrations au déploiement** : `vercel-build` exécute `scripts/predeploy.mjs` — migrations puis synchronisation des offres, **production
  seulement** ; les aperçus ne touchent jamais à la base ; un échec interrompt le déploiement. Personne n'a à manipuler la chaîne de connexion.

## 5sexies. Conversions côté serveur (J4 2/3)

Flux : `POST /api/convert` (session + origine + débit) → `checkRequest` contre l'offre **réelle** → mise en page serveur (texte exact vérifié, pagination
recalculée) → `begin_conversion` (quota atomique + file) et texte stocké **dans la même transaction** → `POST /api/convert/work` (appelé en parallèle par
le navigateur) fait avancer la file page par page (JPEG privés dans Vercel Blob, `<user>/<conversion>/<page>.jpg`) → `GET /api/convert/<id>` (statut, sous RLS)
→ `GET /api/convert/<id>/download?format=pdf|png|zip` (format contrôlé par l'offre ; PNG = une page à la fois, ZIP = toutes). Échec ⇒ nouvel essai puis
**remboursement automatique** ; texte supprimé par déclencheur dès la fin ; suppression volontaire = fichiers puis ligne. Cron minute (production,
`CRON_SECRET`) : vide la file, balaie les tâches bloquées, applique la rétention (fichiers d'abord). Hors production, repli sur un dossier local ;
en production sans jeton Blob : erreur franche, jamais de repli silencieux.

## 6. État par jalon

| Jalon | Contenu | État |
|---|---|---|
| Phase 1 | audit | ✔ terminé (aucun fichier modifié) |
| J3b (moteur) | extraction « Mon écriture » | ✔ moteur + 18 tests ; reste : assistant UI, stockage, limites par offre, test sur vraie écriture |
| J1 | socle Next 16 + i18n + adaptateur moteur + golden + CI | ✔ build, 6 tests, fumée HTTP |
| J2 | base de données, RLS, quotas atomiques, file de rendu | ✔ 8 migrations (dont le quota « à vie » du gratuit), 173 tests SQL (validés par mutation) |
| J3 (1/3) | annotations : surligneurs 5 couleurs, souligné simple/double/ondulé, barré, entouré, encadré | ✔ 13 tests, 34 mutations détectées, golden `marks150` |
| J3 (2/3) | 4 types de stylo (gel, feutre fin, plume, crayon) + 6 nouveaux styles → **12** | ✔ 15 tests stylos (27 mutations détectées), golden par stylo, 12 styles × 6 papiers en intégrité |
| J3 (3/3) | compléments latins (å ø ß ł ą ę ż ğ ı ¿ ¡ ő ā ș…) | ✔ 4 tests ; libellés imprimés de la feuille d'examen : restent en français (à localiser avec l'interface, J4) |
| J4 (1/3) | convertisseur : droits côté serveur, aperçu dans le navigateur (Worker), page `/convert` EN/FR, test e2e Chromium | ✔ en ligne |
| J4 (2/3) | rendu serveur avec quotas, file de rendu, exports PDF/PNG/ZIP, rétention (cron), historique en API | ✔ 23 tests d'intégration (vrai Postgres + vrai moteur), e2e navigateur ; **stockage Blob jamais exercé en conditions réelles** |
| J4 (3/3) | import de fichiers (TXT/MD/DOCX), modèles, Atelier (interface 3 zones, galeries vivantes, Simple/Avancé, téléphone) | ✔ e2e navigateur (45 + 25 contrôles) ; import PDF : non retenu (texte extrait peu fiable) |
| J5 (1/2) | comptes : inscription + confirmation d'e-mail obligatoire, connexion, mot de passe oublié, page de compte, préférences, suppression RGPD, limitation de débit | ✔ 14 tests d'intégration, e2e navigateur ≈ 35 contrôles (dont l'épuisement des 3 pages de bienvenue) ; **inscriptions fermées en ligne tant que l'envoi d'e-mails (Resend) n'est pas configuré** |
| J5 (2/2) | historique des conversions, profil avancé, journal d'audit | à faire (dépend de J4 2/3) |
| J6 | Stripe + dashboard | à faire (Stripe requis) |
| J7 | site, SEO | ✔ **première version en ligne (aperçu)** : accueil, tarifs, FAQ, pages légales (brouillons à faire relire), SEO ; e2e ≈ 190 contrôles, audit d'accessibilité sans violation ; reste : contact, à propos, contenus SEO, **informations légales à renseigner** |
| Grille v2 | gratuit = 3 pages de bienvenue, 4,99 / 8,99 / 17,99 €, micro-entreprise (TVA), séparation d'avec toute autre activité | ✔ `PRICING.md`, `DEPLOY.md` ; **équipe Vercel dédiée : à créer par le titulaire** |
| J8 | admin | à faire |
| J9 | durcissement | à faire |
| J10 | validation finale | à faire |

## 7. Ce qui ne peut pas être vérifié sans vos comptes

Vrais e-mails de vérification/réinitialisation, paiement par carte réel et livraison réelle des webhooks Stripe, DNS/SSL,
limites et temps sur l'infrastructure Vercel réelle. Docker n'est pas disponible dans l'environnement de développement :
pas de pile locale complète ; le SQL (RLS, quotas, scripts de migration) est testé sur un Postgres 16 local.
