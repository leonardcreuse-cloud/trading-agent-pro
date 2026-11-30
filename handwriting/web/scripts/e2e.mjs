#!/usr/bin/env node
/**
 * Test de bout en bout dans un VRAI navigateur (Chromium via Playwright) sur le build de production : le convertisseur charge le moteur
 * dans un Worker, rend un aperçu non vide, vérifie le texte, applique les droits de l'offre gratuite et gère les annotations.
 * Usage : npm run build && node scripts/e2e.mjs      (Playwright doit être installé : `npm i -D playwright` ou global)
 * Captures dans E2E_OUT (défaut : dossier temporaire).
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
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

const browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 1360, height: 1000 }, deviceScaleFactor: 1 })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // l'API de session (appelée par l'en-tête) n'a pas de base dans ce test : elle peut répondre 503 sans que le convertisseur en souffre
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/auth/')) errors.push(`HTTP ${r.status()} ${r.url()}`); });

  await page.goto(`${BASE}/fr/convert`);
  await page.waitForSelector('[data-testid="verified"]', { timeout: 60_000 });
  const stats = await page.evaluate(() => {
    const c = document.querySelector('canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let ink = 0, light = 0; for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; if (l < 150) ink++; if (l > 200) light++; }
    return { w: c.width, h: c.height, ink, light };
  });
  check(stats.w > 800 && stats.w < 900 && Math.abs(stats.h / stats.w - 1.4) < 0.05, 'aperçu au format A4, ~100 dpi', `${stats.w}×${stats.h}`);
  check(stats.ink > 3000 && stats.light > stats.w * stats.h * 0.6, 'la page contient de l’écriture sur un papier clair', `${stats.ink} pixels d’encre`);
  check((await page.textContent('[data-testid="verified"]')).includes('inchangés'), 'texte vérifié affiché');
  await page.screenshot({ path: path.join(OUT, 'e2e-convert-fr.png') });

  // droits de l'offre gratuite : options verrouillées désactivées
  check(await page.locator('input[name="mode"][value="photo"]').isDisabled(), 'rendu photo verrouillé pour un visiteur');
  const optDisabled = (sel, v) => page.evaluate(([s, val]) => document.querySelectorAll('select')[s].querySelector(`option[value="${val}"]`).disabled, [sel, v]);
  check(await optDisabled(2, 'fountain') && !(await optDisabled(2, 'ballpoint')), 'plume verrouillée, bille ouverte');
  check(!(await optDisabled(0, 'semi')) && !(await optDisabled(0, 'script')) && (await optDisabled(0, 'rapide')) && (await optDisabled(0, 'brouillon')), '3 premiers styles ouverts, les suivants verrouillés');
  check((await page.locator('[data-testid="alert"]').count()) === 0, 'le texte d\u2019exemple ne déclenche aucun avertissement');
  check(await page.getByRole('button', { name: 'Souligné' }).isDisabled(), 'souligné verrouillé');
  check(!(await page.getByRole('button', { name: 'Surligneur', exact: true }).isDisabled()), 'surligneur jaune disponible');

  // changer d'option relance un rendu
  await page.selectOption('select >> nth=0', 'script');
  await page.waitForFunction(() => document.querySelector('[data-testid="verified"]') !== null);
  await page.waitForTimeout(900);
  check((await page.locator('[data-testid="verified"]').count()) === 1, 'changement de style : nouvel aperçu vérifié');

  // annotation interdite : marqueurs laissés en texte, avertissement
  await page.fill('#text', 'Un mot ++souligné++ interdit.');
  await page.waitForSelector('[data-testid="alert"]', { timeout: 30_000 });
  check((await page.locator('[data-testid="alert"]').first().textContent()).includes('Souligné'), 'annotation hors offre signalée', (await page.locator('[data-testid="alert"]').first().textContent()).slice(0, 80));

  // annotation autorisée : le surligneur colore la page
  await page.fill('#text', 'Un mot ==important== ici.');
  await page.waitForSelector('[data-testid="verified"]', { timeout: 30_000 });
  await page.waitForTimeout(900);
  const yellow = await page.evaluate(() => { const c = document.querySelector('canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 170 && d[i + 2] < 150) n++; return n; });
  check(yellow > 300, 'surligneur jaune visible dans l’aperçu', `${yellow} pixels jaunes`);
  await page.screenshot({ path: path.join(OUT, 'e2e-convert-hl.png') });

  // caractères non dessinés signalés (grec : pas encore pris en charge)
  await page.fill('#text', 'Alpha α et bêta β');
  await page.waitForFunction(() => document.body.innerText.includes('pas encore dessinés'), null, { timeout: 30_000 });
  check(true, 'caractères non pris en charge signalés (α β)');

  // anglais
  await page.goto(`${BASE}/en/convert`);
  await page.waitForSelector('[data-testid="verified"]', { timeout: 60_000 });
  check((await page.textContent('h1')) === 'Converter', 'version anglaise');
  check(errors.length === 0, 'aucune erreur dans la console du navigateur', errors.slice(0, 2).join(' | '));
} catch (e) {
  check(false, 'exception', String(e).slice(0, 300));
} finally {
  await browser.close();
  server.kill('SIGTERM');
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est vert');
  process.exit(failures ? 1 : 0);
}
