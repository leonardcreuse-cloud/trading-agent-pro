# Plan tarifaire — Calamo

> **Statut : grille v2 DÉCIDÉE par le titulaire et appliquée dans `web/src/config/plans.ts` (2026-11-30).** Gratuit = **3 pages de bienvenue**, une
> seule fois (jamais renouvelées) ; abonnements **alignés sur la concurrence, « un poil moins cher »** ; le titulaire **est en
> micro-entreprise** (EI, SIREN 132312810 ; franchise en base de TVA confirmée le 2026-11-30 : les prix affichés sont des prix nets, sans TVA — voir §8).
> **Phase 2 (non construite) : offre BUSINESS, publipostage, API, packs de pages.** Les chiffres ci-dessous sont **calculés** à partir d'hypothèses
> explicites ; celles marquées « à mesurer » ou « à vérifier » doivent l'être avant lancement.

## 1. Ce que la grille change par rapport au cahier des charges

| | Cahier des charges | **Grille v2 (appliquée)** |
|---|---|---|
| Gratuit | 2 pages par jour | **3 pages de bienvenue, une seule fois** |
| STARTER | 4,99 € · 100 p/mois | 4,99 € · **150** p/mois |
| PRO | 9,99 € · 500 p/mois | **8,99 €** · **600** p/mois |
| PREMIUM | 19,99 € · 2 000 p/mois | **17,99 €** · 2 000 p/mois |
| Annuel | 10 mois payés sur 12 (−17 %) | montants **explicites** : 41,90 / 71,90 / 143,90 € (**−30 à −33 %**) |

Ce qui pousse à payer :

1. **Filigrane discret sur l'offre gratuite** (pied de page) — le levier de conversion n°1 des outils de génération.
2. **Un gratuit qui se goûte puis s'arrête** : 3 pages pour juger la qualité, puis le choix d'une offre. Aucun renouvellement quotidien : un
   étudiant qui veut continuer s'abonne (4,99 €, soit moins de 3,4 centimes la page).
3. **« Mon écriture » devient la raison d'acheter PRO** : voir sa propre écriture générée est l'argument le plus fort de l'outil, et
   l'**aperçu** (1 paragraphe, filigrané, calculé dans le navigateur donc sans coût serveur) est offert aux visiteurs gratuits.
4. **Abonnement annuel** (jusqu'à −33 %) : meilleure trésorerie, moins de résiliations.
5. **Une offre BUSINESS (≈ 49 €/mois) en phase 2**, quand le publipostage et l'API existeront (un service concurrent de cartes manuscrites
   facture 3 à 4 $ **par carte**).
6. **Accès aux fonctions par offre** (déjà codé et testé) : stylos, annotations, couleurs de surligneur, styles, papiers, DPI, formats.

## 2. Offres

| | **FREE** 0 € | **STARTER** 4,99 € | **PRO** 8,99 € ⭐ | **PREMIUM** 17,99 € |
|---|---|---|---|---|
| Public visé | essayer | étudiants, usage ponctuel | créateurs, enseignants, particuliers exigeants | gros volumes, petites entreprises |
| Pages | **3 au total (une seule fois)** | 150 / mois | 600 / mois | 2 000 / mois |
| Pages max par document | 3 | 20 | 60 | 120 |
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
| Annuel (payé en une fois) | — | **41,90 €** = 3,49 €/mois (−30 %) | **71,90 €** = 5,99 €/mois (−33 %) | **143,90 €** = 11,99 €/mois (−33 %) |
| Prix par page (mensuel) | — | 3,3 c | 1,5 c | 0,9 c |

