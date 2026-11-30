#!/usr/bin/env bash
# Génère les images de démonstration du site (vrais rendus du moteur, jamais des maquettes) dans web/public/samples.
# Usage : bash tools/make-site-samples.sh   (nécessite `cd web && npm ci` pour @napi-rs/canvas)
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=web/public/samples
R="node tools/render-sample.js"

hero_fr=$'# La Révolution française\n\nLes grandes causes :\n- ==Une crise financière== profonde\n- Des idées nouvelles : les Lumières\n- Un pouvoir royal affaibli\n\nBilan : en 1789, c\'est la fin de l\'Ancien Régime.'
hero_en=$'# The French Revolution\n\nThe main causes:\n- ==A deep financial crisis==\n- New ideas of the Enlightenment\n- A weakened royal power\n\nResult: in 1789 the Ancien Régime comes to an end.'
math=$'$f(x) = ax^2 + bx + c$\n\n$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$\n\n$$\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2} \\qquad \\int_0^1 x^2 \\, dx = \\frac{1}{3}$$'
table=$'| Language | Hello | Thank you |\n|:--|:-:|:-:|\n| English | Hello | Thank you |\n| Français | Bonjour | Merci |\n| Español | Hola | Gracias |\n| Deutsch | Hallo | Danke |'
letter_fr=$'Madame Martin,\n\nMerci pour votre commande. Nous espérons que ce petit mot vous fera plaisir : n\'hésitez pas à nous écrire si quelque chose vous manque.\n\nCordialement,\nSophie'
letter_en=$'Dear Ms Martin,\n\nThank you for your order. We hope this little note makes you smile: please write to us if anything is missing.\n\nWarm regards,\nSophie'

$R $OUT/hero-fr.jpg "$hero_fr" --paper seyes --marks --markdown --dpi 120 --seed hero --crop 0.02,0.03,0.96,0.3 --quality 82
$R $OUT/hero-en.jpg "$hero_en" --paper seyes --marks --markdown --dpi 120 --seed hero --crop 0.02,0.03,0.96,0.3 --quality 82
$R $OUT/math.jpg "$math" --paper grid --math --dpi 120 --seed math --crop 0.04,0.03,0.64,0.2 --quality 82
$R $OUT/table.jpg "$table" --paper blank --tables --dpi 120 --seed table --crop 0.06,0.075,0.5,0.2 --quality 82
$R $OUT/letter-fr.jpg "$letter_fr" --paper blank --style elegante --pen fountain --ink noir --dpi 120 --seed letter --crop 0.02,0.03,0.96,0.3 --quality 82
$R $OUT/letter-en.jpg "$letter_en" --paper blank --style elegante --pen fountain --ink noir --dpi 120 --seed letter --crop 0.02,0.03,0.96,0.3 --quality 82
$R $OUT/photo-fr.jpg "$hero_fr" --paper ruled --mode photo --desk wood --marks --markdown --dpi 110 --seed photo --quality 80
$R $OUT/photo-en.jpg "$hero_en" --paper ruled --mode photo --desk wood --marks --markdown --dpi 110 --seed photo --quality 80
ls -la $OUT
