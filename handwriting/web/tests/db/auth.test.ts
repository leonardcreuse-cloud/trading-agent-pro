// Authentification (Better Auth) sur un VRAI Postgres : inscription, confirmation d'e-mail obligatoire, connexion, session, réinitialisation, suppression.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';
import { createAuth, type Auth, type Mail } from '@/lib/auth/config';

let db: TestDb;
let auth: Auth;
let outbox: Mail[] = [];
const SECRET = 's'.repeat(40);
const linkOf = (m: Mail) => /https?:\/\/\S+/.exec(m.text)![0];
const tokenOf = (m: Mail) => new URL(linkOf(m)).searchParams.get('token') ?? new URL(linkOf(m)).pathname.split('/').pop()!;

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth({ pool: db.pool, baseURL: 'http://localhost:3000', secret: SECRET, mailer: async (m) => { outbox.push(m); } });
});
afterAll(async () => { await db.destroy(); });

describe('configuration', () => {
  it('refuse un secret trop court (jamais de signature de session avec un secret faible)', () => {
    for (const secret of ['', 'court', 'x'.repeat(31)]) expect(() => createAuth({ pool: db.pool, baseURL: 'http://localhost:3000', secret, mailer: async () => {} }), secret).toThrow(/32 caractères/);
    expect(() => createAuth({ pool: db.pool, baseURL: 'http://localhost:3000', secret: 'x'.repeat(32), mailer: async () => {} })).not.toThrow();
  });
});

describe('inscription et confirmation', () => {
  it('une inscription crée l’utilisateur, son profil, et envoie un e-mail de confirmation — sans ouvrir de session', async () => {
    outbox = [];
    const r = await auth.api.signUpEmail({ body: { name: 'Alice', email: 'alice@example.test', password: 'un-mot-de-passe-solide' } });
    expect(r.user.email).toBe('alice@example.test');
    expect(r.token ?? null).toBeNull();                                          // pas de session avant confirmation
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.to).toBe('alice@example.test');
    const u = (await db.pool.query(`select id, name, email_verified from auth.users where email = 'alice@example.test'`)).rows[0];
    expect(u.name).toBe('Alice'); expect(u.email_verified).toBe(false);
    expect((await db.pool.query(`select display_name, locale from public.profiles where id = $1`, [u.id])).rows[0]).toEqual({ display_name: 'Alice', locale: 'en' });
    expect((await db.pool.query(`select count(*)::int as n from auth.sessions where user_id = $1`, [u.id])).rows[0].n).toBe(0);
  });
});

const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const PW = 'un-mot-de-passe-solide';

describe('confirmation obligatoire, connexion, session', () => {
  it('connexion refusée tant que l\u2019adresse n\u2019est pas confirmée', async () => {
    await expect(auth.api.signInEmail({ body: { email: 'alice@example.test', password: PW } })).rejects.toMatchObject({ status: 'FORBIDDEN' });
    expect((await db.pool.query(`select count(*)::int as n from auth.sessions`)).rows[0].n).toBe(0);
  });

  it('le lien de confirmation active le compte ; un jeton falsifié ou rejoué est refusé', async () => {
    const mail = outbox.find((m) => m.to === 'alice@example.test')!;
    await expect(auth.api.verifyEmail({ query: { token: 'jeton-falsifie' } })).rejects.toBeTruthy();
    await auth.api.verifyEmail({ query: { token: tokenOf(mail) } });
    expect((await db.pool.query(`select email_verified from auth.users where email = 'alice@example.test'`)).rows[0].email_verified).toBe(true);
  });

  it('connexion : bon mot de passe → session lisible ; mauvais mot de passe ou compte inconnu → même refus', async () => {
    const res = await auth.api.signInEmail({ body: { email: 'alice@example.test', password: PW }, asResponse: true });
    expect(res.status).toBe(200);
    const cookie = cookieOf(res);
    expect(cookie).toMatch(/session_token=/);
    const sess = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(sess?.user.email).toBe('alice@example.test');
    expect(sess?.user.id).toMatch(/^[0-9a-f-]{36}$/);
    const bad = await auth.api.signInEmail({ body: { email: 'alice@example.test', password: 'faux-mot-de-passe-1' } }).catch((e) => e);
    const unknown = await auth.api.signInEmail({ body: { email: 'personne@example.test', password: 'faux-mot-de-passe-1' } }).catch((e) => e);
    expect(bad.status).toBe(unknown.status);
    expect(bad.body?.message).toBe(unknown.body?.message);                    // pas d'énumération des comptes
    expect(await auth.api.getSession({ headers: new Headers({ cookie: 'x=y' }) })).toBeNull();
  });

  it('déconnexion : la session est supprimée en base', async () => {
    const res = await auth.api.signInEmail({ body: { email: 'alice@example.test', password: PW }, asResponse: true });
    const cookie = cookieOf(res);
    const before = (await db.pool.query(`select count(*)::int as n from auth.sessions`)).rows[0].n;
    await auth.api.signOut({ headers: new Headers({ cookie }) });
    expect((await db.pool.query(`select count(*)::int as n from auth.sessions`)).rows[0].n).toBe(before - 1);
    expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
  });
});

