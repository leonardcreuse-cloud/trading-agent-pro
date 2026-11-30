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

## 2026-11-29 · J3 (1/3) — annotations : surligneurs, soulignés, barrés, entourés, encadrés

- Ajouts : `js/marker.js` (surligneur multiplicatif), `synth.synthMark` (traits à main levée), analyseur `layout.parseMarks`, option
  `marks` de `buildDocument` (**désactivée par défaut**), `tests/marks.test.js` (13 tests), cas golden web `marks150`
  (texte annoté, mêmes réglages que les autres), cas `marks150` ajouté à la route d'auto-test et à la fumée HTTP. Syntaxe et règles :
  `docs/SAAS.md` §5bis.
- **Non-régression** : empreintes golden `scan150` et `photo150` **inchangées** après tous les ajouts (le nouveau chemin de rendu
  n'existe que si une page porte des bandes de surlignage) ; sans l'option `marks`, une page est strictement identique (test dédié) ;
  moteur 53/53 tests, `tsc` + ESLint propres, Vitest web 19 verts (+1 échec attendu : les 10 styles de STARTER).
- Vérifié : 500 documents aléatoires × papiers × styles × Markdown × sauts de ligne gardent l'intégrité du texte avec annotations ;
  3 000 chaînes hostiles passent l'analyseur sans exception ; bandes et traits placés exactement sur les mots annotés.
- **Méthode — mutation** : 34 défauts introduits volontairement (garde-fous de l'analyseur, positions, couleurs, mode de fusion,
  rognage…), chacun doit faire échouer un test. Premier passage : **5 survivants sur 20** — chaque garde-fou de l'analyseur
  (bordure de mot à l'ouverture, délimiteur accolé à l'ouverture/fermeture, suite de 3+, paire vide) était masqué par un autre ;
  cas ajoutés pour que chacun soit nécessaire à lui seul. Deuxième série : 2 survivants sur 34 (largeur du *dernier* caractère
  confondue avec celle du *premier*, ponctuation séparée par une espace) → cas ajoutés ; une marge de cadre non bornée → borne ajoutée.
  Résultat final : 34/34 détectés.
- Défauts trouvés à l'œil sur les rendus et corrigés : cadre qui coupait les hampes (`d`, `f`), cercle trop serré, double soulignement
  trop serré, point final englobé par un cadre alors que l'utilisateur l'avait écrit dehors. Ce dernier a demandé un arbitrage :
  réduire la marge faisait passer le trait **sur** le point (illisible) ; décision = surligneur/souligné/barré rognés exactement au
  marquage, cadre/cercle gardent le mot et sa ponctuation (qui tombe dans leur marge).
- Corrections d'intégration (défauts des jalons J1/J2, jamais détectés car le workflow GitHub n'a jamais tourné) :
  1. **L'adaptateur du moteur n'avait jamais été commité** : le motif `engine/` du `.gitignore` de `web/` (destiné à la copie générée
     `web/engine/`) ignorait aussi `web/src/lib/engine/`. Les commits J1/J2 poussés sur GitHub ne compilaient donc pas (imports de
     `@/lib/engine` introuvables). Découvert par un refus de `git add` ; motif ancré (`/engine/`) et fichiers ajoutés. Vérifié par un
     **clone propre** de la branche (installation, typage, tests, build) — voir plus bas.
  2. `node --test tests/` échoue sur Node 22 (le dossier est traité comme un module) → motif `"tests/*.test.js"` ; et la découverte
     automatique des tests ramassait les `.ts` de `web/` → script `npm test` du moteur rendu explicite.
- Limites : aucune barre d'outils d'annotation tant que l'interface n'existe pas (jalon J4) ; les marqueurs sont du texte à saisir.

## 2026-11-30 · J3 (2/3) et (3/3) — stylos, 12 styles, compléments latins

- **Stylos** : gel, feutre fin, plume, crayon (`js/ink.js` : table `PENS` + `drawStrokePen`), grain du papier et teinte par stylo dans
  `render.js`. Le stylo à bille n'est pas touché : une **signature figée** (600 traits, mesurée sur le `ink.js` du commit précédent
  récupéré dans git) prouve que son arithmétique est identique ; les empreintes golden `scan150`/`photo150`/`marks150` sont inchangées.
- Défaut trouvé à l'œil et corrigé : la plume ajoutait un point en fin de mot (« machine. », « Watt: ») qui se lisait comme de la
  ponctuation — inacceptable pour un outil qui garantit le texte exact. Boulette de fin supprimée pour la plume, adoucie pour le feutre.
