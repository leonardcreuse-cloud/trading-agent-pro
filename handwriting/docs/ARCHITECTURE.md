# Manuscrit — Convertisseur de texte en écriture manuscrite réaliste

Document d'architecture et de décision. Il suit la méthode demandée :
analyser → choisir → identifier les limites → prototyper → tester → comparer → optimiser.
La section **7** (journal d'évaluation) est complétée avec les mesures réelles obtenues pendant le développement.

---

## 1. Le problème, reformulé en contraintes

| # | Contrainte | Conséquence technique |
|---|-----------|-----------------------|
| C1 | Le texte doit être préservé **à l'identique** (aucun mot ajouté/supprimé/modifié) | Un moteur **déterministe côté texte** : aucun modèle génératif ne doit jamais « réécrire » ou « halluciner » une lettre. Le texte est une donnée, pas un prompt. |
| C2 | Deux lettres identiques ne doivent **jamais** être identiques | Chaque occurrence d'un glyphe est **synthétisée**, pas copiée. |
| C3 | Rendu haute résolution, multi-pages cohérent, **reproductible** | Représentation **vectorielle** (traits) + PRNG à graine : même graine ⇒ même document, à n'importe quelle résolution. |
| C4 | Pas d'API payante obligatoire | Tout tourne **localement** (navigateur), zéro dépendance réseau. |
| C5 | Aspect « stylo bille » (trait, pression, encre) puis « photo de smartphone » | Il faut un **modèle de stylo** et un **pipeline photographique**, pas seulement des formes de lettres. |
| C6 | Outil réellement utilisable (PDF/PNG, aperçu temps réel) | Rendu rapide (aperçu basse définition) + rendu final haute définition, export sans bibliothèque externe. |

---

## 2. Comparatif des approches

| Critère | Polices manuscrites (TTF/OTF/Canvas `fillText`) | SVG (chemins pré-dessinés) | **Génération procédurale de glyphes** (squelettes + bruit + modèle de stylo, rendu Canvas) | Modèles ML (RNN de Graves, GAN/diffusion, API image) |
|---|---|---|---|---|
| **C1** Fidélité du texte | ✅ parfaite | ✅ parfaite | ✅ parfaite (le texte pilote le moteur) | ❌ risque d'hallucination, lettres déformées, mots « inventés » |
| **C2** Variabilité des lettres | ❌ glyphes identiques ; `calt`/`salt` OpenType = 2-3 variantes max, cycliques et repérables | 🟡 il faut dessiner N variantes à la main | ✅ illimitée : chaque lettre est tirée d'une distribution | ✅ très bonne |
| **C3** Reproductibilité / multi-pages | ✅ | ✅ | ✅ (graine + dérives indexées sur la position dans le texte) | ❌ ou 🟡 : dérive de style entre pages, non déterministe selon le backend |
| Résolution | ✅ vectorielle | ✅ vectorielle | ✅ re-rendu à toute résolution (aperçu 100 dpi → export 300 dpi) | ❌ raster 64–1024 px, upscaling nécessaire |
| **C5** Aspect stylo bille (pression, densité, bavures, ratés) | ❌ aplat uniforme | ❌ largeur de trait constante, filtres SVG très lourds | ✅ largeur/densité variables point par point, texture d'encre | 🟡 appris, non contrôlable |
| Contrôle utilisateur (taille, inclinaison, style…) | 🟡 limité (échelle, `skew`) | 🟡 | ✅ chaque paramètre agit sur le modèle | ❌ opaque |
| **C4** Coût / dépendances | Fichiers de police + licences | aucune | **aucune** | poids (30 Mo – plusieurs Go), GPU ou API payante |
| Effort de création initial | faible | élevé | **moyen/élevé** : il faut dessiner des squelettes de lettres | faible côté code, élevé côté infrastructure |

### Pourquoi ni Canvas seul ni SVG seul

*Canvas* et *SVG* sont des **technologies de sortie**, pas des moteurs d'écriture : la vraie question est « d'où viennent les tracés ? ».
On garde **Canvas 2D** comme surface de rendu (traits à largeur variable, modes de fusion `darken`/`multiply` indispensables à l'encre, export `toBlob` JPEG/PNG), car SVG produirait des centaines de milliers de nœuds DOM par page et ne sait pas modéliser la densité d'encre.

### Pourquoi pas les modèles génératifs

* Ils violent **C1** : on ne peut pas garantir « aucun mot modifié ».
* Ils violent **C3** : deux pages générées séparément n'ont pas la même main.
* Le coût (API payante ou GPU) contredit **C4**.

Ils restent pertinents *uniquement* pour entraîner une banque de squelettes — hors périmètre ici.

### Décision

> **Génération procédurale de glyphes à partir de squelettes de traits**, rendue sur **Canvas 2D** avec un **modèle de stylo à bille**, puis composée sur un **papier procédural** et passée dans un **pipeline photographique** (perspective, éclairage, bruit capteur). Export **PDF écrit à la main** (JPEG DCT embarqué) et **PNG/ZIP**.

Une police système n'est utilisée qu'en **dernier recours** pour les caractères sans squelette (symboles exotiques, emojis) afin de ne jamais perdre un caractère du texte.

---

## 3. Architecture

```
 texte ──► parse (paragraphes, titres, listes) ──► tokens (mots + ponctuation collée)
                                                        │
        graine ──► PRNG ──► dérives lentes (pente, taille, pression, ligne de base)
                                                        │
                          ┌─────────────────────────────▼───────────────┐
                          │ SYNTH  (synth.js)                           │
                          │  squelette de glyphe (glyphs.js)            │
                          │   → transformation affine + déformation     │
                          │   → liaisons cursives (entrée/sortie)       │
                          │   → i/t/accents tracés « après » le mot     │
                          │   → lissage Catmull-Rom + bruit corrélé     │
                          └─────────────────────────────┬───────────────┘
                                                        │ mots = traits (x, y, pression) en unités de x-height
                          ┌─────────────────────────────▼───────────────┐
                          │ LAYOUT (layout.js)                          │
                          │  mesure réelle des mots → retours à la ligne│
                          │  marges, alinéas, listes, titres            │
                          │  pagination / « tenir en N pages »          │
                          │  lignes de base : réglures ou feuille libre │
                          │  contrôle d'intégrité du texte              │
                          └─────────────────────────────┬───────────────┘
                                                        │ pages → lignes → mots placés (mm)
        ┌───────────────────────────────┬───────────────┴──────────────┐
        ▼                               ▼                              │
  INK (ink.js)                    PAPER (paper.js)                     │
  stylo à bille : largeur,        fibres, grain, réglures Seyès/       │
  densité, départ/arrêt,          carreaux/lignée/examen, jaunissement │
  ratés, boulettes                                                     │
        └───────────────┬───────────────┘                              │
                        ▼                                              │
              composition multiplicative encre × papier                │
                        ▼                                              │
  PHOTO (photo.js)  homographie (perspective caméra), ondulation du    │
  papier, éclairage directionnel, ombre portée, bureau, vignettage,    │
  bruit capteur, flou léger, plis                                      │
                        ▼                                              │
  EXPORT (pdf.js)  PDF (JPEG DCT) · PNG (pHYs 300 dpi) · ZIP (store) ◄─┘
```

Principes clés :

* **Unité interne = hauteur de x** (x-height = 1). Les mots sont synthétisés une fois, indépendamment de la taille d'écriture : changer la taille ou « tenir en N pages » ne ré-échantillonne pas l'écriture (pas de scintillement d'une lettre à l'autre quand on bouge un curseur).
* **Chaque mot est tiré d'un PRNG forké** `(graine, index du mot)` ⇒ ajouter un mot à la fin du texte ne change pas les mots précédents.
* **Dérives lentes + bruit rapide** : l'écriture réelle n'est pas du bruit blanc. La pente, la taille, la pression et la ligne de base suivent des bruits de valeur à basse fréquence (échelle de ~40-150 caractères) auxquels s'ajoute un bruit propre à chaque lettre. C'est ce qui donne l'impression d'une *main* et non d'un filtre.
* **Rendu séparé en couches** (encre / papier) puis composition multiplicative : le stylo « teinte » le papier (les fibres et réglures restent visibles à travers l'encre claire), comme dans une vraie photo.

---

## 4. Modèle d'écriture (le cœur)

### 4.1 Squelettes
Chaque caractère est décrit par des **traits-squelettes** (polylignes de points de contrôle en unités de x-height), avec :
`entrée` (amorce depuis la ligne de base), `sortie` (queue), `exitHigh` (liaison haute après o/v/w/b/r), des traits **différés** (points des i/j, barres des t, accents) tracés après le mot, et des traits **continus** (`cont`, sans lever de stylo).
Les glyphes sont des *fonctions du style* (`loop`, `round`, hauteur des hampes…) : une même définition donne une lettre à boucle (cursive) ou à fût droit (bâton).

### 4.2 Synthèse d'une occurrence (jamais deux fois la même)
1. transformation affine propre à la lettre : échelle X/Y, inclinaison = style + dérive + bruit, ligne de base ;
2. **champ de déformation** basse fréquence (sinusoïdes à phases aléatoires) : la lettre est « gauchie », pas seulement décalée ;
3. bruit corrélé le long du trait + dérive des extrémités (boucles qui ne ferment pas, sur/sous-tracés) ;
4. liaisons : suivant le style, probabilité de lier chaque paire ; connecteur plus léger (écriture rapide) ;
5. lissage **Catmull-Rom centripète** → polyligne dense.

### 4.3 Modèle de stylo à bille
* largeur ≈ 0,35–0,6 mm, modulée par la pression (dérive lente + variation par lettre) ;
* **départ** progressif (bille qui « prend »), **fin** effilée, boulette optionnelle ;
* **ratés** d'encre (zones à densité faible) et variations de densité le long du trait ;
* encre **multiplicative** : bleu/noir/rouge avec teinte réaliste (le noir BIC est légèrement bleuté) ;
* grain d'encre modulé par la texture du papier (l'encre « accroche » moins sur les fibres).

### 4.4 Mise en page
* mesure **réelle** des mots synthétisés (pas des approximations de largeur de police) ;
* glue de ponctuation (`!`, `?`, `:`, `;`, `»`… ne démarrent jamais une ligne ; `«`, `(` ne terminent jamais une ligne) ;
* mots plus longs qu'une ligne : seuls coupés, sans trait d'union ajouté (aucun caractère ajouté) ;
* sur papier réglé : lignes de base **calées sur les réglures** (avec bruit), pas de glissement ; sur papier blanc : lignes de base libres, **pente et courbure** variables par ligne ;
* paragraphes : alinéa / ligne sautée / les deux, avec espacement variable ;
* **« Tenir en N pages »** : recherche dichotomique sur un facteur d'échelle (taille + interligne) borné, sans jamais supprimer de texte (débordement signalé si impossible).

---

## 5. Pipeline photographique

Objectif : une image qui passe pour une **photo de smartphone**, pas pour une feuille déformée en perspective. Les indices qui trahissent une image de synthèse sont : page parfaitement plane et uniformément éclairée, ombre dure, absence de profondeur de champ, de compression et de relief, bords trop nets, grain irréaliste. Le modèle les traite un par un :

1. **Papier plat** procédural : fibres discrètes, grain, **« formation » fine** (mottling de 1–3 mm à ~1 %) — pas de gros nuages, qui ressemblent à du bruit de Perlin —, réglures pâles, jaunissement, en-tête d'examen.
2. **Encre** composée en **multiplication**, bords adoucis par les fibres, pores ; un **masque d'encre** est conservé pour le relief.
3. **Caméra à sténopé** : roulis, tangage (5–11°), lacet → homographie complète ; **cadrage main levée** (la feuille peut déborder du cadre).
4. **Relief de la feuille** (champ de hauteur en mm, grille de 193 × 265 nœuds) : courbure, ondulations, bords soulevés et **plis en vrais creux/arêtes** (paire lumière/ombre selon la lampe, pas un trait dessiné à plat). Les normales donnent :
   * l'**éclairage** (lampe directionnelle + ambiance) ;
   * le **déplacement apparent** des lignes (parallaxe) et des bords légèrement irréguliers ;
   * l'**ombre portée** sur le bureau, **physique** : un point du bord à la hauteur h projette son ombre décalée de −h·(Lx,Ly)/Lz. Résultat : un trait de contact très fin partout, et une ombre plus large seulement où la feuille se soulève, côté opposé à la lampe. Le **bureau, plat, a sa propre grille d'éclairage** (sans le relief de la feuille).
5. **Micro-relief** : grain **fin** (octaves hautes d'une tuile de bruit, quelques % d'amplitude) sous lumière rasante ; l'**encre est légèrement en creux** (dérivée du masque d'encre).
6. **Lumière** : dégradé de fenêtre ; **ombre d'un bord de téléphone / bras** (demi-plan à pénombre de 16–48 mm) ; ombre douce de la main ; **reflet allongé** (gaussienne anisotrope) ; **teinte chaude dans la lumière, froide dans l'ombre** ; vignettage ; courbe de tons.
7. **Bords de la feuille** : coins arrondis, **tranche** claire ou sombre selon que le bord fait face à la lampe, ombre de contact.
8. **Traitement « smartphone »** : **clarté locale** (HDR) à l'échelle de quelques mm, **profondeur de champ** réelle (le flou dépend de la profondeur 1/w de chaque pixel), **bruit** de luminance + **chroma** basse fréquence (plus fort dans les ombres), **recompression JPEG** réelle.

Bureaux : bois (lames de largeur irrégulière, grain fin), blanc, sombre.

### 5 bis. Scan à plat — le rendu par défaut

Demande : « photo de téléphone sur un bureau **ou** scan, vois ce qui fait le plus réel ». Les deux ont été rendus côte à côte, avec la même graine, puis comparés à 100 %.

**Verdict : le scan est plus crédible.** Il évite les deux choses que le modèle simule le moins bien (éclairage 3D, bureau), et un document scanné est précisément ce qu'on reçoit en pratique. La photo reste disponible quand on veut explicitement une prise de vue.

Le « scan » n'est pas la page plate parfaite d'avant (qui ressemblait à un PDF, pas à un scan). C'est un **simulateur de scanner** :

* feuille **légèrement de travers** sur la vitre (≈ ±0,35°) avec liseré de **fond de capot** (blanc ou noir) ;
* **ombre de la tranche** côté opposé à la lampe, bord de la feuille quasi fondu dans le capot blanc ;
* **zone mal plaquée** près d'un bord (assombrie), léger dégradé de lampe, légère dominante froide ;
* **bandes horizontales** et **traînées verticales** du capteur, **poussières** et parfois un **poil** sur la vitre ;
* **accentuation** (halo autour des traits), bruit fin, **compression JPEG** réelle ;
* **blanc réglé comme un vrai scanner** (« auto-levels ») : le blanc du papier est calé sur celui du capot ; sans cela la feuille paraissait grise ;
* **show-through** : le texte de l'autre face, en miroir, très pâle (curseur « Transparence du verso ») ;
* **moiré** discret : les lignes imprimées s'éclaircissent par segments, comme lors d'un échantillonnage de trames ;
* le curseur « Réalisme » règle l'ensemble des défauts.

Essai abandonné : des **objets flous en bord de cadre** (livre, tasse, stylo) pour donner du contexte au bureau de la photo. Même avec des tons neutres et un flou large, ils ressemblaient à un défaut de rendu (bande bleue, tache brune) ; désactivés par défaut (`clutter`).

Tout est reproductible (graine) et piloté par un curseur de **réalisme photo** (0 = scan, 100 = prise de vue marquée) ; « Plis & traces » règle la présence des plis.

---

## 6. Limites connues (et assumées)

| Limite | Détail | Parade |
|---|---|---|
| Qualité bornée par les squelettes | Les lettres sont dessinées à la main en code ; un calligraphe verrait des « tics » communs (même architecture de lettre). | Variété par déformation + 6 styles ; l'architecture accepte de nouveaux squelettes sans toucher au moteur. |
| Alphabet latin | Squelettes : lettres latines, accents français/européens (par composition), chiffres, ponctuation courante. | Autres caractères : police système en secours (texte jamais perdu) ; signalé dans l'interface. |
| Pas d'adaptation sémantique | Le moteur ne « sait » pas qu'un mot est important (pas de surlignage, de rature contextuelle). | Soulignement des titres ; ratures hors périmètre. |
| Photo = modèle, pas photographie | Pas de vrai 3D (froissements complexes, doigts, objets posés). | Champ de hauteur + éclairage physique + profondeur de champ suffisent pour une feuille posée sur un bureau. |
| Aperçu ≠ rendu final | L'aperçu est calculé à ~100 dpi pour rester interactif. | Mêmes graines et mêmes paramètres : l'export est le même document, plus net. |
| Visionneur d'artefacts | Testé dans une iframe `sandbox="allow-scripts"` à CSP stricte, pas dans le visionneur réel. | `tools/sandbox-test.js` ; le chemin de téléchargement passe par la capacité `downloads`. |
| Thread principal | Le rendu final est découpé en tranches (UI non bloquée) mais n'utilise pas de Worker (compatibilité `file://`). | Découpage par lignes + progression. |
| Détectabilité | Ce n'est pas un faussaire de signature : un expert en graphologie ou un outil de détection d'images synthétiques pourra reconnaître un rendu procédural. | Hors objectif. |

---

## 7. Journal d'évaluation

Méthode : chaque itération = rendu → inspection visuelle (planches de glyphes, pages complètes, détails à 100 % à 300 dpi) → défaut identifié → correction → test de non-régression.

### 7.1 Défauts trouvés et corrigés pendant le développement

| # | Constat (mesuré ou vu) | Cause | Correction |
|---|---|---|---|
| 1 | « écriz », « traverze » : le **s** cursif se lit « z » | forme en « ʃ » ambiguë | S d'imprimerie dans tous les styles, stylo levé à cet endroit (fréquent en semi-liée) |
| 2 | « agrieole », « conelusion » : le **c** lié ressemble à un « e », et « cl » à un « d » | la liaison entrante traverse la panse du c | probabilité de liaison vers/depuis « c » réduite, paires `c→l/h/k/t/b/f` interdites |
| 3 | **Test d'intégrité en échec** : `(«révolution` au lieu de `(«` `révolution` | la colle de ponctuation ouvrante fusionnait deux tokens | atomes séparés mais insécables ; test ajouté, puis fuzzing |
| 4 | Capitales et chiffres « élancés » | glyphes trop étroits | élargissement ×1,22 / ×1,14 |
| 5 | Mots trop serrés | espace = 0,85 x-height | 1,05 – 1,3 selon le style |
| 6 | Chiffres chevauchés en style serré (« 21804567 » → « 280567 ») | écart négatif appliqué aux glyphes sans liaison | écart plancher pour chiffres/capitales/ponctuation |
| 7 | Titre **souligné à travers le texte** | pente du soulignement trop forte sur ligne longue | pente ÷5, trait abaissé |
| 8 | Fibres du papier = « cheveux » pâles | longueur 6 mm, opacité trop forte | 0,7–3,2 mm, opacité ÷2 |
| 9 | Bureau en bois : flou de mouvement → carton ondulé → veines cartoon | bruit étiré, sinusoïde régulière | veines fines à espacement irrégulier (bruit basse fréquence dans la phase), joints de lames |
| 10 | Tache de lumière trop marquée | amplitude du spot | amplitude ÷2 |
| 11 | Une seule « architecture » par lettre (seule la déformation variait) | un squelette par caractère | 4 variantes de forme par lettre (largeur des boucles, hauteur des hampes) tirées par occurrence |
| 12 | Sélecteur de qualité d'export dans un groupe replié | ergonomie | déplacé dans la barre du haut |
| 13 | Numéro de page chevauchant le cadre d'en-tête (copie d'examen) | position fixe | en bas de page pour ce papier |

