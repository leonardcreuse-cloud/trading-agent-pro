#!/usr/bin/env node
/**
 * Copie le moteur d'écriture (../js, source de vérité unique) dans ./engine et écrit un manifeste (SHA-256 par fichier
 * + version globale). ./engine n'est PAS versionné : il est régénéré avant chaque dev / build / test.
 *
 * Pourquoi une copie plutôt qu'un import relatif ? Le déploiement (Vercel) ne trace que les fichiers sous la racine du
 * projet Next. Avec la copie, le moteur est un simple dossier du projet : aucune configuration de monorepo à maintenir.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.resolve(root, '..', 'js');
const dst = path.join(root, 'engine');

// Ordre de chargement = ordre de index.html (dépendances d'abord) ; les modules « Mon écriture » viennent ensuite.
const FILES = ['prng', 'glyphs', 'styles', 'synth', 'math', 'table', 'ink', 'marker', 'papers', 'layout', 'paper', 'photo', 'render', 'pdf', 'sheet', 'vectorize', 'capture'];

if (!existsSync(src)) {
  if (existsSync(path.join(dst, 'manifest.json'))) {
    console.warn('[sync-engine] ../js introuvable : moteur déjà présent dans ./engine, conservé tel quel.');
    process.exit(0);
  }
  console.error(
    '[sync-engine] ../js introuvable. Le moteur vit dans le dossier parent de web/. Sur Vercel, activez « Include source files\n' +
      'outside of the Root Directory in the Build Step » (Project Settings → General), ou construisez depuis la racine du dépôt.',
  );
  process.exit(1);
}

rmSync(dst, { recursive: true, force: true });
mkdirSync(dst, { recursive: true });
// Copie SERVIE AU NAVIGATEUR (Worker d'aperçu) : tout le moteur sauf « Mon écriture » (capture, vectorize, sheet, pdf), chargé à la demande.
const pub = path.join(root, 'public', 'engine');
rmSync(pub, { recursive: true, force: true });
mkdirSync(pub, { recursive: true });
const BROWSER = ['prng', 'glyphs', 'styles', 'synth', 'math', 'table', 'ink', 'marker', 'papers', 'layout', 'paper', 'photo', 'render'];

const files = FILES.map((name) => {
  const from = path.join(src, `${name}.js`);
  if (!existsSync(from)) {
    console.error(`[sync-engine] module manquant : ${from}`);
    process.exit(1);
  }
  copyFileSync(from, path.join(dst, `${name}.js`));
  if (BROWSER.includes(name)) copyFileSync(from, path.join(pub, `${name}.js`));
  return { name: `${name}.js`, sha256: createHash('sha256').update(readFileSync(from)).digest('hex') };
});
const version = createHash('sha256').update(files.map((f) => f.sha256).join('')).digest('hex').slice(0, 12);
writeFileSync(path.join(dst, 'manifest.json'), JSON.stringify({ version, files }, null, 2) + '\n');
writeFileSync(path.join(pub, 'manifest.json'), JSON.stringify({ version, files: files.filter((f) => BROWSER.includes(f.name.replace(/\.js$/, ''))) }, null, 1) + '\n');
console.log(`[sync-engine] ${files.length} modules → engine/ (version ${version})`);