- Mutation : 27 défauts introduits (sens de la plume, densités, bavure, teintes, constantes de la bille…) ; premier passage 4 survivants
  (test qui relisait la table qu'il vérifiait ; arithmétique de la bille non épinglée ; 2 constantes à 2 % près) → signature élargie à
  600 traits et listes explicites ; final 27/27.
- **Styles 7–12** : écolier, compacte, technique, aérée, brouillon (adouci après un premier rendu peu lisible), élégante. STARTER peut
  désormais honorer « 10 styles » : le test `it.fails` de J2 a été remplacé par un test normal.
- **Latin** : å ø ß ẞ ł ą ę ż ğ ı İ ¿ ¡ ő ű ā ē ō ă ů ș ț… (marques ajoutées : rond, point en chef, ogonek, brève, macron, double aigu,
  virgule souscrite ; ø/ł = lettre + barre ; ¿ ¡ = ? ! retournés). `tests/latin.test.js` : tous dessinés (aucun repli), bornés, dans les
  12 styles, texte multilingue exact sur 72 combinaisons style × papier.
- Droits par offre : `pens` et `annotations` ajoutés à `plans.ts` (prix inchangés, en attente de validation du plan tarifaire).
- Reste hors périmètre : libellés imprimés de la feuille d'examen (français) ; grec/cyrillique.

## 2026-11-30 · Plan tarifaire validé (P1–P6) et appliqué

- Décisions de l'utilisateur : filigrane sur FREE, prix inchangés, annuel + packs de pages, BUSINESS en phase 2, aperçu « Mon écriture »
  gratuit, ordre de construction des fonctions premium (voir `PRICING.md`).
- **Filigrane réel** (`render.js` option `watermark`) : une ligne discrète en pied de page, tracée avec le moteur (aucune police système
  requise sur le serveur), posée sur la page AVANT la prise de vue scan/photo — première version posée après, elle sortait de la feuille en
  mode photo (vu à l'œil, corrigé). Test pixel : aucun pixel du corps de page ne change, le pied de page oui ; golden `wm150`.
- `plans.ts` : `watermark`, `commercialUse`, `customHandwritingPreview` par offre ; `annualPriceCents()` (10 mois facturés sur 12) ;
  `PAGE_PACKS` (50 pages, 2,99 €, valables 12 mois, consommés après le quota). Tests : droits monotones, annuel = −1/6, un pack n'est
  jamais moins cher par page que l'abonnement le moins cher.
- Vérifié : moteur 74/74, web 31/31, SQL 107/107, `tsc` + ESLint propres, golden existants inchangés.
- Reste pour les packs : solde de pages + paiement unique Stripe (jalon J6) ; l'annuel : deux prix Stripe de plus (J6).

## 2026-11-30 · Plateforme : Supabase remplacé par Postgres de Vercel (Neon) + Vercel Blob

- Demande de l'utilisateur. Faisabilité vérifiée : Vercel fournit Postgres (Neon, via la Marketplace) et un stockage de fichiers privé
  (Blob, URLs signées) mais **pas d'authentification** : elle sera assurée par une bibliothèque Next.js (jalon J5, choix à valider).
- Couche base rendue **neutre** : migration `…110000_platform.sql` (rôles, `auth.users`, `auth.uid()` lu depuis `app.user_id`), blocs Storage
  Supabase retirés, dossier `supabase/migrations` → `db/migrations`. Les 5 migrations d'origine et leurs politiques RLS sont inchangées.
- Nouveaux : `src/lib/db.ts` (`withUser` = RLS réelle via `set local role`, `withService`), `scripts/db-migrate.mjs` (suivi + empreinte +
  transaction par fichier + verrou), `scripts/db-sync-plans.mjs` réécrit en SQL direct ; `@supabase/*` retirés des dépendances.
- Tests : 119 SQL (107 − 2 tests de stockage Supabase devenus sans objet + 14 nouveaux : migrations idempotentes / modifiées / atomiques,
  synchronisation des offres, client `withUser`/`withService` sans fuite d'identité sur 40 transactions alternées). Mutation : 8 défauts
  introduits, 7 détectés d'emblée ; le survivant (transaction explicite autour d'une migration, redondante pour un fichier simple car le
  protocole l'enveloppe déjà) a donné un test d'atomicité trace/migration → 8/8.
- Défaut de banc de test corrigé au passage : erreurs « connexion coupée » (57P01) non gérées au démontage des bases jetables.
- Au moment de ce commit, rien n'avait été créé chez Vercel ; voir l'entrée suivante.

## 2026-11-30 · J4 (1/3) — convertisseur : droits, aperçu dans le navigateur, page /convert

- `src/lib/converter/policy.ts` : forme de la demande (zod strict) PUIS droits de l'offre (styles, papiers, stylos, encres, rendu, DPI, réglages,
  annotations et couleurs de surligneur lus sur le texte via `layout.listMarks`). Pur, partagé par l'interface et le futur serveur. Tests (8) ;
  mutation : 13 contrôles retirés un à un, 13/13 détectés. Un test garde les valeurs par défaut de l'interface dans les droits du visiteur.
- Aperçu : le moteur tourne dans un **Web Worker** (`public/preview-worker.js`, moteur servi depuis `/engine/`, copie générée par `sync-engine`) :
  le texte ne quitte pas le navigateur, aucun quota, rendu à 100 dpi avec le filigrane de l'offre gratuite. Une annotation hors offre n'est pas
  interprétée (le marqueur reste du texte) et est signalée avec l'offre qui l'accorde.
- Page `/[locale]/convert` (EN/FR) : zone de texte, barre d'annotations (outils verrouillés grisés avec l'offre requise), style/papier/stylo/encre/rendu,
  réglages, aperçu, **vérification du texte affichée** (« les N mots sont sur la page »), caractères non dessinés signalés (grec…).
- **Test e2e dans un vrai Chromium** (`scripts/e2e.mjs`, Playwright, sur le build de production) : 15 contrôles — aperçu non vide, texte vérifié, droits
  (photo, plume, styles, souligné verrouillés), annotation interdite signalée, surligneur visible (1 171 pixels jaunes), caractères grecs signalés,
  version anglaise, aucune erreur de console. Il a révélé 3 défauts de MA page, corrigés : papier par défaut (Seyès) hors de l'offre gratuite
  (l'aperçu restait bloqué), texte d'exemple utilisant des annotations interdites, code d'erreur brut affiché.
- Pas encore : export (PDF/PNG), rendu serveur avec quota, comptes — le texte de la page le dit sans bouton mort.

## 2026-11-30 · J5 (1/2) — comptes : Better Auth sur Neon

- **Choix** : Neon Auth (recommandé dans ma proposition) n'a pas pu être vérifié (documentation Neon injoignable depuis l'environnement) ;
  j'ai utilisé directement Better Auth, dont je lis le code installé, sur les tables du schéma `auth` (migration `…130000_auth_tables`, sans aucun
  droit pour anon/authenticated/service_role). Le déclencheur existant crée le profil avec le nom saisi.
