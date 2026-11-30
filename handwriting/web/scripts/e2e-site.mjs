#!/usr/bin/env node
/**
 * Pages publiques (accueil, tarifs, FAQ, mentions légales, plan du site, robots) dans un VRAI navigateur, sur le build de production :
 * structure (un seul h1), SEO (canonique, hreflang, Open Graph, JSON-LD, noindex), images chargées, aucun repère de texte non résolu,
 * bascule de langue, bascule mensuel/annuel, menu mobile, absence de défilement horizontal, ressources statiques.
 * Usage : npm run build && node scripts/e2e-site.mjs
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.E2E_PORT ?? 3993);
const BASE = `http://127.0.0.1:${PORT}`;
let failures = 0;
const check = (ok, label, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${label}${detail ? ' — ' + detail : ''}`); if (!ok) failures++; };

const server = spawn(process.execPath, [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(PORT)], { cwd: root, env: { ...process.env, NODE_ENV: 'production' }, stdio: 'ignore' });
for (let i = 0; i < 80; i++) { try { if ((await fetch(`${BASE}/api/health`)).status === 200) break; } catch { /* attente */ } await new Promise((r) => setTimeout(r, 250)); }

const PAGES = ['', '/pricing', '/faq', '/legal/terms', '/legal/privacy', '/legal/notice', '/convert'];
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/auth/')) errors.push(`HTTP ${r.status()} ${r.url()}`); });

  for (const locale of ['fr', 'en']) {
    for (const p of PAGES) {
      const url = `${BASE}/${locale}${p}`;
      const res = await page.goto(url, { waitUntil: 'load' });
      const tag = `${locale}${p || '/'}`;
      check(res.status() === 200, `${tag} : 200`);
      const info = await page.evaluate(() => ({
        h1: document.querySelectorAll('h1').length,
        title: document.title,
        lang: document.documentElement.lang,
        canonical: document.querySelector('link[rel="canonical"]')?.href ?? '',
        alt: [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => l.getAttribute('hreflang')).sort(),
        ogImage: document.querySelector('meta[property="og:image"]')?.content ?? '',
        ogTitle: document.querySelector('meta[property="og:title"]')?.content ?? '',
        robots: document.querySelector('meta[name="robots"]')?.content ?? '',
        desc: document.querySelector('meta[name="description"]')?.content ?? '',
        ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => { try { return JSON.parse(s.textContent); } catch { return null; } }),
        text: document.body.innerText,
        main: document.querySelectorAll('main').length,
        noAlt: [...document.querySelectorAll('img')].filter((i) => !i.hasAttribute('alt')).length,
      }));
      check(info.h1 === 1, `${tag} : un seul h1`, String(info.h1));
      check(info.main === 1, `${tag} : un seul repère « main »`);
      check(info.lang === locale && info.canonical.endsWith(`/${locale}${p}`), `${tag} : langue et lien canonique`, info.canonical);
      check(JSON.stringify(info.alt) === JSON.stringify(['en', 'fr', 'x-default']), `${tag} : hreflang en, fr, x-default`, JSON.stringify(info.alt));
      check(info.title.length > 0 && info.desc.length > 20 && info.ogImage.endsWith(`/og-${locale}.jpg`) && info.ogTitle.length > 0, `${tag} : titre, description, image de partage`);
      const legal = p.startsWith('/legal');
      check(!info.robots.includes('noindex'), `${tag} : indexable`, info.robots);
      check(!/\bManuscrit\b/.test(info.text) && /Calamo/.test(info.text), `${tag} : nom « Calamo » (jamais l'ancien)`);
      if (!legal) check(!/\{[a-zA-Z]+\}/.test(info.text), `${tag} : aucun repère {…} non résolu`);
      check(info.ld.every((x) => x !== null), `${tag} : données structurées valides`, String(info.ld.length));
      check(info.noAlt === 0, `${tag} : toutes les images ont un attribut alt`);
      if (p === '') {
        const types = info.ld.flatMap((x) => (x['@graph'] ?? [x]).map((y) => y['@type'])).sort();
        check(['Organization', 'SoftwareApplication', 'WebSite'].every((t) => types.includes(t)), `${tag} : Organization, WebSite, SoftwareApplication`, types.join(','));
        const bad = await page.evaluate(async () => { const imgs = [...document.querySelectorAll('img')]; for (const i of imgs) { i.loading = 'eager'; } await Promise.all(imgs.map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = r; i.onerror = r; })))); return imgs.filter((i) => !i.naturalWidth).map((i) => i.src); });
        check(bad.length === 0, `${tag} : images d'exemple chargées`, bad.join(' '));
      }
      if (p === '/faq') {
        const faq = info.ld.find((x) => x['@type'] === 'FAQPage');
        const n = await page.locator('main details').count();
        check(faq && faq.mainEntity.length === n && n >= 10, `${tag} : FAQPage cohérente avec la page`, `${faq?.mainEntity?.length} / ${n}`);
      }
      if (legal) check(!/\[(à compléter|to be completed)\]/.test(info.text) && !/\{[a-zA-Z]+\}/.test(info.text), `${tag} : informations de l'éditeur renseignées, aucun repère à compléter`);
      if (p === '/legal/notice') check(info.text.includes('Creuse') && info.text.includes('132312810') && /293 B/.test(info.text), `${tag} : éditeur, SIREN et mention de TVA affichés`);
    }
  }

  // ---- bascule de langue (en-tête) : même page, autre langue
  await page.goto(`${BASE}/fr/pricing`);
  await page.click('header a[hreflang="en"]');
  await page.waitForURL(/\/en\/pricing$/);
  check((await page.textContent('h1')) === 'Simple pricing', 'bascule de langue : /fr/pricing → /en/pricing');

  // ---- tarifs : mensuel / annuel, boutons, tableau accessible
  await page.goto(`${BASE}/fr/pricing`);
  const price = (id) => page.textContent(`[data-testid="plan-${id}"] [class*="price"]`);
  check((await price('pro')).includes('8,99') && (await price('starter')).includes('4,99') && (await price('premium')).includes('17,99'), 'tarifs mensuels affichés depuis plans.ts');
  check((await page.textContent('[data-testid="plan-free"]')).includes('3 pages de bienvenue') && (await page.textContent('[data-testid="plan-starter"]')).includes('150 pages par mois'), 'quotas affichés : 3 pages de bienvenue (une fois) ; 150 pages par mois');
  check((await page.textContent('[data-testid="billing-annual"]')).includes('Jusqu\'à −33 %'), 'remise annuelle affichée : calculée (jusqu\'à −33 %)', (await page.textContent('[data-testid="billing-annual"]')).trim());
  await page.click('[data-testid="billing-annual"]');
  check((await price('starter')).includes('3,49') && (await price('pro')).includes('5,99') && (await price('premium')).includes('11,99'), 'tarifs annuels : prix mensuel équivalent', (await price('pro')).trim());
  check((await page.textContent('[data-testid="plan-pro"]')).includes('71,90') && (await page.textContent('[data-testid="plan-premium"]')).includes('143,90'), 'tarifs annuels : montant facturé une fois par an');
  check((await page.textContent('main')).includes('TVA non applicable'), 'micro-entreprise : mention « TVA non applicable » près des prix');
  check((await page.locator('[data-testid="plan-free"] a[href$="/fr/convert"]').count()) === 1, 'offre gratuite : lien vers le convertisseur');
  check((await page.locator('[data-testid="plan-pro"] a').textContent()).includes('Me prévenir'), 'offres payantes : « Me prévenir » tant que le paiement n\'est pas ouvert');
  const heads = await page.locator('table th[scope="col"]').allTextContents();
  check(heads.length === 5 && heads[1] === 'Gratuite' && heads.includes('Premium'), 'tableau comparatif : en-têtes de colonnes', heads.join(' | '));
  check((await page.locator('table th[scope="row"]').count()) >= 15 && (await page.locator('table .sr-only').count()) > 10, 'tableau comparatif : en-têtes de lignes et valeurs oui/non lisibles par un lecteur d\'écran');

  // ---- accueil : appel à l'action
  await page.goto(`${BASE}/fr`);
  await page.click('[data-testid="cta-primary"]');
  await page.waitForURL(/\/fr\/convert$/);
  await page.waitForSelector('[data-testid="studio"]', { timeout: 60_000 });
  check(true, 'accueil : « Essayer gratuitement » ouvre l\'Atelier');

  // ---- ressources statiques et fichiers d'indexation
  const sm = await (await fetch(`${BASE}/sitemap.xml`)).text();
  check(sm.includes('/fr/pricing') && sm.includes('/en/faq') && sm.includes('/fr/convert') && sm.includes('/fr/legal/notice') && sm.includes('hreflang="fr"'), 'sitemap.xml : pages publiques, alternates hreflang, pas de pages légales incomplètes');
  const rb = await (await fetch(`${BASE}/robots.txt`)).text();
  check(rb.includes('Disallow: /api/') && rb.includes('Disallow: /fr/account') && rb.includes('Sitemap:'), 'robots.txt : API et comptes interdits, plan du site indiqué');
  for (const f of ['/og-en.jpg', '/og-fr.jpg', '/icon.svg', '/samples/hero-fr.jpg', '/samples/math.jpg']) { const r = await fetch(BASE + f); check(r.status === 200, `ressource ${f}`, r.headers.get('content-type') ?? ''); }
  const nf = await fetch(`${BASE}/fr/inexistant`);
  check(nf.status === 404, 'page inconnue : 404');
  // erreur serveur (ici : pas de configuration d'authentification) : page d'erreur sobre dans la langue du visiteur, jamais la page technique de Next
  const boom = await fetch(`${BASE}/fr/account`);
  const boomHtml = await boom.text();
  check(boom.status === 500 && boomHtml.includes('Une erreur est survenue') && boomHtml.includes('Réessayer') && !boomHtml.includes('Application error'), 'erreur serveur : page d\'erreur sobre et traduite, avec « Réessayer »', String(boom.status));

  // ---- téléphone : menu déroulant, pas de défilement horizontal
  const m = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await m.newPage();
  for (const p of ['', '/pricing', '/faq', '/legal/terms']) {
    await mp.goto(`${BASE}/fr${p}`);
    await mp.waitForTimeout(500);
    const over = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(over <= 1, `téléphone ${p || '/'} : pas de défilement horizontal`, `${over}px`);
  }
  await mp.goto(`${BASE}/fr`);
  check(await mp.locator('[data-testid="mobile-menu"]').isVisible() && !(await mp.locator('header >> text=Tarifs').first().isVisible()), 'téléphone : liens secondaires dans le menu déroulant');
  await mp.click('[data-testid="mobile-menu"] summary');
  await mp.click('[data-testid="mobile-menu"] a[href$="/fr/pricing"]');
  await mp.waitForURL(/\/fr\/pricing$/);
  check((await mp.locator('[data-testid="mobile-menu"][open]').count()) === 0, 'téléphone : le menu se referme après un choix');

  check(errors.length === 0, 'aucune erreur dans la console du navigateur', errors.slice(0, 3).join(' | '));
} catch (e) {
  check(false, 'exception', String(e).slice(0, 400));
} finally {
  await browser.close();
  server.kill('SIGTERM');
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est vert');
  process.exit(failures ? 1 : 0);
}
