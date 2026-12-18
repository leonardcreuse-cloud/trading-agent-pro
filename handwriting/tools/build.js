// Fabrique un fichier HTML unique (CSS + JS inlinés, aucune requête réseau).
//   node tools/build.js                       → dist/manuscrit.html     (document complet, à ouvrir ou partager tel quel)
//   node tools/build.js --fragment out.html   → fragment sans <html>/<head>/<body> (publication en artefact claude.ai)
'use strict';
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const fragIdx = args.indexOf('--fragment');
const fragment = fragIdx >= 0;
const out = fragment ? args[fragIdx + 1] : path.join(root, 'dist', 'manuscrit.html');
if (!out) { console.error('Usage : node tools/build.js [--fragment sortie.html]'); process.exit(1); }

let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');
const order = Array.from(html.matchAll(/<script src="(js\/[^"]+)"><\/script>/g)).map((m) => m[1]);
const js = order.map((f) => `/* ${f} */\n` + fs.readFileSync(path.join(root, f), 'utf8')).join('\n').replace(/<\/script/gi, '<\\/script');
if (!order.length) throw new Error('aucun <script src> trouvé dans index.html');

const inlined = html
  .replace(/<link rel="stylesheet" href="css\/style\.css">/, () => `<style>\n${css}\n</style>`)
  .replace(/\s*<script src="js\/[^"]+"><\/script>/g, '')
  .replace('</body>', () => `<script>\n${js}\n</script>\n</body>`);

let result = inlined;
if (fragment) {
  const bodyInner = /<body[^>]*>([\s\S]*)<\/body>/.exec(inlined)[1];
  result = `<title>Manuscrit</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n<style>\n${css}\n</style>\n${bodyInner.replace(/<style>[\s\S]*?<\/style>/, '')}`;
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, result);
console.log(`${out} — ${(result.length / 1024).toFixed(0)} Ko (${order.length} scripts inlinés${fragment ? ', fragment' : ''})`);