- Serveur : `src/lib/auth/` (fabrique injectable, expéditeur Resend, singleton), route `/api/auth/*` **précédée d'une limitation de débit en base** :
  60 requêtes d'écriture / 10 min par IP, 8 connexions ou demandes de réinitialisation / 10 min **par compte visé** (empreinte de l'e-mail) — une
  première version limitait à 8 par IP, trop strict pour un campus ou un bureau, et a bloqué mon propre parcours de test. Base ou secret absents : 503 propre.
- Règles vérifiées en base réelle (14 tests d'intégration) : confirmation d'e-mail **obligatoire** avant toute session ; mots de passe 10–128 caractères
  stockés en empreinte ; mêmes réponses pour compte inconnu et mauvais mot de passe ; doublon d'inscription sans création ; réinitialisation à usage
  unique qui **révoque les anciennes sessions** (réglage manquant par défaut, trouvé par le test) ; suppression du compte avec mot de passe, en cascade
  (profil, sessions, usage), paiements conservés sans identité ; aucun rôle d'application ne peut lire les tables d'authentification.
- Mutation : 8 réglages de sécurité retirés un à un, 7 détectés ; 1 survivant équivalent (ids UUID générés aussi par la base) et 1 lacune réelle
  (secret court accepté) comblée par un test.
- Pages EN/FR : inscription, connexion, mot de passe oublié, réinitialisation, compte (offre, quota du jour, préférences sous RLS, déconnexion,
  suppression). En-tête commun. **Inscription fermée tant qu'aucun envoi d'e-mail n'est configuré en production** (message « bientôt ouvertes »).
- **Test e2e dans un vrai Chromium + vrai Postgres + vrai serveur Next** (`scripts/e2e-auth.mjs`, 18 contrôles). Il a révélé un défaut de sécurité
  de ma page : un formulaire soumis avant l'hydratation partait en GET et plaçait le **mot de passe dans l'URL** → `method="post"` partout.
- Infrastructure : `BETTER_AUTH_SECRET` (aléatoire, type sensible, jamais affiché) et `MIGRATE_ON_PREVIEW=1` (aperçus) créés dans le projet Vercel ;
  `predeploy` accepte cet interrupteur explicite (123 → 136 tests SQL).

## 2026-11-30 · Infrastructure Vercel créée (nouveau projet)

- Sur instruction de l'utilisateur (« nouveau projet, ne touche pas à l'hébergement existant ») : lecture seule d'abord (équipe,
  projets existants : un seul, d'une autre activité, non touché), puis création du projet `manuscrit` et du store Blob privé
  `manuscrit-conversions`, connecté au projet. Aucun déploiement, aucun lien git, aucune variable secrète lue par moi.
- Constat : la plateforme crée le projet avec Node 26 par défaut → épinglé à Node 22 (version testée).
- La base Neon exige d'accepter ses conditions dans le tableau de bord : vérifié par l'API (« Integration configuration not found »).
- `scripts/predeploy.mjs` + `vercel-build` : migrations et synchronisation des offres au déploiement de PRODUCTION uniquement ; 2 tests
  (jamais hors production, interruption sur erreur sans divulguer l'URL) → 121 tests SQL.


## 2026-11-30 · J4 (2/3) — conversions côté serveur, quotas, exports

- Migration `…110000_conversion_texts` : le texte (≤ 150 000 caractères) ne tient pas dans `params` (20 Ko) ; il vit dans une table sans aucun droit pour les
  rôles d'application et un déclencheur le **supprime dès que la conversion est terminée** (réussie, échouée, annulée, expirée).
- `src/lib/converter/service.ts` : création (droits → mise en page → quota + texte en UNE transaction), `workOnce` (une page de la file, rendu réel, JPEG stocké),
  statut / historique / export / suppression. Routes `/api/convert*` (session, origine contre le CSRF, débit par utilisateur), cron de rétention, `vercel.json`.
- **Vérifié** (23 tests sur vrai Postgres + vrai moteur de rendu + stockage temporaire) : quota exact (2 pages/jour FREE, refus 402 sans rien consommer), plafond de pages
  par document, options et annotations hors offre refusées AVANT le quota, échec de rendu ⇒ nouvel essai puis remboursement, pagination recalculée au rendu
  (changement ⇒ échec + remboursement), PDF réel (une page par page), PNG signé PNG avec résolution, ZIP, formats selon l'offre, isolation entre utilisateurs (statut,
  export, suppression), texte supprimé, filigrane décidé par l'offre, rétention (fichiers puis ligne), chemins de stockage verrouillés (aucune traversée de dossier).