**Deuxième passe — « la photo n'est pas assez réelle »** (retour utilisateur) : diagnostic honnête de ce qui trahissait la synthèse, puis refonte du pipeline photo (§5).

| # | Constat (vu sur les rendus) | Cause | Correction |
|---|---|---|---|
| 14 | Page « scan avec perspective » : plane, uniforme, parfaitement cadrée | seule l'homographie était simulée | champ de hauteur + éclairage physique ; ombre de la main ; cadrage main levée |
| 15 | Ombre dure et régulière de la feuille sur le bureau | ombre analytique fixe | ombre décalée à l'opposé de la lampe, plus large aux bords soulevés ; puis amplitude réduite (halo trop sombre sur bureau blanc) |
| 16 | Texte « net comme du vectoriel », sans grain | aucune profondeur de champ, ni compression, ni relief | flou par profondeur réelle, bruit capteur, JPEG réel, micro-relief du papier, encre en creux |
| 17 | Bois = bandes régulières à joints marqués (tout en restant « faux » après 3 tentatives) | veines périodiques | lames de largeur irrégulière, grain fin à faible contraste, adouci par la profondeur de champ |
| 18 | Encre « feutre gel » uniforme | densité quasi constante | teinte plus claire, variation de densité ×2, bords doux |
| 19 | Réglures trop franches | alpha trop élevé | alpha et épaisseur réduits |
| 20 | Écriture trop régulière à 100 % | gabarits de variation prudents | variations ↑ (taille, base, pente, départs de ligne, espaces) |