Statut de chaque ligne : tout ce qui concerne styles, stylos, annotations, papiers, photo/scan, DPI, formats, formules, tableaux,
imperfections est **construit et testé**. « Mon écriture » (assistant d'enregistrement), le paiement (J6), l'espace admin (J8) et le
durcissement (J9) restent à faire (voir `SAAS.md` §6). Une page de tarifs ne doit annoncer que ce qui est livré : **les offres payantes
affichent « Me prévenir » tant que `BILLING_OPEN` est faux** (`src/config/site.ts`).

## 3. Les fonctions « qui donnent envie de payer »

Classées par valeur perçue ÷ coût de réalisation. **Statut** : ✔ construit · ◐ moteur prêt, interface à faire · ○ à construire.

| # | Fonction | Pourquoi elle fait payer | Offre | Statut | Effort |
|---|---|---|---|---|---|
| 1 | **Mon écriture** (votre propre écriture, depuis une feuille photographiée) | effet « waouh » ; verrou naturel (le profil vit dans le compte) | PRO ×1, PREMIUM ×5 | ◐ | assistant UI 3–4 j |
| 2 | **Rendu photo réaliste** (bureau, lumière, perspective) | rendu indiscernable d'une vraie photo | PRO+ | ✔ | — |
| 3 | **Stylos** (gel, feutre, plume, crayon) et **12 styles** | personnalisation visible dès l'aperçu | par offre | ✔ | — |
| 4 | **Surligneurs 5 couleurs, souligné/ondulé, barré, entouré, encadré** | « un vrai cahier annoté » ; très partageable | par offre | ✔ | — |
| 5 | **PNG à fond transparent (encre seule)** | les créateurs superposent l'écriture à leurs planners, cartes, visuels | PRO+ | ○ | ≈ 1 j (la couche d'encre existe déjà) |
| 6 | **Import DOCX / Markdown / texte** et **collage intelligent** | gain de temps immédiat sur les longs documents | tous | ✔ | — |
| 7 | **Modèles** (lettre, fiche de révision, carte de remerciement, copie d'examen) | démarrage en un clic | tous (certains verrouillés) | ✔ | — |
| 8 | **Publipostage CSV** (« Cher {prénom}, … » → N lettres personnalisées, en ZIP) | **la fonction la plus rentable** : remplace un service à 3–4 $ la carte | PREMIUM / BUSINESS | ○ | 3–4 j |
| 9 | **API REST** (clé, quotas, webhooks) | intégrations d'agences et de développeurs | BUSINESS | ○ | 1 sem. |
| 10 | **Préréglages** (style + papier + stylo + encre enregistrés) | rapidité, fidélité de marque | PRO+ | ○ | 1 j |
| 11 | **Plusieurs utilisateurs** (enseignants / équipes) | achats groupés | BUSINESS | ○ | 1 sem. |
| 12 | **Formules mathématiques et tableaux manuscrits**, **imperfections naturelles** | cours de maths, sciences, comptabilité : le cas d'usage étudiant n°1 | selon l'offre | ✔ | — |

Ordre conseillé : **1 → 5 → 8** (« Mon écriture », PNG transparent, publipostage).

## 4. Économie unitaire (calculée, micro-entreprise)

Hypothèses : **franchise en base de TVA** (le prix affiché est le revenu : aucune TVA à reverser) ; frais Stripe 1,9 % + 0,25 € (cartes européennes
standard 1,5 % + 0,25 €, plus une marge pour les cartes premium/hors UE — **à vérifier** sur la page tarifaire Stripe) ; coût variable
**0,003 €/page** (calcul ≈ 1,8 s mesuré + stockage + téléchargements, volontairement pessimiste — **à mesurer en production**) ;
coûts fixes ≈ 80 €/mois (Vercel Pro, Neon (Postgres), Blob, e-mail, domaine, surveillance — **à vérifier**, Vercel Pro est requis pour un usage commercial).
La marge ci-dessous est **avant cotisations sociales** (voir plus bas).

**Abonnement mensuel**

| Offre | Prix | Net après Stripe | Infra, quota plein | Marge au pire | Marge à 30 % d'usage | Valeur vie* |
|---|---|---|---|---|---|---|
| STARTER | 4,99 € | 4,65 € | 0,45 € | 90 % | 97 % | ≈ 56 € |
| PRO | 8,99 € | 8,57 € | 1,80 € | 79 % | 94 % | ≈ 100 € |
| PREMIUM | 17,99 € | 17,40 € | 6,00 € | 66 % | 90 % | ≈ 195 € |

**Abonnement annuel** (un seul paiement, donc un seul prélèvement de frais fixes Stripe)

| Offre | Prix annuel | Équivalent mensuel net | Marge au pire | Marge à 30 % d'usage |
|---|---|---|---|---|
| STARTER | 41,90 € | 3,40 € | 87 % | 96 % |
| PRO | 71,90 € | 5,86 € | 69 % | 91 % |
| PREMIUM | 143,90 € | 11,74 € | **49 %** | 85 % |

\* Valeur vie = (net − infra à 30 % d'usage) ÷ attrition mensuelle de 8 %.

* **Le coût n'est pas la contrainte ; l'acquisition l'est.** À ces tarifs, une quinzaine d'abonnés couvrent les coûts fixes.
* **Point de vigilance** : PREMIUM annuel au quota plein est l'offre la moins rentable (49 %). Le publipostage et l'API ne doivent donc **pas**
  y être inclus sans limite : ils vont dans BUSINESS.
* **Compte gratuit** : 3 pages **une seule fois** coûtent au plus **0,009 €** par compte (l'ancien « 2 pages par jour » coûtait jusqu'à 0,18 € par
  mois et par compte actif). Même 10 000 faux comptes ne coûteraient que 90 € : le risque est la charge, pas la facture, d'où l'e-mail
  vérifié obligatoire et les limites par IP (J9 : Turnstile).
* **Cotisations de micro-entrepreneur** : proportionnelles au chiffre d'affaires **encaissé** (activité déclarée : **libérale non réglementée**, donc cotisations de l'ordre de 25 à 26 % —
  **taux à vérifier** sur autoentrepreneur.urssaf.fr ; **ACRE** accordée : taux réduit pendant la première période, sans changer les prix) ; aucune charge n'est déductible (abattement
  forfaitaire). Les frais Stripe et l'hébergement restent à votre charge sans réduire l'assiette : la marge réelle est donc plus basse que ci-dessus.