- Mutation : 11 défauts introduits sur le service et le déclencheur, 11 détectés ; 1 survivant assumé (garde d'intégrité à la création : le moteur la garantit déjà
  et la re-contrôle au rendu, impossible à provoquer sans casser le moteur).
- **Interface** : le convertisseur lit l'offre et le quota du compte (droits réels, filigrane seulement en FREE), propose la qualité d'export (≤ DPI de l'offre),
  « Générer » avec progression page par page, puis PDF / PNG (page au choix) / ZIP selon l'offre. Visiteur : invitation à créer un compte (liens réels).
- **Test e2e navigateur du parcours complet** (`scripts/e2e-auth.mjs`, 25 contrôles) : inscription, confirmation, génération d'un document, PDF réel téléchargé (320 Ko),
  quota décompté (1 sur 2), 3e demande refusée sans rien facturer. Corrigés en route : pluriel « 1 pages » ; test instable (le serveur de développement du test
  partageait `.next` avec le build de production → dossier dédié `.next-e2e`).
- Infrastructure : `CRON_SECRET` créé (production, sensible). **Non vérifié ici** : l'écriture/lecture réelle dans Vercel Blob (réseau fermé dans l'environnement de
  développement) — c'est le premier point à contrôler sur le site en ligne.


## 2026-11-30 · V1 — L'Atelier (nouvelle interface du convertisseur)

