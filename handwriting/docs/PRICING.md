# Plan tarifaire proposé — Calamo

> **Statut : VALIDÉ (P1 à P6 : « oui », 2026-11-30) et appliqué dans `web/src/config/plans.ts`** : filigrane sur FREE, usage commercial
> dès PRO, aperçu « Mon écriture » pour tous, annuel (−17 %), pack +50 pages à 2,99 €. Les prix mensuels restent 0 / 4,99 / 9,99 / 19,99 €.
> **Phase 2 (non construite) : offre BUSINESS, publipostage, API.** Les chiffres ci-dessous sont **calculés** à partir d'hypothèses
> explicites ; celles marquées « à mesurer » ou « à vérifier » doivent l'être avant lancement.

## 1. Ce que la proposition change par rapport au cahier des charges

La grille de prix reste la même (0 / 4,99 / 9,99 / 19,99 €, mensuel, TTC) : elle est cohérente avec le marché relevé (voir §6) et avec
l'achat d'impulsion. Ce qui change, c'est **ce qui pousse à payer** :

1. **Filigrane discret sur l'offre gratuite** (pied de page) — le levier de conversion n°1 des outils de génération. Le gratuit reste
   utile pour essayer, mais pas pour produire un rendu « propre ».
2. **« Mon écriture » devient la raison d'acheter PRO** : voir sa propre écriture générée est l'argument le plus fort de l'outil, et
   l'**aperçu** (1 paragraphe, filigrané, calculé dans le navigateur donc sans coût serveur) est offert aux visiteurs gratuits.
3. **Abonnement annuel** (−17 % : 2 mois offerts) : meilleure trésorerie, moins de résiliations.
4. **Packs de pages ponctuels** (+50 pages, 2,99 €) pour les pics (révisions, rentrée) sans forcer un changement d'offre.
5. **Une offre BUSINESS (≈ 49 €/mois) en phase 2**, quand le publipostage et l'API existeront : c'est là que se trouve la plus grande
   valeur perçue (un service concurrent de cartes manuscrites facture 3 à 4 $ **par carte**).
6. **Accès aux fonctions par offre** (déjà codé et testé) : stylos, annotations, couleurs de surligneur, styles, papiers, DPI, formats.

## 2. Offres recommandées

| | **FREE** 0 € | **STARTER** 4,99 € | **PRO** 9,99 € ⭐ | **PREMIUM** 19,99 € |
|---|---|---|---|---|
| Public visé | essayer | étudiants, usage ponctuel | créateurs, enseignants, particuliers exigeants | gros volumes, petites entreprises |
| Pages | 2 / jour | 100 / mois | 500 / mois | 2 000 / mois |
| Pages max par document | 2 | 20 | 60 | 120 |
| Filigrane | **oui** | non | non | non |
| Styles d'écriture | 3 | 10 | 12 (tous) | 12 (tous) |
| Stylos | bille | bille, gel, feutre | + plume, crayon | + plume, crayon |
| Annotations | surligneur jaune | surligneurs ×3 couleurs, souligné, barré | ×5 couleurs, entouré, encadré | idem |
| Papiers | 3 | 6 | 6 | 6 |
| Rendu | scan | scan | scan + **photo réaliste** | scan + photo |
| Export | PDF 150 dpi | PDF + PNG 200 dpi | PDF + PNG + **ZIP 300 dpi** | idem |
| **Mon écriture** | aperçu filigrané | aperçu | **1 profil** | **5 profils** |
| Historique | 7 jours | 30 jours | 12 mois | 12 mois |
| Réglages | de base | étendus | avancés (graine, irrégularité…) | avancés |
| File de rendu | normale | normale | normale | **prioritaire** |
| Usage commercial | non | non | **oui** | oui |
| Annuel (−17 %) | — | 49,90 € | 99,90 € | 199,90 € |