**Troisième passe — « la lumière et le papier en particulier »** (retour utilisateur ; l'écriture était jugée satisfaisante) :

| # | Constat (vu sur les rendus) | Cause | Correction |
|---|---|---|---|
| 21 | **Nuages sombres** sur le papier (look « bruit de Perlin ») | mottling de 7 à 30 mm à ~5 % | formation fine (1–3 mm, ~1 %) ; gros nuages réservés au papier vieilli |
| 22 | Grain « micro » en réalité de 4 à 30 mm | tuile de bruit à basses fréquences échantillonnée à 1,9 px/mm | tuile à octaves hautes seulement (`skip`), 5,5 px/mm |
| 23 | **Surcorrection : le papier devenait du crépi** (visible au premier rendu) | amplitude ≈ 5× trop forte, amplifiée par la clarté locale | amplitude ramenée à quelques % (0,085), clarté 0,3 → 0,16 |
| 24 | Teinte trop jaune-crème après ajout du chaud/froid | écart de teinte trop large | écart réduit ; vérifié par mesure (R > G > B partout, jamais de vert) |
| 25 | Plis dessinés à plat, sans relation avec la lampe | trait peint sur la page plate | plis dans le champ de hauteur → paire arête claire / flanc sombre |
| 26 | Éclairage = un seul dégradé lisse | un seul terme | + ombre de bord de téléphone (pénombre large), reflet allongé, teinte chaud/froid, clarté locale |
| 27 | Bords de feuille = traits parfaits | aucune épaisseur | coins arrondis, tranche éclairée/sombre, ombre de contact |
| 28 | Bruit trop « blanc » | luminance seule | + bruit de chroma basse fréquence, plus fort dans les ombres |

**Quatrième passe — « le fond de la feuille : photo sur bureau ou scan ? »** :

| # | Constat | Cause | Correction |
|---|---|---|---|
| 29 | L'ancien « scan à plat » ne ressemblait pas à un scan | page parfaite + un peu de bruit | vrai simulateur de scanner (§5 bis) |
| 30 | Photo : bande bleu marine, puis tache brune en haut du cadre | objets flous de bord de cadre trop contrastés | assagis (tons neutres, flou large), puis **désactivés** : trop souvent pris pour des défauts |
| 31 | Choix du rendu par défaut | — | **scan** : plus crédible à 100 % ; photo conservée en option |

**Cinquième passe — « le fond, les couleurs et les ombres »** (retour utilisateur ; l'écriture et la feuille étaient jugées bonnes). Cette fois les défauts ont été **mesurés** avant d'être corrigés :

| # | Constat (mesure ou vue) | Cause | Correction |
|---|---|---|---|
| 32 | Scan : papier **gris** (219–237) sur capot blanc (244) | pas de réglage du blanc, contrairement à un vrai scanner | « auto-levels » : blanc du papier calé sur celui du capot |
| 33 | Photo : bord de la feuille entouré d'une zone très sombre (134 contre 210 pour le bureau), halo sur ~5 mm | ombre exponentielle isotrope, sans lien avec la lampe | ombre **physique** (décalage ∝ hauteur réelle du bord) + trait de contact fin + diffuse côté opposé à la lampe seulement |
| 34 | Coin de feuille avec un rectangle d'ombre décalé (« seconde feuille ») | décalage trop grand, pénombre dure | hauteur bornée à 1,5 mm, pénombre élargie |
| 35 | « **Cadre** » sombre autour de la feuille sur bureau blanc | **trouvé par isolement des termes** (profil de luminance, interrupteurs un à un) : la hauteur du papier retombe à 0 sur ~9 mm *hors* de la feuille, ce qui crée une fausse pente éclairée sur le bureau | grille d'éclairage **dédiée au bureau** (plat). Hypothèse initiale (halo de la clarté locale) : partiellement fausse — un anti-halo a été ajouté mais n'était pas la cause principale |
| 36 | Large bande sombre en bas de photo (ombre du téléphone) | amplitude trop forte | amplitude plafonnée, pénombre 26–70 mm |
| 37 | Bureau blanc « blotchy », bois terne | bruit basse fréquence ; pas de reflet | stratifié mat quasi uniforme ; bois verni avec reflet de fenêtre ; lumière **du jour ou de lampe** (50/50) |

Limites traitées dans la même passe : **show-through** et **moiré** du scan (§5 bis), **migration de l'état enregistré** (un ancien choix « Photo » n'écrase plus le nouveau défaut « Scan », le texte/papier/style sont conservés), **test dans une iframe sandboxée** à CSP stricte (`tools/sandbox-test.js`) : stockage bloqué, aucun accès réseau, capacité `downloads` simulée → 0 erreur.

**Sixième passe — le texte réel de l'utilisateur** (notes de cours d'entrepreneuriat en anglais : 10 sections, 97 puces, flèches, formules ; 1 065 mots) :