- **Demande** : « l'interface est ultra basique » ; cible principale étudiants + format entreprise ; réalisme avancé partout ; tout ce qui est proposé, testé puis déployé.
- **Interface en 3 zones** (`src/components/studio/`) : éditeur à gauche, scène d'aperçu au centre (page à l'échelle, zoom ajusté/100 %/200 %, pagination, bande de
  vignettes, « Une autre main »), inspecteur à droite (onglets Écriture · Papier · Stylo · Rendu · Réglages · Export). Bascule **Simple / Avancé** (le mode avancé ajoute
  Rendu, Réglages fins et l'identifiant de la main). Sur téléphone : une zone à la fois + barre de navigation du bas.
- **Galeries vivantes** : chaque écriture, papier, stylo et rendu est une carte dont la vignette est dessinée avec **votre texte** (Worker dédié, temporisé, calculé seulement pour
  l'onglet visible). Ce que l'offre ne permet pas reste visible, grisé, avec l'offre qui le débloque.
- **Éditeur** : annotations par outils (surligneur 5 couleurs, souligné simple/double/ondulé, barré, entouré, encadré) qui conservent l'historique « annuler » du navigateur,
  9 **modèles** bilingues (cours, fiche de révision, copie d'examen, lettre de motivation, remerciement, compte rendu, colis, vœux…) annulables, **import** .txt/.md/.docx
  (traité dans le navigateur ; refus clairs), glisser-déposer, brouillon conservé localement (protégé si le stockage est bloqué).
- **Export** : onglet toujours monté (changer d'onglet ne perd ni la progression ni le lien), qualité ≤ DPI de l'offre, historique avec téléchargement et suppression.
  L'aperçu de l'utilisateur et l'export partagent la même « main » (`seed` accepté par le serveur, validé strictement).
- **Défauts trouvés par le test navigateur et corrigés** : débordement horizontal de l'en-tête sur téléphone (la page s'élargissait et décalait la barre du bas) ;
  zoom 200 % calculé avec la résolution de la demande en cours au lieu de celle du bitmap affiché ; noms de couleurs affichés en anglais brut ; `.next-e2e` parcouru par le lint.
- **Vérifié** : e2e visiteur (45 contrôles : droits de l'offre gratuite, styles/papiers/stylos/encres verrouillés, annotations, modèles + annulation, import, pagination,
  zoom, brouillon, téléphone, EN/FR, aucune erreur console) ; e2e comptes (génération d'un vrai PDF, quota, historique, onglets) ; 53 tests unitaires ; 162 tests SQL ; smoke serveur.
- **Veille** : `docs/COMPETITORS.md` réécrit à partir des captures de handtextai.com (formules, tableaux, images, collage ChatGPT, offre Business). Ordre revu : formules,
  tableaux, collage intelligent avant les imperfections.
- **Non fait / suite** : formats (A5, Letter), marges, alignement, en-tête d'examen (V1b) ; collage intelligent + parcours en 3 étapes (V1c) ; formules et tableaux (V2a/V2b).


## 2026-11-30 · V1c — Collage intelligent et parcours d'accueil

- **Collage intelligent** (`src/lib/paste/html.ts`) : le HTML du presse-papiers (ChatGPT, Word, pages web) garde ses **titres** (`#`), **listes** (`-`, `1.`, imbriquées),
  **tableaux** (`| a | b |`), **surlignage / souligné / barré** (seulement si l'offre les permet) et **formules** (LaTeX source de KaTeX/MathJax → `$…$`, `$$…$$` ; elles restent du texte
  tant que le moteur ne les dessine pas, et l'interface le dit). Gras/italique/liens : texte seul. Si le collage n'apporte rien de plus que le texte brut, le navigateur le gère
  normalement (l'historique « annuler » est conservé dans les deux cas).
- **Sûreté** : aucun DOM construit, aucun HTML réinséré (analyseur lexical qui ne produit que du texte) ; scripts, styles, commentaires conditionnels de Word, contenus décoratifs
  ignorés ; le contenu d'un `<script>` est du texte brut (ses fermetures ne ferment rien dans le document). Temps linéaire démontré par test (8 000 paragraphes + 4 000 puces < 1,5 s ;
  150 000 niveaux d'imbrication ; 300 000 fermetures orphelines).
- **Défaut de performance trouvé par ce test** : accumuler la sortie dans une chaîne et la relire à chaque balise rend V8 quadratique (6,4 s sur 700 Ko) → sortie en liste de morceaux
  (même test : < 0,6 s).
- **Vérifié** : 24 tests ; mutation : 28 défauts introduits, 24 détectés, 4 survivants analysés et assumés comme équivalents (nettoyage final déjà garanti ailleurs, élément ignoré
  dont l'effet est de toute façon annulé, saut de ligne nul, `<li>` implicite sans effet sur la sortie) ; e2e navigateur (collage réel d'un HTML riche, message, rendu sans avertissement).
- **Parcours d'accueil** en 3 étapes à la première visite (fermable, retenu sur l'appareil). **Défaut trouvé par le test e2e** : les préférences d'affichage (mode avancé, onglet,
  accueil) étaient écrasées par leurs valeurs par défaut AVANT d'être lues → jamais restaurées. Corrigé (écriture seulement après lecture) et couvert par le test.


## 2026-11-30 · V2a — Formules mathématiques écrites à la main

- **Syntaxe** : `$…$` (dans une ligne) et `$$…$$` (formule isolée, centrée, qui réserve autant de lignes que sa hauteur l'exige) avec du LaTeX usuel : fractions, exposants/indices,
  racines (`\sqrt[3]{x}`), `\left( … \right)` étirés, `\sum \prod \int \lim` avec bornes (empilées en display, sur le côté en ligne), fonctions (`\sin`, `\log`…), lettres grecques,
  symboles (`\leq \to \infty \partial \in`…), accents (`\vec \hat \bar`), `\text{…}`, matrices et systèmes (`pmatrix`, `bmatrix`, `cases`, `aligned`).
- **Principe** (`js/math.js`) : le LaTeX est analysé en arbre ; chaque feuille est écrite par le MÊME moteur de tracé que le texte (aucune occurrence identique) ; les boîtes sont
  assemblées à la façon de TeX (fraction = numérateur / trait tracé à la main / dénominateur ; exposant réduit et relevé ; racine = signe + trait de dessus ; délimiteurs étirés tracés).
  Le résultat a le format d'un mot : toute la chaîne (stylos, papiers, scan/photo, PDF) le traite comme du texte. **Grec et symboles** ajoutés aux glyphes (aussi dessinés dans le texte courant).
- **Le texte n'est jamais altéré** : les formules sont remplacées par un jeton opaque AVANT toute heuristique (Markdown, annotations, titres) ; l'intégrité compte une formule comme un mot.
  Règles de Pandoc contre les faux positifs (« coûte $5 et $6 » reste du texte). Une formule illisible (commande inconnue, accolade manquante) est dessinée au mieux, signalée
  (« n formule(s) écrites telles que saisies ») et jamais perdue. Une formule plus large que la ligne est **coupée après un opérateur** (+, −, =, ≤…) puis répartie sur les lignes
  (annotation et intégrité conservées), ou réduite uniformément (plancher 50 %) si aucun point de coupure.
- **Compatibilité** : option `cfg.math` (désactivée par défaut) ; sans elle, chemin d'origine inchangé (tests golden identiques). Éditer une formule ne change pas l'écriture du texte autour
  (clés de variation indépendantes). Incluses dans toutes les offres (levier tarifaire possible plus tard : un seul `if`).
- **Interface** : bouton Σ dans l'éditeur (palette : fraction, puissance, indice, racine, somme, intégrale, limite, parenthèses, matrice, système, grec, symboles) ; insère du LaTeX au curseur,
  entoure de `$` seulement hors formule, remplace la sélection. Les formules collées depuis ChatGPT (KaTeX) arrivent déjà en `$…$` (V1c).
- **Vérifié** : 21 tests moteur (extraction et faux positifs, analyse, tolérance, géométrie, déterminisme, largeur/coupure, intégrité, annotations/Markdown intacts, cache partagé, formules
  hostiles : 3 000 accolades imbriquées, 450 formules…) ; **mutation : 33 défauts introduits, 33 détectés** ; 5 tests serveur (rendu Node, droits) ; e2e navigateur (palette, formule mal formée,
  grec). Défauts trouvés par ces tests et corrigés : `\frac13` lu comme « 13 », espace final de `\text{si }` perdue, formule en ligne débordant de la marge, cache périmé après modification d'une formule.
- **Limites connues** : une formule inline très haute (fraction empilée) chevauche les lignes voisines, comme à la main ; les fallbacks de caractères non dessinés dans un exposant restent à la ligne de base ;
  pas de `\binom` hors parenthèses, d'alignement `&` multi-colonnes avancé ni de `\overbrace`.


## 2026-11-30 · V2b — Tableaux manuscrits

- **Syntaxe** (`js/table.js`) : lignes consécutives `| a | b |` (≥ 2 lignes) ; `|:--:|--:|` en 2e ligne = en-tête + alignements (gauche, centre, droite) ; `\|` = barre littérale ; rangées irrégulières complétées ;
  plafonds 200 rangées × 12 colonnes, 40 tableaux (au-delà : texte ordinaire). Le tableau est remplacé par un jeton opaque AVANT toute heuristique (comme les formules).
- **Rendu** : colonnes ajustées au contenu (proportionnelles si ça déborde), texte de chaque cellule renvoyé à la ligne, un mot plus large que sa colonne est écrit plus petit (plancher 55 %),
  une rangée n'est jamais coupée par un saut de page, la grille est retracée sur chaque page (cadre, lignes, colonnes, double trait sous l'en-tête, débordements aux angles). Sur papier réglé,
  chaque ligne de texte occupe autant de lignes de papier que nécessaire pour que la grille n'écrase pas l'écriture (petits carreaux : 2).
- **Dans les cellules** : annotations (`==…==`), Markdown, formules `$…$` ; une barre dans une formule n'est jamais un séparateur. Intégrité : mots des cellules vérifiés dans l'ordre de lecture
  (rangée par rangée, cellule par cellule), y compris d'un tableau réparti sur plusieurs pages.
- **Interface** : bouton Tableau (modèle 3 colonnes, sur sa propre ligne) ; le collage d'un tableau HTML/Word/ChatGPT donne un tableau, avec ligne d'en-tête si la 1re rangée est faite de `<th>`.
- **Compatibilité** : option `cfg.tables` (désactivée par défaut) ; sans elle, chemin d'origine inchangé (golden identique). Incluse dans toutes les offres.
- **Vérifié** : 12 tests moteur + 2 tests serveur + 1 test de collage ; **mutation : 26 défauts introduits, 25 détectés, 1 survivant équivalent** (tri de sûreté des cellules, déjà garanti par l'ordre d'insertion) ;
  e2e navigateur (bouton, rendu, mots vérifiés). Défauts relevés par les tests : une ligne de tableau à plusieurs lignes pouvait être coupée par un saut de page (placée sur la mauvaise page) — couverte par un test
  qui mesure l'étalement vertical de chaque rangée.
- **Pas encore** : images insérées dans le document (V2b suite), cellules fusionnées, tableaux sans barres de bord.


## 2026-11-30 · V1b — Formats de page, marges, alignement, en-tête de copie, numéros de page

- **Formats** : A4 (défaut), **A5**, **US Letter** (`papers.withFormat`, copie du papier d'origine, jamais modifié). Le pas des lignes reste celui d'un cahier ; en A5, marges ×0,77 (horizontales) et ×0,85
  (verticales) pour garder une zone d'écriture utile ; la ligne de marge imprimée suit et le texte ne la franchit jamais. La feuille d'examen (en-tête imprimé à positions fixes) reste en A4.
- **Marges** étroites / normales / larges (×0,6 / ×1 / ×1,5, bornes minimales). **Alignement** à gauche / centré / à droite (titres et paragraphes ; listes, formules isolées et tableaux gardent leur place ; une ligne pleine ne bouge pas).
  **Numéros de page** dans la page quel que soit le format. **En-tête de copie d'examen** : 5 champs (nom, prénom, n° étudiant, date, épreuve, 60 caractères max) écrits à la main dans le cadre imprimé, hors texte vérifié.
- **Droits** : A5 et US Letter à partir de STARTER (`features.pageSizes`, source unique `plans.ts`) ; refus côté serveur AVANT tout quota (`page_size_locked`). Champs optionnels : une requête sans eux = A4 / marges normales / à gauche.
  **À synchroniser en base** : la nouvelle clé `pageSizes` des offres est écrite par `npm run db:sync-plans` (fait automatiquement au déploiement de production).
- **PDF** aux dimensions du format choisi (A5 = 419,5 × 595,3 pt, Letter = 612 × 792 pt) ; les conversions antérieures restent en A4.
- **Interface** : section « Page » de l'onglet Papier (format avec cadenas et offre, marges, alignement, numéros) ; sur la feuille d'examen, formulaire d'en-tête (format et marges désactivés, note explicative).
- **Vérifié** : 8 tests moteur (toute combinaison papier × format × marges : intégrité et mots dans les marges ; A5 > A4 en pages ; alignements ; en-tête), 7 tests de droits/modèle, 2 tests serveur sur base réelle
  (A5 refusé en FREE sans consommer de quota, accepté en STARTER ; PDF A5 ; en-tête), e2e navigateur (A5/Letter verrouillés, marges/alignement/numéros redessinent la page).
- **Outil** : `tools/render-sample.js` accepte `--format --margins --align --numbers --header` pour contrôler un rendu à l'œil.


## 2026-11-30 · V2 (1/n) — Imperfections : mots barrés puis réécrits, taches d'encre

- **Réalisme** : option « Naturel » (niveaux 0–3). Un mot de 4 lettres ou plus est parfois écrit avec une faute plausible (lettres échangées, doublée, oubliée ou voisine), **barré**, puis réécrit correctement ;
  quelques gouttes d'encre tombent entre deux lignes. Taux : 1,2 % / 3 % / 6 % des mots, 0,5 / 1,3 / 2,6 taches par page.
- **Le texte n'est jamais altéré** : le mot barré est un *décor* (aucun jeton, hors du contrôle d'intégrité) ; la décision est liée au **mot et à son rang d'apparition** (modifier le texte ailleurs ne déplace pas les ratures) ;
  ni chiffres, ni ponctuation, ni mots courts, ni mots collés par une espace insécable, ni formules ; fonctionne dans les cellules de tableau. Niveau 0 ou absent : document strictement identique (golden inchangé).
- **Droits** : plafond par offre (`features.maxImperfections` : FREE 0, STARTER 2, PRO/PREMIUM 3), refus serveur avant tout quota (`imperfections_locked`). **À synchroniser en base** au déploiement (`db:sync-plans`, automatique en production).
- **Interface** : section « Naturel » de l'onglet Stylo (4 niveaux, cadenas et offre sur ceux qui sont verrouillés).
- **Vérifié** : 6 tests moteur (identité au niveau 0, intégrité à tous les niveaux avec annotations/formules/tableaux/listes, taux par niveau, faute toujours distincte du mot, liaison au mot, taches sous la ligne et dans la page) ;
  **mutation : 11 défauts introduits, 11 détectés** (2 mutants équivalents écartés avec le code mort qu'ils révélaient) ; test serveur sur base réelle ; e2e navigateur.


## 2026-11-30 · V2 (2/n) — Scène de la photo

- Mode photo (Pro+) : **décor** (bureau en bois / blanc / sombre), **réalisme de la prise de vue** (0,3–1) et **pliures de la feuille** (0–1) réglables, avec vignettes vivantes des trois décors.
  Aperçu et export utilisent les mêmes réglages (l'aperçu avait auparavant 0,2 de pliures contre 0,3 à l'export : harmonisé à 0,3). Défauts inchangés (bois, 0,7, 0,3) : golden identique.
- Validation serveur (bornes) ; sans effet en mode scan. **Vérifié** : 3 tests (validation, modèle, rendu réel : bureau sombre plus sombre que bois, blanc plus clair que sombre, l'intensité change le rendu).


## 2026-11-30 · Nom du produit : Calamo

- Choix de l'utilisateur après une présélection (Calamo, Plumeo, Handly, Fichtre…). Écartés après recherche : Scribo (police d'écriture manuscrite), Penly, Pluma, Penna, Graphia, Encrio (trop proche d'Encyro).
- Le nom est centralisé dans `web/src/config/brand.ts` (en-tête, titres, e-mails, noms de fichiers, filigrane, accroche de l'accueil via `{brand}`) ; le moteur est renommé (PDF, feuille de capture, filigrane par défaut).
  Seule la bascule du filigrane par défaut modifie un test de référence pixel (`wm150`), régénéré et relu.
- **Identifiants techniques conservés exprès** : clés de stockage local, noms de paquets, projet d'hébergement (les renommer effacerait les brouillons des utilisateurs sans rien apporter).
- **À faire avant le lancement** : disponibilité de la marque (INPI, TMview, base de l'OMPI ; classes 9, 41, 42) et des domaines (.com, .fr, .app) ; réservation des comptes sociaux. Non vérifiable depuis l'environnement de développement (DNS bloqué).


## 2026-11-30 · J7 (1/n) — Site public : accueil, tarifs, FAQ, pages légales, référencement

- **Accueil** : accroche, 3 étapes, fonctions, trois démonstrations (formules, tableaux, photo) en **vrais rendus du moteur** (`tools/make-site-samples.sh`, jamais des maquettes), publics (étudiants, entreprises),
  confidentialité, résumé des offres, appel à l'action. **Aucune fausse preuve sociale** : pas de témoignages ni de chiffres d'utilisateurs inventés. Mobile : menu déroulant, pas de défilement horizontal.
- **Tarifs** : cartes mensuel/annuel et tableau comparatif accessible, **entièrement calculés depuis `plans.ts`** (le tableau ne peut pas diverger des droits réels) ; offres payantes en « Me prévenir » tant que le paiement n'est pas ouvert
  (`BILLING_OPEN` à passer à `true` avec Stripe). **FAQ** (12 questions) + JSON-LD FAQPage.
- **Textes sans faits en dur** : « à partir de l'offre {commercialFrom} », « {dpiList} », « {retention} »… sont calculés par `planFacts()` depuis `plans.ts` ; un test vérifie que chaque repère des messages est connu, que EN et FR ont les mêmes clés et
  arguments, et que l'ancien nom n'apparaît plus.
- **Pages légales** (conditions d'utilisation, confidentialité, mentions légales) : **projet de rédaction à faire relire par un juriste**. Les informations de l'éditeur ne sont **jamais inventées** : `src/config/legal.ts` est vide, les pages affichent un bandeau
  « version provisoire », des repères rouges « [à compléter] », sont en `noindex` et exclues du plan du site tant que les 5 champs obligatoires manquent.
- **SEO** : lien canonique, hreflang en/fr/x-default, Open Graph et Twitter (images 1200×630 générées par `tools/make-og.js`, nom écrit par le moteur), JSON-LD (Organization, WebSite, SoftwareApplication, Product, FAQPage), `sitemap.xml` avec alternates,
  `robots.txt` (API et comptes interdits), pages de compte en noindex, un seul `h1` et un seul `main` par page (l'Atelier avait ni l'un ni l'autre : corrigé), icône du site.
- **Défauts trouvés par le test navigateur et corrigés** : débordement horizontal mobile de la page des tarifs (texte masqué `sr-only` hors du conteneur défilant), Atelier sans repère `main` ni `h1`, descriptions de pages légales trop courtes.
- **Vérifié** : 16 tests unitaires (messages, offres, SEO, mentions) ; test navigateur `scripts/e2e-site.mjs` (≈ 150 contrôles : 7 pages × 2 langues, structure, SEO, JSON-LD, images, mobile, bascule de langue, mensuel/annuel, sitemap, robots).
- **Reste à faire pour J7** : page de contact, page « à propos », blog/guides (SEO de longue traîne), consentement si des mesures d'audience sont ajoutées, **textes légaux relus et informations de l'éditeur complétées**.


## 2026-11-30 · Gratuit = 3 pages de bienvenue, nouvelle grille, micro-entreprise, chasse aux bugs

Décisions du titulaire (2026-11-30) : « le gratuit : 3 pages de bienvenue », « abonnements alignés sur la concurrence, un poil moins cher », « on reste en micro-entreprise »,
« Calamo et l'autre activité sont deux choses distinctes ».

- **Quota gratuit « à vie »** : nouvelle fenêtre `lifetime` (3 pages au total, jamais remises à zéro, ni par jour ni par mois). Migration `20261130120000_lifetime_quota.sql` :
  colonne `plans.pages_total`, contrainte « exactement une fenêtre par offre » élargie, `current_entitlement` et `sync_plans` redéfinis (privilèges conservés),
  **copie unique de l'usage passé** (les pages déjà consommées au jour comptent dans le total : personne ne regagne des pages). La fenêtre `day` reste gérée par la base
  (testée avec une offre fictive) mais aucune offre n'en utilise. Les pages de bienvenue déjà utilisées **ne reviennent pas** après un abonnement résilié (compteur distinct de
  celui de la période) ; 16 requêtes simultanées avec 3 pages de quota : exactement 3 réussissent.
- **Interface** : « Pages de bienvenue utilisées : 1 sur 3 » (Atelier et compte) ; quand elles sont épuisées, bandeau explicite + lien « Voir les offres » + bouton de génération
  désactivé ; le serveur refuse tout appel direct (402, avec `window_kind: 'lifetime'` et `remaining`), et le client distingue « toutes utilisées » de « pas assez pour ce document ».
- **Grille** (`plans.ts`, source unique) : STARTER 4,99 € · 150 p/mois, PRO **8,99 €** · **600** p/mois, PREMIUM **17,99 €** · 2 000 p/mois ; annuel **explicite** 41,90 / 71,90 / 143,90 €
  (−30 % / −33 % / −33 %, badge « jusqu'à −33 % » **calculé**) ; `ANNUAL_MONTHS_CHARGED` supprimé. Un test garantit que l'équivalent mensuel de l'annuel reste sous le prix de la
  concurrence relevé (HandtextAI : 3,99 / 6,49 / 12,99 $). Économie recalculée en micro-entreprise dans `PRICING.md` (marges, seuils de TVA et de chiffre d'affaires).
- **Micro-entreprise** : `LEGAL.vatRegime` (`'franchise'` par défaut, à confirmer) ; mention « TVA non applicable, article 293 B du CGI » près des prix, dans les CGU et les mentions
  légales (qui parlent désormais d'« adresse » et de « SIRET ») ; numéro de TVA exigé seulement si `'standard'`.
- **Séparation** : toute mention d'une autre activité retirée des documents ; `DEPLOY.md` décrit l'état de l'hébergement et la marche à suivre pour une équipe Vercel dédiée à Calamo
  (aucune équipe créée, rien transféré).
- **Bugs trouvés et corrigés** :
  1. **Moteur (grave)** : avec les imperfections (Starter et au-dessus) activées, un mot raté puis barré dans une **cellule de tableau** comptait comme un mot vide dans le contrôle
     d'intégrité → « la page ne contient pas tout votre texte » et **export refusé** (34 graines sur 40 en reproduction). Trouvé par un nouveau fuzzing qui combine annotations, formules,
     tableaux, alignement, imperfections, formats et marges (`tests/fuzz-features.test.js`, `FUZZ_N=… FUZZ_SEED=…` pour explorer plus longtemps) ; corrigé dans `layout.js` ; 2 tests de non-régression.
  2. Page d'accueil : deux régions de même nom (`landmark-unique`) ; page des tarifs : titres des offres en `h3` sans `h2` ; zones défilantes (tableau comparatif, aperçu de l'Atelier)
     non atteignables au clavier → ajout de `role="region"`, d'un nom et de `tabindex="0"` avec indicateur de focus (audit axe-core : 0 violation restante).
  3. Inscription : la case de consentement disait « documents bientôt disponibles » alors que les conditions et la politique existent → liens réels (nouvel onglet).
  4. Connexion / inscription affichaient leur formulaire à un utilisateur déjà connecté (le lien « Me prévenir » des offres payantes y menait) → renvoi vers le compte.
  5. Aucune page d'erreur sobre : une erreur imprévue affichait la page technique de Next → `error.tsx` (traduit, « Réessayer », référence à communiquer) et `global-error.tsx`.
  6. Test du pack de pages : l'assertion comparait des centimes à des euros → comparaison par page.
- **Vérifié** : tests unitaires 111, base de données 173 (dont 6 pour le passage de l'ancien quota au quota « à vie » sur une base peuplée), moteur 121, parcours navigateur : site public (≈ 190 contrôles), Atelier
  visiteur (56), comptes (≈ 35, dont l'épuisement des 3 pages, le bandeau, le refus 402 d'un appel direct et les redirections), audit automatique de 40 pages (aucune erreur console, aucun lien cassé,
  aucun débordement horizontal, accessibilité).