### Scénarios (illustratifs, pas des prévisions)

Hypothèses : visiteurs → inscrits 8 % → payants 4 % des inscrits ; mix 60 % STARTER / 33 % PRO / 7 % PREMIUM (prix moyen 7,22 €, net Stripe 6,83 € par abonné) ;
attrition 8 %/mois ; régime établi ; paiement mensuel.

| Scénario | Visiteurs/mois | Abonnés | CA encaissé / an | Résultat/mois avant cotisations |
|---|---|---|---|---|
| Prudent | 3 000 | ≈ 120 | ≈ 10 400 € | ≈ 690 € |
| Base | 10 000 | ≈ 400 | ≈ 34 700 € | ≈ 2 500 € |
| Ambitieux | 30 000 | ≈ 1 200 | ≈ 104 000 € | ≈ 7 650 € |

Ne comptent ni votre temps, ni le support, ni la publicité, ni les cotisations, ni l'impôt. Les taux de conversion sont des ordres de grandeur
courants du « freemium » : **ils sont à mesurer** dès les premières semaines (tableau de bord admin, jalon J8) et le plan à ajuster.

### Seuils de la micro-entreprise (à surveiller)

Avec le prix moyen ci-dessus (≈ 86,6 € par abonné et par an) :

| Seuil | Montant | Atteint vers… | Conséquence |
|---|---|---|---|
| Franchise en base de TVA (prestations de services) | ≈ 37 500 € (tolérance ≈ 41 250 €) — **sources divergentes, à vérifier sur impots.gouv.fr** | ≈ 430–475 abonnés | Facturer la TVA (20 % en France) : les prix affichés deviendraient TTC ou la marge baisserait de 17 % |
| Ventes à des consommateurs d'autres pays de l'UE (services numériques) | 10 000 € par an au total dans l'UE — **à confirmer avec un comptable** | ≈ 115 abonnés hors de France | TVA du pays du client (guichet unique OSS), même en franchise en France |
| Plafond de chiffre d'affaires micro (services, 2026) | 83 600 € (ventes : 203 100 €) | ≈ 965 abonnés | Passer au régime réel / société (EURL, SASU) |

La grille actuelle fonctionne en micro-entreprise jusqu'à environ **400 abonnés** sans rien changer ; au-delà, un comptable doit décider du passage au régime
réel (ou d'une société). Le code est prêt : `LEGAL.vatRegime` (`src/config/legal.ts`) passe de `'franchise'` à `'standard'` et les textes de prix suivent.

## 5. Mécanismes de conversion et de rétention

* **Mur « pages de bienvenue utilisées »** ✔ : le compteur « Pages de bienvenue utilisées : 1 sur 3 » est affiché dans l'Atelier et dans le compte ; une fois les 3 pages
  utilisées, un bandeau l'annonce, le bouton de génération se désactive et un lien mène aux offres ; le serveur refuse (402) tout appel direct. Jamais de
  facturation surprise : arrêt net.
* **Fonctions visibles mais verrouillées** dans le convertisseur (stylo plume, cadre, photo…), avec le nom de l'offre qui les débloque.
* **Aperçu « Mon écriture » gratuit** (calculé dans le navigateur) : coût serveur nul, effet commercial maximal.
* **Rétention** : historique long, profils d'écriture et préréglages (ce qu'on perd en résiliant) ; après résiliation, profils conservés
  90 jours en lecture seule pour faciliter le retour ; export de ses propres données possible.
* **Pas d'essai gratuit** : les 3 pages de bienvenue en tiennent lieu. Annulation en un clic depuis le portail Stripe.
* **Anti-abus** : e-mail vérifié (✔), limitation de débit par compte et par IP (✔), Turnstile (jalon J9). Les pages de bienvenue déjà utilisées **ne reviennent pas**
  après un abonnement résilié (compteur « à vie » distinct du compteur de période, testé).

## 6. Repères de marché (à revérifier avant publication)

* **HandtextAI** (captures du titulaire, 2026-11-30) : 150 / 600 / 2 000 pages à **3,99 / 6,49 / 12,99 $ par mois facturés à l'année** (remises annoncées de 33 à 35 %) ;
  **5 pages gratuites, une seule fois**. Les prix mensuels sans engagement ne sont pas affichés (estimation ≈ 5,99 / 9,99 / 19,99 $).
