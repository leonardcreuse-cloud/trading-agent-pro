#!/usr/bin/env node
/**
 * Test de bout en bout dans un VRAI navigateur (Chromium via Playwright) sur le build de production : l'Atelier charge le moteur
 * dans des Workers, rend un aperçu non vide, vérifie le texte, applique les droits de l'offre gratuite, gère annotations, modèles,
 * import, zoom, pagination, brouillon local et la disposition téléphone.
 * Usage : npm run build && node scripts/e2e.mjs      (Playwright doit être installé : `npm i -D playwright` ou global)
 * Captures dans E2E_OUT (défaut : dossier temporaire).
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.E2E_PORT ?? 3998);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = process.env.E2E_OUT ?? os.tmpdir();
let failures = 0;
const check = (ok, label, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${label}${detail ? ' — ' + detail : ''}`); if (!ok) failures++; };

const server = spawn(process.execPath, [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(PORT)], { cwd: root, env: { ...process.env, NODE_ENV: 'production' }, stdio: 'ignore' });
for (let i = 0; i < 80; i++) { try { if ((await fetch(`${BASE}/api/health`)).status === 200) break; } catch { /* attente */ } await new Promise((r) => setTimeout(r, 250)); }

const SHEET = '[data-testid="studio"] canvas[role="img"]';
const stats = (page) => page.evaluate((sel) => {
  const c = document.querySelector(sel); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let ink = 0, light = 0, yellow = 0;
  for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; if (l < 150) ink++; if (l > 200) light++; if (d[i] > 200 && d[i + 1] > 170 && d[i + 2] < 150) yellow++; }
  return { w: c.width, h: c.height, ink, light, yellow };
}, SHEET);
const settle = (page) => page.waitForTimeout(1100);       // temporisation de l'aperçu (280 ms) + rendu + dessin
const verifiedOnce = async (page, timeout = 60_000) => { await page.waitForSelector('[data-testid="verified"]', { timeout }); await settle(page); };

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // l'API de session (appelée par l'en-tête) n'a pas de base dans ce test : elle peut répondre 503 sans que l'Atelier en souffre
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/auth/')) errors.push(`HTTP ${r.status()} ${r.url()}`); });

  await page.goto(`${BASE}/fr/convert`);
  await verifiedOnce(page);
  const s0 = await stats(page);
  check(s0.w > 800 && s0.w < 900 && Math.abs(s0.h / s0.w - 1.4) < 0.05, 'aperçu au format A4, ~100 dpi', `${s0.w}×${s0.h}`);
  check(s0.ink > 3000 && s0.light > s0.w * s0.h * 0.5, 'la page contient de l’écriture sur un papier clair', `${s0.ink} pixels d’encre`);
  check((await page.textContent('[data-testid="verified"]')).includes('inchangés'), 'texte vérifié affiché');
  check((await page.locator('[data-testid="alert"]').count()) === 0, 'le texte d’exemple ne déclenche aucun avertissement');
  check((await page.locator('[data-testid="counts"]').textContent()).includes('mots'), 'compteur de mots affiché');
  await page.screenshot({ path: path.join(OUT, 'e2e-studio-fr.png') });

  // ---- droits de l'offre gratuite : cartes verrouillées = boutons désactivés
  const card = (name) => page.getByRole('button', { name: new RegExp(name) });          // le badge de verrouillage précède le titre dans le nom accessible
  check(!(await card('Semi-liée').isDisabled()) && !(await card('Script bâton').isDisabled()) && (await card("Rapide d'examen").isDisabled()), 'styles : 3 premiers ouverts, les suivants verrouillés');
  await page.click('[data-testid="tab-paper"]');
  await page.waitForTimeout(1500);
  check(!(await card('Feuille lignée').isDisabled()) && !(await card('Feuille blanche').isDisabled()) && (await card('Papier vieilli').isDisabled()), 'papiers : lignée et blanche ouvertes, vieilli verrouillé');
  await page.click('[data-testid="tab-pen"]');
  await page.waitForTimeout(1500);
  check(!(await card('Stylo à bille').isDisabled()) && (await card('Plume').isDisabled()) && (await card('Crayon').isDisabled()), 'stylos : bille ouvert, plume et crayon verrouillés');
  check(await page.getByRole('radio', { name: /Rouge/ }).isDisabled() && !(await page.getByRole('radio', { name: /Noir/ }).isDisabled()), 'encres : rouge verrouillée, noire ouverte');
  await page.screenshot({ path: path.join(OUT, 'e2e-studio-pens.png') });

  // mode simple : pas d'onglets avancés ; mode avancé : rendu photo verrouillé, curseurs
  check((await page.locator('[data-testid="tab-look"]').count()) === 0, 'mode simple : onglets avancés masqués');
  await page.click('[data-testid="advanced"]');
  await page.click('[data-testid="tab-look"]');
  await page.waitForTimeout(1200);
  check(await card('Photo de téléphone').isDisabled() && !(await card('Scan').isDisabled()), 'rendu photo verrouillé pour un visiteur');
  await page.click('[data-testid="tab-adjust"]');
  const sliders = await page.locator('input[type="range"]');
  check((await sliders.count()) === 7 && (await sliders.first().isEnabled()) && (await sliders.last().isDisabled()), 'réglages fins : 7 curseurs, les plus avancés verrouillés');
  // l'écran avancé affiche l'identifiant de la main
  check((await page.locator('[class*="seed"]').count()) === 1, 'mode avancé : identifiant de la main affiché');
  await page.click('[data-testid="tab-style"]');

  // changer d'option relance un rendu
  const before = await page.evaluate((sel) => document.querySelector(sel).toDataURL().length, SHEET);
  await card('Script bâton').click();
  await settle(page);
  const afterStyle = await page.evaluate((sel) => document.querySelector(sel).toDataURL().length, SHEET);
  check(afterStyle !== before && (await page.locator('[data-testid="verified"]').count()) === 1, 'changement de style : nouvel aperçu vérifié');

  // une autre main : même texte, tracé différent
  const h1 = await page.evaluate((sel) => document.querySelector(sel).toDataURL().slice(-3000), SHEET);
  await page.click('[data-testid="variation"]');
  await settle(page);
  const h2 = await page.evaluate((sel) => document.querySelector(sel).toDataURL().slice(-3000), SHEET);
  check(h1 !== h2 && (await page.locator('[data-testid="verified"]').count()) === 1, '« Une autre main » redessine le même texte autrement');

  // ---- annotations
  await page.fill('#studio-text', 'Un mot ++souligné++ interdit.');
  await page.waitForSelector('[data-testid="alert"]', { timeout: 30_000 });
  const alertText = await page.locator('[data-testid="alert"]').first().textContent();
  check(alertText.includes('Souligné'), 'annotation hors offre signalée', alertText.slice(0, 80));
  check((await page.locator('summary[aria-label="Souligné"]').getAttribute('data-disabled')) === 'true', 'souligné verrouillé dans la barre');
  check((await page.locator('summary[aria-label="Surligneur"]').getAttribute('data-disabled')) === 'false', 'surligneur disponible');

  await page.fill('#studio-text', 'Un mot ==important== ici.');
  await page.waitForSelector('[data-testid="verified"]', { timeout: 30_000 });
  await settle(page);
  const s1 = await stats(page);
  check(s1.yellow > 300, 'surligneur jaune visible dans l’aperçu', `${s1.yellow} pixels jaunes`);

  // outil de barre : sélectionner un mot puis cliquer le surligneur jaune insère les marqueurs
  await page.fill('#studio-text', 'alpha bravo charlie');
  await page.evaluate(() => { const t = document.getElementById('studio-text'); t.focus(); t.setSelectionRange(6, 11); });
  await page.click('summary[aria-label="Surligneur"]');
  await page.getByRole('button', { name: 'Surligneur jaune' }).click();
  check((await page.inputValue('#studio-text')) === 'alpha ==bravo== charlie', 'l’outil surligneur enveloppe la sélection', await page.inputValue('#studio-text'));

  // caractères non dessinés signalés (grec : pas encore pris en charge)
  await page.fill('#studio-text', 'Alpha α et bêta β');
  await page.waitForFunction(() => document.body.innerText.includes('pas encore dessinés'), null, { timeout: 30_000 });
  check(true, 'caractères non pris en charge signalés (α β)');

  // ---- modèles : remplace le texte, annulable
  await page.fill('#studio-text', 'Mon texte à conserver');
  await page.click('summary:has-text("Modèles")');
  await page.click('[data-testid="tpl-exam"]');
  await page.waitForSelector('[data-testid="undo-toast"]');
  check((await page.inputValue('#studio-text')) !== 'Mon texte à conserver' && (await page.inputValue('#studio-text')).length > 100, 'un modèle remplace le texte');
  await page.click('[data-testid="undo-toast"] button');
  check((await page.inputValue('#studio-text')) === 'Mon texte à conserver', 'annuler restaure le texte d’origine');

  // ---- import d'un fichier texte
  const tmp = path.join(os.tmpdir(), `e2e-import-${process.pid}.txt`);
  fs.writeFileSync(tmp, 'Texte importé depuis un fichier.\nDeuxième ligne.');
  await page.setInputFiles('[data-testid="import-input"]', tmp);
  await page.waitForSelector('[data-testid="notice"]');
  check((await page.inputValue('#studio-text')).startsWith('Texte importé'), 'import d’un fichier .txt');
  fs.rmSync(tmp, { force: true });
  const bad = path.join(os.tmpdir(), `e2e-import-${process.pid}.exe`);
  fs.writeFileSync(bad, 'MZ');
  await page.setInputFiles('[data-testid="import-input"]', bad);
  await page.waitForSelector('[data-testid="alert"]');
  check((await page.locator('[data-testid="alert"]').first().textContent()).includes('pas pris en charge'), 'type de fichier refusé avec un message clair');
  fs.rmSync(bad, { force: true });

  // ---- pagination, vignettes, zoom
  await page.fill('#studio-text', Array.from({ length: 70 }, (_, i) => `Ligne numéro ${i + 1} du long devoir à rendre pour demain matin.`).join('\n'));
  await page.waitForFunction(() => /sur ([2-9]|\d\d)/.test(document.querySelector('[data-testid="page-no"]')?.textContent ?? ''), null, { timeout: 45_000 });
  await settle(page);
  const pn = await page.textContent('[data-testid="page-no"]');
  check(/Page 1 sur \d+/.test(pn) && (await page.locator('ol[aria-label="Pages"] button').count()) >= 2, 'plusieurs pages : pagination et bande de vignettes', pn);
  await page.getByRole('button', { name: 'Page suivante' }).click();
  await page.waitForFunction(() => (document.querySelector('[data-testid="page-no"]')?.textContent ?? '').startsWith('Page 2'));
  await settle(page);
  check((await stats(page)).ink > 1000, 'la page 2 contient aussi de l’écriture');
  const wFit = await page.evaluate(() => document.querySelector('[data-testid="studio"] canvas[role="img"]').getBoundingClientRect().width);
  await page.getByRole('button', { name: '200%' }).click();
  await page.waitForFunction((sel) => document.querySelector(sel).width > 1500, SHEET, { timeout: 30_000 });       // le bitmap 220 dpi est arrivé
  await page.waitForTimeout(300);
  const w200 = await page.evaluate(() => document.querySelector('[data-testid="studio"] canvas[role="img"]').getBoundingClientRect().width);
  check(w200 > wFit * 1.5, 'zoom 200 % : la page s’agrandit', `${Math.round(wFit)} → ${Math.round(w200)} px`);
  await page.getByRole('button', { name: /Ajuster/ }).click({ force: true }).catch(() => null);

  // ---- brouillon local : survit à un rechargement
  await page.fill('#studio-text', 'Brouillon à retrouver');
  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForSelector('#studio-text');
  await page.waitForFunction(() => document.getElementById('studio-text')?.value === 'Brouillon à retrouver', null, { timeout: 10_000 }).catch(() => null);
  check((await page.inputValue('#studio-text')) === 'Brouillon à retrouver', 'le brouillon est retrouvé après rechargement');

  // ---- export : visiteur invité à créer un compte
  await page.click('[data-testid="tab-export"]');
  check((await page.locator('a[href$="/signup"]').count()) >= 1 && (await page.locator('[data-testid="generate"]').count()) === 0, 'export : visiteur invité à créer un compte');

  // ---- téléphone : une zone à la fois + barre de navigation
  const mctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const mp = await mctx.newPage();
  mp.on('pageerror', (e) => errors.push('mobile ' + e));
  await mp.goto(`${BASE}/fr/convert`);
  await mp.waitForSelector('#studio-text', { timeout: 60_000 });
  check(await mp.locator('#studio-text').isVisible() && !(await mp.locator('[data-testid="page-no"]').isVisible()), 'téléphone : l’éditeur seul est visible');
  await mp.getByRole('button', { name: 'Aperçu', exact: true }).last().click();
  await mp.waitForSelector('[data-testid="verified"]', { timeout: 60_000 });
  check(await mp.locator('[data-testid="page-no"]').isVisible() && !(await mp.locator('#studio-text').isVisible()), 'téléphone : la barre du bas ouvre l’aperçu');
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 1, 'téléphone : pas de défilement horizontal de la page', `${overflow}px`);
  await mp.screenshot({ path: path.join(OUT, 'e2e-studio-mobile.png') });
  await mp.getByRole('button', { name: 'Options', exact: true }).click();
  check(await mp.locator('[data-testid="tab-style"]').isVisible(), 'téléphone : la barre du bas ouvre les options');

  // ---- anglais
  await page.goto(`${BASE}/en/convert`);
  await verifiedOnce(page);
  check((await page.locator('[data-testid="studio"] h2').first().textContent()) === 'Your text' && (await page.locator('[data-testid="tab-style"]').textContent()).includes('Writing'), 'version anglaise');
  check(errors.length === 0, 'aucune erreur dans la console du navigateur', errors.slice(0, 2).join(' | '));
} catch (e) {
  check(false, 'exception', String(e).slice(0, 400));
} finally {
  await browser.close();
  server.kill('SIGTERM');
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est vert');
  process.exit(failures ? 1 : 0);
}