| # | Constat (vu sur les feuilles) | Cause | Correction |
|---|---|---|---|
| 38 | Les puces `*` auraient été écrites comme des astérisques manuscrits | `*` traité comme un mot | `*` et `+` en début de ligne = **marqueurs de liste**, tracés en puce pleine (niveau 1) ou tiret (sous-niveaux) ; exclus du contrôle d'intégrité, et de lui seul (règle appliquée de la même façon à l'analyse et au contrôle) |
| 39 | « 1. Introduction & Overview » lu comme un élément de liste | la numérotation « 1. » est aussi un marqueur de liste | titre de section si la ligne est isolée entre deux blancs, courte et sans ponctuation finale ; une liste numérotée non isolée reste une liste |
| 40 | Puces de premier niveau presque invisibles à côté des tirets | glyphe « • » = un point de stylo minuscule | deux boucles concentriques |
| 41 | « Weuse » (espace écrasé), « W e » (capitale trop large) | tirage aléatoire de l'espace pouvant descendre à 0,35 ; avance du W de 1,83 | plancher de l'espace à 0,62 ; W resserré |
| 42 | **Titre seul en pied de page**, son contenu sur la page suivante | règle de veuve : 2 lignes restantes suffisaient, alors que le titre est suivi d'une ligne laissée | titre + ligne laissée + 2 lignes de texte au minimum ; test dédié |
| 43 | Vérification de la fidélité | le contrôle d'intégrité partage son code avec le moteur : un bug de règle pourrait passer inaperçu | **recomptage indépendant en Python** : 1 065 mots placés = 1 065 mots attendus, aucun écart (97 `*` = puces) |
| 44 | PDF du cours : pages de 595,28 × 826,66 pt, **pas du A4** (le scan garde son liseré de capot) | page à l'aspect de l'image | scan : page A4 exacte (595,28 × 841,89), image calée en largeur sur un fond de la couleur du capot ; photo : aspect de l'image ; test pypdf dédié |