Statut de chaque ligne : tout ce qui concerne styles, stylos, annotations, papiers, photo/scan, DPI, formats, « Mon écriture »
(moteur) est **déjà construit et testé** côté moteur. L'interface, les comptes, le paiement, l'historique, le ZIP côté serveur
et la file de rendu sont les jalons J4–J6 (voir `SAAS.md` §6). Une page de tarifs ne doit annoncer que ce qui est livré.

## 3. Les fonctions « qui donnent envie de payer »

Classées par valeur perçue ÷ coût de réalisation. **Statut** : ✔ construit · ◐ moteur prêt, interface à faire · ○ à construire.

| # | Fonction | Pourquoi elle fait payer | Offre | Statut | Effort |
|---|---|---|---|---|---|
| 1 | **Mon écriture** (votre propre écriture, depuis une feuille photographiée) | effet « waouh » ; verrou naturel (le profil vit dans le compte) | PRO ×1, PREMIUM ×5 | ◐ | assistant UI 3–4 j |
| 2 | **Rendu photo réaliste** (bureau, lumière, perspective) | rendu indiscernable d'une vraie photo | PRO+ | ✔ | — |
| 3 | **Stylos** (gel, feutre, plume, crayon) et **12 styles** | personnalisation visible dès l'aperçu | par offre | ✔ | — |
| 4 | **Surligneurs 5 couleurs, souligné/ondulé, barré, entouré, encadré** | « un vrai cahier annoté » ; très partageable | par offre | ✔ | barre d'outils 1–2 j |
| 5 | **PNG à fond transparent (encre seule)** | les créateurs superposent l'écriture à leurs planners, cartes, visuels | PRO+ | ○ | ≈ 1 j (la couche d'encre existe déjà) |
| 6 | **Import DOCX / PDF (texte) / Markdown** | gain de temps immédiat sur les longs documents | STARTER+ | ○ | 2–3 j |
| 7 | **Modèles** (lettre, fiche de révision, carte de remerciement, copie d'examen) | démarrage en un clic | tous (certains verrouillés) | ○ | 2 j |
| 8 | **Publipostage CSV** (« Cher {prénom}, … » → N lettres personnalisées, en ZIP) | **la fonction la plus rentable** : remplace un service à 3–4 $ la carte | PREMIUM / BUSINESS | ○ | 3–4 j |
| 9 | **API REST** (clé, quotas, webhooks) | intégrations d'agences et de développeurs | BUSINESS | ○ | 1 sem. |
| 10 | **Préréglages** (style + papier + stylo + encre enregistrés) | rapidité, fidélité de marque | PRO+ | ○ | 1 j |
| 11 | **Plusieurs utilisateurs** (enseignants / équipes) | achats groupés | BUSINESS | ○ | 1 sem. |

Ordre conseillé après l'interface de base : **1 → 4 → 5 → 6 → 8** (les trois premiers sont déjà à moitié faits).

## 4. Économie unitaire (calculée)

Hypothèses : TVA 20 % (France ; la TVA des autres pays de l'UE varie) ; frais Stripe 1,9 % + 0,25 € (cartes européennes standard
1,5 % + 0,25 €, plus une marge pour les cartes premium/hors UE — **à vérifier** sur la page tarifaire Stripe) ; coût variable
**0,003 €/page** (calcul ≈ 1,8 s mesuré + stockage + téléchargements, volontairement pessimiste — **à mesurer en production**) ;
coûts fixes ≈ 80 €/mois (Vercel Pro, Neon (Postgres), Blob, e-mail, domaine, surveillance — **à vérifier**, Vercel Pro est requis pour un usage commercial).

| Offre | Prix TTC | Net après TVA et Stripe | Infra, quota plein | Marge au pire | Marge à 30 % d'usage |
|---|---|---|---|---|---|
| STARTER | 4,99 € | 3,81 € | 0,30 € | 92 % | 98 % |
| PRO | 9,99 € | 7,89 € | 1,50 € | 81 % | 94 % |
| PREMIUM | 19,99 € | 16,03 € | 6,00 € | 63 % | 89 % |

* **Le coût n'est pas la contrainte ; l'acquisition l'est.** À ces tarifs, 14 abonnés couvrent les coûts fixes.
* **Point de vigilance** : PREMIUM au quota plein est l'offre la moins rentable (63 %). Le publipostage et l'API ne doivent donc **pas**
  y être inclus sans limite : ils vont dans BUSINESS.
* **Valeur vie** (marge nette ÷ attrition mensuelle 8 %) : STARTER ≈ 46 €, PRO ≈ 96 €, PREMIUM ≈ 194 €.
* Pack +50 pages : 2,18 € net pour 0,15 € de coût.

### Scénarios (illustratifs, pas des prévisions)

Hypothèses : visiteurs → inscrits 8 % → payants 4 % des inscrits ; mix 60 % STARTER / 33 % PRO / 7 % PREMIUM (ARPU net 6,01 € par abonné) ;
attrition 8 %/mois ; régime établi.

| Scénario | Visiteurs/mois | Abonnés | MRR net | Résultat/mois |
|---|---|---|---|---|
| Prudent | 3 000 | ≈ 120 | ≈ 720 € | ≈ 590 € |
| Base | 10 000 | ≈ 400 | ≈ 2 400 € | ≈ 2 160 € |
| Ambitieux | 30 000 | ≈ 1 200 | ≈ 7 200 € | ≈ 6 650 € |

Ne comptent ni votre temps, ni le support, ni la publicité, ni l'impôt. Les taux de conversion sont des ordres de grandeur courants du
« freemium » : **ils sont à mesurer** dès les premières semaines (tableau de bord admin, jalon J8) et le plan à ajuster.

## 5. Mécanismes de conversion et de rétention

* **Mur « quota atteint »** : message clair + comparaison d'offres + bouton d'achat (jamais de facturation surprise : arrêt net).
* **Fonctions visibles mais verrouillées** dans le convertisseur (stylo plume, cadre, photo…), avec aperçu basse résolution filigrané.
* **Aperçu « Mon écriture » gratuit** (calculé dans le navigateur) : coût serveur nul, effet commercial maximal.
* **Rétention** : historique long, profils d'écriture et préréglages (ce qu'on perd en résiliant) ; après résiliation, profils conservés
  90 jours en lecture seule pour faciliter le retour ; export de ses propres données possible.
