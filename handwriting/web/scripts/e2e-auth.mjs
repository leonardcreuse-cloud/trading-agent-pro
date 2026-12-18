#!/usr/bin/env node
/**
 * Parcours de comptes dans un VRAI navigateur, contre un VRAI Postgres local et un serveur Next en développement (envoi d'e-mails : boîte
 * d'envoi fichier, jamais en production) : inscription, confirmation obligatoire, connexion, compte, mot de passe oublié, limitation de débit,
 * suppression du compte. Usage : node scripts/e2e-auth.mjs   (Playwright requis ; Postgres local lancé par scripts/pg-local.mjs)
 */
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const pg = require('pg');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.E2E_PORT ?? 3996);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = process.env.E2E_OUT ?? os.tmpdir();
let failures = 0;
const check = (ok, label, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${label}${detail ? ' — ' + detail : ''}`); if (!ok) failures++; };

const sock = execFileSync(process.execPath, [path.join(root, 'scripts', 'pg-local.mjs'), 'start'], { encoding: 'utf8' }).trim();
const dbName = 'e2e_' + Math.random().toString(36).slice(2, 10);
const admin = new pg.Client({ host: sock, user: 'postgres', database: 'postgres' });
await admin.connect();
await admin.query(`create database ${dbName}`);
const DATABASE_URL = `postgresql://postgres@localhost/${dbName}?host=${encodeURIComponent(sock)}`;
const env = { ...process.env, DATABASE_URL, BETTER_AUTH_SECRET: 'e2e-'.padEnd(48, 'x'), NEXT_PUBLIC_SITE_URL: BASE, MAIL_OUTBOX_DIR: mkdtempSync(path.join(os.tmpdir(), 'outbox-')), STORAGE_DIR: mkdtempSync(path.join(os.tmpdir(), 'e2e-pages-')), NODE_ENV: 'development', NEXT_DIST_DIR: '.next-e2e' };
for (const s of ['db-migrate.mjs', 'db-sync-plans.mjs']) execFileSync(process.execPath, [path.join(root, 'scripts', s)], { env, stdio: 'ignore' });
const db = new pg.Client({ host: sock, user: 'postgres', database: dbName });
await db.connect();

const server = spawn(process.execPath, [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '-p', String(PORT)], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));
for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).status === 200) break; } catch { /* attente */ } await new Promise((r) => setTimeout(r, 500)); }

const lastMail = async (n) => { for (let i = 0; i < 40; i++) { const f = readdirSync(env.MAIL_OUTBOX_DIR).sort(); if (f.length >= n) return JSON.parse(readFileSync(path.join(env.MAIL_OUTBOX_DIR, f[n - 1]), 'utf8')); await new Promise((r) => setTimeout(r, 250)); } throw new Error('e-mail non reçu'); };
const linkIn = (m) => /https?:\/\/\S+/.exec(m.text)[0];
const EMAIL = 'alice@example.test', PW = 'un-mot-de-passe-solide', PW2 = 'nouveau-mot-de-passe-2';

const browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  page.setDefaultTimeout(60_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  // inscription
  await page.goto(`${BASE}/fr/signup`, { waitUntil: 'load', timeout: 120_000 });
  await page.waitForTimeout(2500);                       // hydratation (le formulaire est en POST : jamais de mot de passe dans l'URL si on le soumet trop tôt)
  await page.fill('input[name="name"]', 'Alice');
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PW);
  await page.check('input[type="checkbox"]');
  await page.click('button[type="submit"]');
  await page.waitForSelector('[data-testid="auth-done"]');
  check((await page.textContent('[data-testid="auth-done"]')).includes('boîte mail'), 'inscription : message « consultez votre boîte mail »');
  check((await db.query(`select email_verified from auth.users where email = $1`, [EMAIL])).rows[0]?.email_verified === false, 'compte créé, adresse non confirmée');
  check((await db.query(`select display_name from public.profiles`)).rows[0]?.display_name === 'Alice', 'profil créé avec le nom saisi');

  // connexion impossible avant confirmation
  await page.goto(`${BASE}/fr/login`);
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PW);
  await page.click('button[type="submit"]');
  await page.waitForSelector('[data-testid="auth-error"]');
  check((await page.textContent('[data-testid="auth-error"]')).includes('Confirmez'), 'connexion refusée avant confirmation de l’adresse');

  // confirmation par le lien de l'e-mail → connecté sur /account
  const verifyMail = await lastMail(1);
  check(verifyMail.to === EMAIL, 'e-mail de confirmation envoyé à la bonne adresse');
  await page.goto(linkIn(verifyMail));
  await page.waitForURL(/\/fr\/account/);
  check((await page.textContent('[data-testid="plan"]')) === 'Gratuite', 'après confirmation : connecté, offre Gratuite');
  check((await page.textContent('[data-testid="usage"]')).includes('Pages de bienvenue utilisées : 0 sur 3'), 'pages de bienvenue affichées (0 sur 3)');
  check((await page.locator('[data-testid="see-plans"]').count()) === 1, 'compte gratuit : lien vers les offres');
  await page.screenshot({ path: path.join(OUT, 'e2e-account.png') });

  // préférences (écriture sous RLS)
  await page.check('input[name="marketing"]');
  await page.click('button:has-text("Enregistrer")');
  await page.waitForTimeout(1500);
  check((await db.query(`select marketing_opt_in from public.profiles`)).rows[0]?.marketing_opt_in === true, 'préférence enregistrée en base (sous RLS)');

  // déconnexion puis connexion
  await page.click('button:has-text("Se déconnecter")');
  await page.waitForURL(`${BASE}/fr`);
  await page.goto(`${BASE}/fr/account`);
  await page.waitForURL(/\/fr\/login/);
  check(true, '/account sans session redirige vers la connexion');
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PW);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/fr\/account/);
  check(true, 'connexion avec le bon mot de passe');
  // déjà connecté : les pages d'inscription et de connexion renvoient vers le compte (le lien « Me prévenir » des offres payantes y mène)
  for (const p of ['signup', 'login']) {
    await page.goto(`${BASE}/fr/${p}`);
    await page.waitForURL(/\/fr\/account/);
    check(true, `déjà connecté : /${p} renvoie vers le compte`);
  }

  // mot de passe oublié
  await page.click('button:has-text("Se déconnecter")');
  await page.goto(`${BASE}/fr/forgot-password`);
  await page.fill('input[name="email"]', EMAIL);
  await page.click('button[type="submit"]');
  await page.waitForSelector('[data-testid="auth-done"]');
  const resetMail = await lastMail(2);
  await page.goto(linkIn(resetMail));
  await page.waitForSelector('input[name="password"]');
  await page.fill('input[name="password"]', PW2);
  await page.click('button[type="submit"]');
  await page.waitForSelector('[data-testid="auth-done"]');
  check((await page.textContent('[data-testid="auth-done"]')).includes('mis à jour'), 'mot de passe réinitialisé');
  await page.goto(`${BASE}/fr/login`);
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PW);
  await page.click('button[type="submit"]');
  await page.waitForSelector('[data-testid="auth-error"]');
  check(true, 'l’ancien mot de passe est refusé');
  await page.fill('input[name="password"]', PW2);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/fr\/account/);
  check(true, 'le nouveau mot de passe fonctionne');

  // génération et téléchargement d'un vrai document, quotas (Atelier : l'export est dans l'onglet « Export » de l'inspecteur)
  await page.goto(`${BASE}/fr/convert`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="verified"]');
  await page.click('[data-testid="tab-export"]');
  await page.waitForSelector('[data-testid="export-panel"]');
  check((await page.textContent('[data-testid="export-panel"]')).includes('Pages de bienvenue utilisées : 0 sur 3'), 'Atelier : offre et quota du compte affichés');
  const generate = async (timeout = 60_000) => {
    await page.waitForFunction(() => { const b = document.querySelector('[data-testid="generate"]'); return b && !b.disabled; }, null, { timeout });
    await page.click('[data-testid="generate"]');
  };
  await generate();
  await page.waitForSelector('[data-testid="downloads"]', { timeout: 180_000 });
  const pdfHref = await page.getAttribute('[data-testid="downloads"] a:has-text("PDF")', 'href');
  const pdf = await page.request.get(BASE + pdfHref);
  const bytes = await pdf.body();
  check(pdf.status() === 200 && bytes.subarray(0, 5).toString() === '%PDF-' && bytes.length > 20_000, 'le PDF généré se télécharge et est un vrai PDF', `${bytes.length} octets`);
  check((await page.locator('[data-testid="downloads"] a').count()) === 1, 'offre Free : PDF seulement (ni PNG, ni ZIP)');
  await page.waitForFunction(() => document.querySelector('[data-testid="export-panel"]').textContent.includes('utilisées : 1 sur 3'), null, { timeout: 30_000 });
  check(true, 'les pages de bienvenue sont décomptées (1 sur 3) après la génération');
  await page.waitForSelector('[data-testid="history"] li', { timeout: 30_000 });
  check((await page.locator('[data-testid="history"] li').count()) >= 1, 'l’historique liste le document généré');
  // changer d'onglet pendant/après une génération ne détruit pas le résultat
  await page.click('[data-testid="tab-style"]');
  await page.click('[data-testid="tab-export"]');
  check((await page.locator('[data-testid="downloads"]').count()) === 1, 'le lien de téléchargement survit à un changement d’onglet');
  await page.screenshot({ path: path.join(OUT, 'e2e-export.png') });
  // 2e et 3e pages : les pages de bienvenue sont épuisées ; le bandeau l'annonce et le bouton se désactive (sans appel au serveur)
  for (const n of [2, 3]) {
    await generate(180_000);
    await page.waitForFunction((k) => document.querySelector('[data-testid="export-panel"]').textContent.includes(`utilisées : ${k} sur 3`), n, { timeout: 180_000 });
  }
  await page.waitForSelector('[data-testid="welcome-spent"]');
  check((await page.textContent('[data-testid="welcome-spent"]')).includes('Vos 3 pages de bienvenue sont utilisées'), 'pages de bienvenue épuisées : bandeau explicite');
  await page.screenshot({ path: path.join(OUT, 'e2e-welcome-spent.png') });
  check(await page.locator('[data-testid="generate"]').isDisabled(), 'pages de bienvenue épuisées : le bouton de génération est désactivé');
  check((await page.locator('[data-testid="welcome-spent"] a[href$="/fr/pricing"]').count()) === 1, 'pages de bienvenue épuisées : lien vers les offres');
  check((await db.query(`select coalesce(sum(used), 0)::int as n from public.usage_tracking`)).rows[0].n === 3, 'quota : 3 pages consommées au total');
  // un appel direct à l'API (contournement de l'interface) est refusé par le serveur : 402, rien n'est facturé
  const direct = await page.evaluate(async () => (await fetch('/api/convert', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Encore une page.', style: 'semi', paper: 'ruled', pen: 'ballpoint', ink: 'bleu', mode: 'scan', dpi: 100, marks: true, markdown: false, settings: {} }) })).status);
  check(direct === 402, 'contournement de l\'interface : le serveur refuse (402)', String(direct));
  check((await db.query(`select coalesce(sum(used), 0)::int as n from public.usage_tracking`)).rows[0].n === 3, 'quota : la demande directe refusée n\'a rien consommé');

  // suppression du compte
  await page.goto(`${BASE}/fr/account`, { waitUntil: 'networkidle' });
  await page.fill('form:has(h2:has-text("Supprimer")) input[name="password"]', 'mauvais-mot-de-passe');
  await page.click('button:has-text("Supprimer mon compte définitivement")');
  await page.waitForSelector('[data-testid="auth-error"]');
  check((await db.query(`select count(*)::int as n from auth.users`)).rows[0].n === 1, 'suppression refusée avec un mauvais mot de passe');
  await page.fill('form:has(h2:has-text("Supprimer")) input[name="password"]', PW2);
  await page.click('button:has-text("Supprimer mon compte définitivement")');
  await page.waitForURL(`${BASE}/fr`);
  check((await db.query(`select (select count(*) from auth.users)::int as u, (select count(*) from public.profiles)::int as p, (select count(*) from auth.sessions)::int as s`)).rows[0].u === 0, 'compte, profil et sessions supprimés en base');

  // limitation de débit par compte visé : au-delà de 8 tentatives de connexion par adresse et par 10 minutes
  let limited = false;
  for (let i = 0; i < 12 && !limited; i++) {
    const r = await page.request.post(`${BASE}/api/auth/sign-in/email`, { data: { email: 'x@example.test', password: 'mauvais-mot-de-passe' }, headers: { origin: BASE } });
    limited = r.status() === 429;
  }
  check(limited, 'limitation de débit : 429 après 8 tentatives sur le même compte');
  const other = await page.request.post(`${BASE}/api/auth/sign-in/email`, { data: { email: 'autre@example.test', password: 'mauvais-mot-de-passe' }, headers: { origin: BASE } });
  check(other.status() !== 429, 'un autre compte, même IP : pas bloqué', String(other.status()));
  check(errors.length === 0, 'aucune erreur JavaScript dans le navigateur', errors.slice(0, 2).join(' | '));
} catch (e) {
  check(false, 'exception', String(e).slice(0, 400));
  if (process.env.E2E_DEBUG) { console.log('--- journal du serveur ---\n' + serverLog.slice(0, 3500)); try { console.log('--- texte de la page ---\n' + (await browser.contexts()[0].pages()[0].innerText('body')).slice(0, 800)); } catch { /* page fermée */ } }
} finally {
  await browser.close();
  server.kill('SIGTERM');
  await db.end().catch(() => {});
  await admin.query(`drop database if exists ${dbName} with (force)`).catch(() => {});
  await admin.end().catch(() => {});
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est vert');
  process.exit(failures ? 1 : 0);
}