**Septième passe — second texte de l'utilisateur** (notes de cours copiées d'un traitement de texte : 11 sections, trois tableaux dont chaque cellule est séparée par une ligne vide, 1 663 mots ; stylo noir, autre style) :

| # | Constat (vu sur les feuilles ou dans l'analyse) | Cause | Correction |
|---|---|---|---|
| 45 | **63 « titres »** détectés : cellules de tableau (« Innovators », « 2.5% »), « Important: », « Formula: », « PMR = … », lignes d'auteurs | l'heuristique « ligne courte isolée » était trop permissive pour ce format | une ligne finissant par « : » est une amorce de liste, pas un titre ; une ligne contenant « = » est une définition ; **trois lignes courtes isolées d'affilée ou plus forment un tableau** (cellules ; la première, si elle a ≥ 2 mots, est la légende) ; un sous-titre peut suivre directement une phrase terminée → **34 titres, tous légitimes** ; test dédié |
| 46 | **Points finaux qui disparaissent** dans les styles « penchée à gauche » et « rapide » (« 6 main themes » sans point) | les points de ponctuation suivaient le chemin des points de « i » : dérive vers l'arrière (`lateShift` < 0 → sous la lettre précédente) et remplacement par un trait minuscule (`dotTick`) | un point de ponctuation reste un point, à sa place ; seuls les points de i/j dérivent ; test sur les 6 styles. Le style « semi » du premier cours était touché à moindre degré (dérive vers la droite, quelques points en petit trait) |
| 47 | Amorces de liste (« Information to collect: ») **seules en bas de page**, leur liste sur la suivante | aucune règle « garder avec la suivante » | l'amorce passe sur la page suivante avec sa liste ; test (3 modes de paragraphes × 2 papiers) |
| 48 | Choix du style | — | cursive et « penchée à gauche » comparées à 200 dpi en noir ; **« penchée à gauche »** retenue : nettement distincte de la semi-liée du premier cours, bien lisible |
| 49 | Fidélité | — | recomptage Python indépendant : 1 663 mots placés = 1 663 attendus, aucun écart |
| 50 | Une **question** suivie d'une ligne vide puis d'une liste (« Why involve them? ») seule en bas de page | la règle d'amorce ne couvrait que les lignes en « : » | une question suivie d'un blanc puis d'une liste est aussi une amorce ; **test vérifié sensible** (il échoue sans la règle : « Why section 6? seule en bas ») |
| 51 | Sur feuille lignée, le rendu paraissait identique au Seyès (retour utilisateur) | deux papiers réglés horizontalement, même écriture | demande d'un papier **petits carreaux** (quadrillage 5 mm, 7 pages au lieu de 11-12) ; intégrité 1 663 = 1 663 aussi sur ce papier |

