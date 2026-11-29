# Manuscrit en SaaS — architecture cible, décisions et état

Document vivant. Le détail du moteur est dans `ARCHITECTURE.md` ; l'historique des modifications dans `SAAS_CHANGELOG.md`.

## 1. Décisions validées

| # | Décision | Choix |
|---|---|---|
| D1 | Où vit le SaaS | `handwriting/web/` (extractible plus tard dans un dépôt dédié) |
| D2 | Rendu | fonctions serverless, une page par appel, file prioritaire en base ; worker dédié seulement si le volume l'exige |
| D3 | Nom / domaine | « Manuscrit » provisoire (marque et domaine à vérifier avant lancement) |
| D4 | Offres | FREE 0 € · STARTER 4,99 € · PRO 9,99 € · PREMIUM 19,99 € — grille dans `web/src/config/plans.ts` (source unique) |
| D5 | Comptage | 1 page A4 rendue = 1 crédit ; pagination calculée par le serveur ; échec = remboursement automatique ; re-téléchargement et PNG gratuits ; FREE : jour UTC ; payants : période de facturation Stripe |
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
Navigateur ─► Next.js 16 (Vercel) ─┬─► Supabase : Auth · Postgres + RLS · Storage privé (URLs signées)
 aperçu : moteur dans un Worker     ├─► Stripe : Checkout · Portal · webhooks signés et idempotents
 (≤ 110 dpi, sans quota)            └─► Rendu final : moteur inchangé + canvas natif, 1 page par appel
```

Règles non négociables (toutes côté serveur) :
1. Le serveur recalcule la pagination et vérifie l'offre (zod, depuis `config/plans.ts`), **puis** consomme le quota
   (`consume_pages()` SQL atomique et idempotent) *avant* de rendre ; un échec déclenche un remboursement automatique.
2. L'abonnement n'est écrit **que** par le webhook Stripe vérifié ; la page de succès affiche « en attente de confirmation ».
3. RLS sur toutes les tables ; écritures sensibles par le service role côté serveur ; Storage privé, URLs signées courtes.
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

## 5. État par jalon

| Jalon | Contenu | État |
|---|---|---|
| Phase 1 | audit | ✔ terminé (aucun fichier modifié) |
| J3b (moteur) | extraction « Mon écriture » | ✔ moteur + 18 tests ; reste : assistant UI, stockage, limites par offre, test sur vraie écriture |
| J1 | socle Next 16 + i18n + adaptateur moteur + golden + CI | ✔ build, 6 tests, fumée HTTP |
| J2 | base de données, RLS, quotas atomiques | à faire |
| J3 | modes moteur (surligneurs…), 12 styles | à faire |
| J4 | convertisseur (UI, API, exports, import) | à faire |
| J5 | comptes | à faire (Supabase requis) |
| J6 | Stripe + dashboard | à faire (Stripe requis) |
| J7 | site, SEO | à faire |
| J8 | admin | à faire |
| J9 | durcissement | à faire |
| J10 | validation finale | à faire |

## 6. Ce qui ne peut pas être vérifié sans vos comptes

Vrais e-mails de vérification/réinitialisation, paiement par carte réel et livraison réelle des webhooks Stripe, DNS/SSL,
limites et temps sur l'infrastructure Vercel réelle. Docker n'est pas disponible dans l'environnement de développement :
pas de pile Supabase locale ; le SQL (RLS, quotas) est testé sur un Postgres 16 local.