describe('mots de passe et doublons', () => {
  it('mot de passe trop court ou trop long refusé ; aucun compte créé', async () => {
    const n0 = (await db.pool.query(`select count(*)::int as n from auth.users`)).rows[0].n;
    await expect(auth.api.signUpEmail({ body: { name: 'B', email: 'b@example.test', password: 'court' } })).rejects.toBeTruthy();
    await expect(auth.api.signUpEmail({ body: { name: 'B', email: 'b@example.test', password: 'x'.repeat(129) } })).rejects.toBeTruthy();
    expect((await db.pool.query(`select count(*)::int as n from auth.users`)).rows[0].n).toBe(n0);
  });

  it('le mot de passe est stocké sous forme d\u2019empreinte (jamais en clair)', async () => {
    const pw = (await db.pool.query(`select password from auth.accounts a join auth.users u on u.id = a.user_id where u.email = 'alice@example.test'`)).rows[0].password as string;
    expect(pw).not.toContain(PW);
    expect(pw.length).toBeGreaterThan(40);
  });

  it('s\u2019inscrire deux fois avec la même adresse ne crée pas de doublon', async () => {
    const n0 = (await db.pool.query(`select count(*)::int as n from auth.users where lower(email) = 'alice@example.test'`)).rows[0].n;
    await auth.api.signUpEmail({ body: { name: 'Alice 2', email: 'ALICE@example.test', password: 'un-autre-mot-de-passe' } }).catch(() => null);
    expect((await db.pool.query(`select count(*)::int as n from auth.users where lower(email) = 'alice@example.test'`)).rows[0].n).toBe(n0);
    // l'ancien mot de passe reste le bon
    expect((await auth.api.signInEmail({ body: { email: 'alice@example.test', password: PW } })).user.email).toBe('alice@example.test');
  });
});

describe('réinitialisation du mot de passe', () => {
  it('demande → e-mail → nouveau mot de passe ; l\u2019ancien ne marche plus, le lien ne sert qu\u2019une fois, les sessions sont révoquées', async () => {
    const live = await auth.api.signInEmail({ body: { email: 'alice@example.test', password: PW }, asResponse: true });
    const cookie = cookieOf(live);
    outbox = [];
    await auth.api.requestPasswordReset({ body: { email: 'alice@example.test', redirectTo: 'http://localhost:3000/en/reset-password' } });
    expect(outbox).toHaveLength(1);
    const token = tokenOf(outbox[0]!);
    await auth.api.resetPassword({ body: { newPassword: 'nouveau-mot-de-passe-2', token } });
    await expect(auth.api.signInEmail({ body: { email: 'alice@example.test', password: PW } })).rejects.toBeTruthy();
    expect((await auth.api.signInEmail({ body: { email: 'alice@example.test', password: 'nouveau-mot-de-passe-2' } })).user.email).toBe('alice@example.test');
    await expect(auth.api.resetPassword({ body: { newPassword: 'encore-un-autre-mot-2', token } })).rejects.toBeTruthy();   // jeton à usage unique
    expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).toBeNull();                                        // ancienne session révoquée
  });

  it('une demande pour une adresse inconnue ne révèle rien et n\u2019envoie rien', async () => {
    outbox = [];
    const r = await auth.api.requestPasswordReset({ body: { email: 'inconnu@example.test', redirectTo: 'http://localhost:3000/en/reset-password' } }).catch((e) => e);
    expect(outbox).toHaveLength(0);
    expect(r.status === undefined || r.status === true || r.status < 500).toBe(true);
  });
});

describe('suppression du compte (RGPD) et isolation des tables d\u2019authentification', () => {
  it('supprimer le compte efface tout ce qui lui est lié ; les paiements sont conservés sans identité', async () => {
    const u = (await db.pool.query(`select id from auth.users where email = 'alice@example.test'`)).rows[0].id as string;
    await db.owner((c) => c.query(`insert into public.payments (user_id, stripe_invoice_id, amount_cents, currency, status) values ($1, 'in_alice', 499, 'eur', 'paid')`, [u]));
    const res = await auth.api.signInEmail({ body: { email: 'alice@example.test', password: 'nouveau-mot-de-passe-2' }, asResponse: true });
    await auth.api.deleteUser({ body: { password: 'nouveau-mot-de-passe-2' }, headers: new Headers({ cookie: cookieOf(res) }) });
    for (const t of ['auth.users where id', 'auth.sessions where user_id', 'auth.accounts where user_id', 'public.profiles where id', 'public.usage_tracking where user_id']) {
      expect((await db.pool.query(`select count(*)::int as n from ${t} = $1`, [u])).rows[0].n, t).toBe(0);
    }
    expect((await db.pool.query(`select user_id from public.payments where stripe_invoice_id = 'in_alice'`)).rows[0].user_id).toBeNull();
  });

  it('suppression refusée avec un mauvais mot de passe', async () => {
    outbox = [];
    await auth.api.signUpEmail({ body: { name: 'Carl', email: 'carl@example.test', password: 'mot-de-passe-de-carl' } });
    await auth.api.verifyEmail({ query: { token: tokenOf(outbox[0]!) } });
    const res = await auth.api.signInEmail({ body: { email: 'carl@example.test', password: 'mot-de-passe-de-carl' }, asResponse: true });
    await expect(auth.api.deleteUser({ body: { password: 'mauvais-mot-de-passe' }, headers: new Headers({ cookie: cookieOf(res) }) })).rejects.toBeTruthy();
    expect((await db.pool.query(`select count(*)::int as n from auth.users where email = 'carl@example.test'`)).rows[0].n).toBe(1);
  });

  it('aucun rôle d\u2019application (anon, authenticated, service_role) ne peut lire les tables d\u2019authentification', async () => {
    for (const t of ['auth.users', 'auth.sessions', 'auth.accounts', 'auth.verifications']) {
      await expect(db.anon((c) => c.query(`select 1 from ${t}`)), `anon ${t}`).rejects.toThrow(/permission denied/);
      await expect(db.asUser('00000000-0000-4000-8000-000000000001', (c) => c.query(`select 1 from ${t}`)), `authenticated ${t}`).rejects.toThrow(/permission denied/);
      await expect(db.service((c) => c.query(`select 1 from ${t}`)), `service ${t}`).rejects.toThrow(/permission denied/);
    }
  });
});