### 7.2 Variabilité des lettres (`npm run eval`, 300 occurrences par lettre e/a/o/n)

| Style | Occurrences distinctes | Écart moyen entre 2 « e » (x-height) | CV largeur | CV hauteur | σ inclinaison |
|---|---|---|---|---|---|
| Semi-liée | 100 % | 0,109 | 10,8 % | 6,0 % | 4,0° |
| Cursive soignée | 100 % | 0,076 | 9,1 % | 3,7 % | 3,0° |
| Script bâton | 100 % | 0,071 | 6,6 % | 4,1 % | 2,3° |
| Rapide d'examen | 100 % | 0,197 | 18,9 % | 11,4 % | 7,0° |
| Penchée à gauche | 100 % | 0,119 | 11,5 % | 7,0 % | 4,5° |
| Ronde appliquée | 100 % | 0,074 | 6,7 % | 4,2 % | 2,5° |
| *Police manuscrite (référence théorique)* | *1 seule forme* | *0* | *0 %* | *0 %* | *0°* |

Lecture : la variabilité est cohérente avec le caractère du style (un « rapide d'examen » varie 2-3× plus qu'un « script appliqué »). L'écart de référence d'une police est nul par construction — aucune police manuscrite n'était installée sur la machine de test, la comparaison est donc théorique et non mesurée.