* **Pas d'essai gratuit** : l'offre gratuite en tient lieu (moins d'abus). Annulation en un clic depuis le portail Stripe.
* **Anti-abus** (le gratuit coûte presque rien mais attire les faux comptes) : e-mail vérifié, Turnstile, limites par IP (jalon J9).

## 6. Repères de marché relevés (à revérifier avant publication)

* Outil de conversion texte → écriture, 3 niveaux : gratuit (5 conversions/mois), 9 $/mois (100), 19 $/mois (illimité) — [ink-written](https://ink-written.vercel.app/faq).
* HandtextAI : premium ≈ 5,99 $/mois en annuel, 7,99 $/mois au mois — [aidirectory](https://aidirectory.com/handtextai).
* Cartes manuscrites postales (autre produit, mêmes arguments de valeur) : ≈ 3,25 $ la carte + port, abonnements à partir de ≈ 449 $/mois — [G2](https://www.g2.com/products/handwrytten/pricing), [Simply Noted](https://simplynoted.com/blogs/news/handwritten-note-service-cost-pricing-guide-2026).
* Calligraphr (polices à partir de son écriture) : paiement unique ou abonnement ; prix non confirmé par ma recherche — [calligraphr.com/pricing](https://www.calligraphr.com/pricing).
* Frais Stripe cartes européennes : 1,5 % + 0,25 € (standard) — [support Stripe](https://support.stripe.com/questions/pricing-updates-for-businesses-based-in-the-european-economic-area-(eea)) (page de 2023).

## 7. Décisions à prendre

| # | Question | Ma recommandation |
|---|---|---|
| P1 | Filigrane sur FREE ? | **Oui** (pied de page discret) |
| P2 | Conserver 4,99 / 9,99 / 19,99 € ? | **Oui** ; tester 11,99 € pour PRO après 3 mois de données |
| P3 | Ajouter l'annuel (−17 %) et les packs de pages ? | **Oui** (deux prix Stripe de plus, aucune complexité de code) |
| P4 | Ajouter BUSINESS (≈ 49 €) en phase 2 ? | **Oui**, avec publipostage + API + usage commercial |
| P5 | Aperçu « Mon écriture » gratuit ? | **Oui** (calculé côté navigateur) |
| P6 | Fonctions à construire en premier ? | « Mon écriture » (UI), PNG transparent, import DOCX, publipostage |

## 8. Points de vigilance (non négociables)

* **Usage et conformité** : l'outil peut être détourné (devoirs « faits main », faux documents). Charte d'utilisation dans les CGU, ne
  jamais vanter la triche dans le marketing, ne pas viser « faux manuscrit officiel ». À faire relire par un juriste (avec la TVA
  intracommunautaire et le droit de rétractation de 14 jours pour services numériques).
* **Honnêteté de la page de tarifs** : n'afficher que les fonctions livrées ; pas de « illimité » ; pas d'avis clients fictifs.
* **Prix affichés TTC** ; TVA par pays via Stripe Tax (à activer, coût à vérifier).

## 9. Proposition de grille v2 — EN ATTENTE de la réponse du titulaire (2026-11-30)

Rien n'est appliqué : `plans.ts` garde la grille du §2 tant que le titulaire n'a pas répondu. Si « oui », le changement tient en un fichier (`plans.ts`
+ constante `ANNUAL_MONTHS_CHARGED`) et le site, la FAQ et les tests suivent automatiquement.

| | **Gratuit** | **STARTER** | **PRO** ⭐ | **PREMIUM** |
|---|---|---|---|---|
| Prix mensuel TTC | 0 € | 4,99 € | 9,99 € | 19,99 € |
| Pages | 1 / jour + **5 pages de bienvenue** (valables 30 jours) | **150** / mois (avant : 100) | **600** / mois (avant : 500) | 2 000 / mois |
| Annuel (**8 mois payés sur 12**, −33 %) | — | **39,90 €** (3,32 €/mois) | **79,90 €** (6,66 €/mois) | **159,90 €** (13,33 €/mois) |
| Prix par page (mensuel) | — | 3,3 c | 1,7 c | 1,0 c |
| Marge brute, quota plein (mensuel / annuel) | — | 88 % / 83 % | 77 % / 67 % | 63 % / 45 % |
| Marge brute à 30 % d'usage (mensuel / annuel) | — | 96 % / 95 % | 93 % / 90 % | 89 % / 83 % |

Marges : hypothèses du §4 (TVA 20 %, Stripe 1,9 % + 0,25 €, 0,003 €/page, pessimiste). Un compte gratuit actif tous les jours coûte au plus 0,09 € / mois
(1 page/jour) contre 0,18 € (2 pages/jour). Repère concurrent (HandtextAI, relevé par captures) : 150 / 600 / 2 000 pages à 3,99 / 6,49 / 12,99 $ par mois facturés à l'année.

**Coût de réalisation** : Starter, Pro, annuel = `plans.ts` seul (≈ 1 h avec tests). Les **5 pages de bienvenue** (et les **packs de pages** déjà affichés dans `PAGE_PACKS`) exigent
un **solde de pages** qui n'existe pas encore en base (table de crédits + consommation dans `begin_conversion`) : ≈ 1 jour avec tests concurrents. Tant qu'il n'existe pas, le bloc « packs »
n'est plus affiché sur la page des tarifs (il l'était par anticipation).