* Outil de conversion texte → écriture, 3 niveaux : gratuit (5 conversions/mois), 9 $/mois (100), 19 $/mois (illimité) — [ink-written](https://ink-written.vercel.app/faq).
* Cartes manuscrites postales (autre produit, mêmes arguments de valeur) : ≈ 3,25 $ la carte + port, abonnements à partir de ≈ 449 $/mois — [G2](https://www.g2.com/products/handwrytten/pricing), [Simply Noted](https://simplynoted.com/blogs/news/handwritten-note-service-cost-pricing-guide-2026).
* Calligraphr (polices à partir de son écriture) : paiement unique ou abonnement ; prix non confirmé par ma recherche — [calligraphr.com/pricing](https://www.calligraphr.com/pricing).
* Frais Stripe cartes européennes : 1,5 % + 0,25 € (standard) — [support Stripe](https://support.stripe.com/questions/pricing-updates-for-businesses-based-in-the-european-economic-area-(eea)) (page de 2023).

### Positionnement : mêmes volumes, prix un peu plus bas

| Volume | HandtextAI (annuel, par mois) | **Calamo (annuel, par mois)** | Écart affiché | HandtextAI (mensuel, estimé) | **Calamo (mensuel)** |
|---|---|---|---|---|---|
| 150 pages | 3,99 $ | **3,49 €** | −12 % | ≈ 5,99 $ | **4,99 €** |
| 600 pages | 6,49 $ | **5,99 €** | −8 % | ≈ 9,99 $ | **8,99 €** |
| 2 000 pages | 12,99 $ | **11,99 €** | −8 % | ≈ 19,99 $ | **17,99 €** |
| Gratuit | 5 pages, une fois | **3 pages, une fois** | | | |

Comparaison **numérique** (un euro vaut en général plus qu'un dollar : l'avantage réel est un peu plus faible, selon le taux de change). Le test
`tests/plans.test.ts` garantit que l'équivalent mensuel de chaque abonnement annuel reste **sous** le prix de la concurrence relevé ici.
Le gratuit est volontairement un peu moins généreux (3 pages au lieu de 5) : à vous de décider si l'écart vaut la perte d'inscrits ; passer à 5 pages
ne coûte qu'une ligne dans `plans.ts` (+ 0,006 € par compte).

## 7. Décisions

| # | Question | Décision |
|---|---|---|
| P1 | Filigrane sur FREE ? | **Oui** (pied de page discret) — appliqué |
| P2 | Prix mensuels | **4,99 / 8,99 / 17,99 €**, alignés sur la concurrence, un peu moins chers — appliqué (2026-11-30) |
| P3 | Annuel et packs de pages | Annuel : **montants explicites 41,90 / 71,90 / 143,90 €** — appliqué. Packs : non construits (pas de table de crédits), **non affichés** |
| P4 | Ajouter BUSINESS (≈ 49 €) en phase 2 ? | **Oui**, avec publipostage + API + usage commercial (non construit) |
| P5 | Aperçu « Mon écriture » gratuit ? | **Oui** (calculé côté navigateur) — appliqué |
| P6 | Fonctions à construire en premier ? | « Mon écriture » (UI), PNG transparent, publipostage |
| P7 | Offre gratuite | **3 pages de bienvenue, une seule fois** (décision du titulaire, 2026-11-30) — appliqué |
| P8 | Statut juridique | **Micro-entreprise** conservée : franchise en base de TVA, prix sans TVA — appliqué dans les textes ; à confirmer sur impots.gouv.fr |

## 8. Points de vigilance (non négociables)

* **Usage et conformité** : l'outil peut être détourné (devoirs « faits main », faux documents). Charte d'utilisation dans les CGU, ne
  jamais vanter la triche dans le marketing, ne pas viser « faux manuscrit officiel ». À faire relire par un juriste (avec le droit de
  rétractation de 14 jours pour services numériques).
* **Honnêteté de la page de tarifs** : n'afficher que les fonctions livrées ; pas de « illimité » ; pas d'avis clients fictifs.
* **Prix et TVA** : tant que le titulaire est en franchise en base, **« TVA non applicable, article 293 B du CGI »** doit figurer près des prix, dans les CGU
  et sur chaque facture (la page des tarifs, les CGU et les mentions légales l'affichent depuis `LEGAL.vatRegime`). Le jour où la franchise prend fin, passer
  `vatRegime` à `'standard'` : les textes affichent alors « TVA incluse » et le numéro de TVA devient obligatoire dans les mentions légales. Stripe Tax
  (TVA par pays) ne sera nécessaire qu'à ce moment-là.
* **Mentions légales d'un entrepreneur individuel** : nom et prénom, adresse (une adresse de **domiciliation** est possible si l'on ne souhaite pas afficher son
  domicile), SIRET, e-mail de contact, directeur de la publication (le même nom) : à renseigner dans `src/config/legal.ts`.