### 7.3 Performances (Chromium headless, machine de développement)

| Opération | Temps | Taille |
|---|---|---|
| Mise en page + synthèse, 2 160 mots (cache vide) | 0,5 s | 7 pages |
| Aperçu (≈108 dpi, photo) | ≈ 1,0 s | 1,5 Mpx |
| Page 100 dpi, photo | 0,78 s | 1,2 Mpx |
| Page 200 dpi, photo | 2,7 s | 5 Mpx |
| Page 300 dpi, photo | 6,5 s | 11,2 Mpx |
| Page 200 dpi, scan à plat | 0,58 s | 3,9 Mpx |
| Assemblage d'un PDF de 5 pages | 5 ms | 6 Mo |
| **Test de charge** : 4 200 mots → 15 pages à 200 dpi | 23 s (aperçu 1,7 s) | PDF 20,6 Mo, tas JS ≈ 50 Mo |

Optimisations retenues : mots synthétisés une seule fois et mis en cache (changer taille / interligne / pages ne re-synthétise rien) · composition par `drawImage` et modes de fusion GPU plutôt que boucles pixels là où c'est possible · grille lente interpolée pour l'ondulation/éclairage (le coût par pixel de sortie reste constant) · rendu photo découpé en tranches (UI non bloquée) · PNG re-rendu à la demande plutôt que stocké (rendu **reproductible**) · coalescence des rendus d'aperçu.

