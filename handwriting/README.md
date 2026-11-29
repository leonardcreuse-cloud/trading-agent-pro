# Manuscrit

Convertit **n'importe quel texte numérique** en pages qui semblent écrites **à la main, au stylo à bille**, sur une vraie feuille photographiée au smartphone — puis exporte en **PDF**, **PNG** ou **ZIP**.

Tout tourne **dans le navigateur** : aucun serveur, aucune API payante, aucune dépendance d'exécution. Le texte ne quitte jamais votre machine.

## Utilisation

```bash
# Option 1 : ouvrir directement le fichier
xdg-open index.html            # ou double-clic sur index.html

# Option 2 : petit serveur local (aucune dépendance)
npm start                      # → http://localhost:8080

# Option 3 : un seul fichier HTML autonome (CSS + JS inlinés, fonctionne hors ligne)
npm run build                  # → dist/manuscrit.html
```

1. **Collez** (ou glissez-déposez un `.txt`) votre texte.
2. Choisissez le **papier** (blanche, Seyès, petits carreaux, lignée, copie d'examen, jaunie), le **style d'écriture** (6 mains distinctes) et la couleur du stylo.
3. Réglez taille, inclinaison, espacement, densité, irrégularité, épaisseur/intensité de l'encre, réalisme photo.
4. L'**aperçu se met à jour en temps réel**. Le badge « ✓ Texte intègre » confirme que les mots placés sur la feuille sont strictement ceux du texte d'origine.
5. **Générer le document**, puis télécharger en **PDF** (toutes les pages), **PNG** (page courante) ou **ZIP** (toutes les pages en PNG).

Même **graine** + mêmes réglages ⇒ exactement le même document, à n'importe quelle résolution.

## Fonctionnalités

| | |
|---|---|
| **Écriture** | Lettres synthétisées une à une (aucune n'est identique à une autre) · 6 styles · liaisons cursives · i/t/accents tracés « après coup » · dérives lentes de pente, taille, pression · variantes de forme (boucles, hampes) |
| **Stylo** | Bille bleue/noire/rouge · largeur et densité variables · départs/fins de trait · ratés d'encre · boulettes · encre multiplicative sur le papier |
| **Papiers** | Blanche A4 · Seyès · petits carreaux · lignée · copie d'examen (en-tête avec champs manuscrits) · jaunie/vieillie |
| **Photo** | Caméra à sténopé, relief du papier (courbure, bords soulevés, plis) éclairé par une lampe, ombre de bord de téléphone et de la main, reflet allongé, teinte chaude/froide, grain fin en relief, encre en creux, coins et tranche de la feuille, clarté locale HDR, profondeur de champ, bruit luminance + chroma, compression JPEG, cadrage main levée, bureau (bois / blanc / sombre) · ou **scan** (par défaut : feuille légèrement de travers, capot blanc ou noir, blanc réglé comme un vrai scanner, show-through du verso, moiré, bandes du capteur, poussières, accentuation, JPEG) |
| **Texte** | Paragraphes, titres (soulignés ; « 1. Titre » isolé = titre de section), listes et numérotations conservés ; puces `*` / `+` tracées comme puces manuscrites ; jamais de titre ni d'amorce de liste (« … : ») orphelins en bas de page ; notes collées d'un traitement de texte : sous-titres détectés, cellules de tableau conservées comme lignes · alinéas · retours à la ligne selon la largeur réelle des mots · marges · ponctuation insécable · **« tenir en N pages »** · mots géants coupés sans rien ajouter |
| **Export** | PDF (JPEG embarqué) · PNG avec métadonnée de résolution · ZIP · 100 / 200 / 300 dpi |

## Architecture

Voir **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** : comparatif des approches (polices, SVG, génération procédurale, modèles ML), décision, modèle d'écriture, pipeline photo, limites et **journal d'évaluation chiffré**.

```
index.html · css/style.css
js/prng.js      PRNG à graine, bruits lisses
js/glyphs.js    squelettes de traits (lettres, chiffres, ponctuation, accents par composition)
js/styles.js    6 styles = jeux de paramètres du modèle
js/synth.js     synthèse d'occurrences uniques, liaisons, lissage Catmull-Rom
js/layout.js    parsing, retours à la ligne, pagination, « tenir en N pages », contrôle d'intégrité
js/papers.js    géométrie des papiers (marges, lignes de base)
js/ink.js       modèle de stylo à bille
js/paper.js     papier procédural (fibres, grain, réglures, vieillissement, en-tête d'examen)
js/photo.js     caméra à sténopé, éclairage, ombres, bureau, bruit
js/render.js    orchestration d'une page
js/pdf.js       PDF / PNG pHYs / ZIP écrits à la main
js/app.js       interface
tests/          node --test (intégrité, fuzzing, déterminisme, exports)
tools/          serveur, build mono-fichier, évaluation chiffrée, planche de glyphes, captures
```

## Tests

```bash
npm test         # 14 tests : intégrité du texte (dont 250 documents aléatoires), déterminisme, pagination, unicité des lettres, PDF/ZIP/PNG vérifiés avec pypdf/zipfile/PIL
npm run eval     # métriques de variabilité, performances, reproductibilité (nécessite Playwright)
```

Les tests d'export utilisent Python (`pypdf`, `Pillow`) ; ils sont ignorés proprement si les fixtures sont absentes.

## Limites connues

* Alphabet **latin** (accents français et européens par composition, chiffres, ponctuation courante). Les autres caractères (emoji, CJK…) sont écrits avec une police de secours — le texte n'est jamais perdu, et l'interface le signale.
* Le réalisme dépend de la qualité des **squelettes de lettres** dessinés dans `glyphs.js` ; ajouter ou affiner une lettre n'exige de toucher à rien d'autre.
* La « photo » est un **modèle** (homographie + ondulation + éclairage analytique), pas un rendu 3D : pas de froissements complexes, doigts ou objets.
* L'application a été testée dans Chromium et dans une iframe sandboxée à CSP stricte (`node tools/sandbox-test.js`), pas dans le visionneur d'artefacts réel.
* L'écriture reste un peu plus « propre » qu'une vraie copie (pas de ratures ni d'hésitations).
* Un rendu 300 dpi demande ~250 Mo de mémoire par page en cours de traitement ; privilégiez 200 dpi sur mobile.