### 7.4 Reproductibilité et fidélité du texte

* Même graine ⇒ **image identique au pixel près** ; autre graine ⇒ image différente (vérifié par hachage du canvas).
* **14 tests automatiques** : intégrité sur 6 papiers × 6 styles ; textes pathologiques (mots de 400 caractères, URL, NBSP, tabulations, emoji, CJK, arabe, vide) en modes brut et Markdown ; déterminisme ; « tenir en N pages » ; ponctuation insécable ; unicité des lettres ; couverture des glyphes ; PDF/ZIP/PNG validés par `pypdf`, `zipfile`, `Pillow`.
* **Fuzzing** : 250 documents aléatoires (> 5 000 mots, papiers/styles/options tirés au hasard) → **0 écart** entre le texte placé et le texte source.

### 7.5 Critères de qualité demandés — bilan honnête

| Critère | Évaluation | Preuve / réserve |
|---|---|---|
| Authenticité de l'écriture | **Bonne** | Inspection à 100 % : largeur de trait variable, départs/fins, ratés, liaisons, points décalés. Réserve : les mains restent « propres » — pas de ratures, hésitations ni retouches. |
| Réalisme du papier | **Bonne** | Réglures Seyès/carreaux fidèles, fibres, grain, jaunissement, en-tête d'examen. Réserve : pas de froissement complexe. |
| Cohérence visuelle | **Très bonne** | Même main d'une page à l'autre (dérives indexées sur la position dans le texte) ; seule la prise de vue varie. |
| Absence de répétitions artificielles | **Très bonne** | 100 % d'occurrences distinctes + 4 variantes de forme par lettre. Réserve : l'architecture de base de chaque lettre reste commune à un style. |
| Lisibilité | **Bonne** | Défauts de lisibilité (s, c) trouvés et corrigés. Réserve : le style « rapide » est volontairement à la limite. |
| Qualité photographique | **Bonne à très bonne** | Relief éclairé, ombre de la main, profondeur de champ, bruit, JPEG, cadrage main levée. Réserve : modèle, pas rendu 3D ; l'écriture reste plus « propre » qu'une vraie copie. |
| Respect intégral du texte | **Totale (vérifiée)** | Contrôle d'intégrité affiché à chaque rendu + 250 documents fuzzés. |
