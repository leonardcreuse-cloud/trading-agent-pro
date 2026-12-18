import { betterAuth } from 'better-auth';
import { nextCookies } from 'better-auth/next-js';
import type { Pool } from 'pg';

/**
 * Configuration de l'authentification (Better Auth). Fabrique INJECTABLE : le serveur lui donne le vrai pool Postgres et l'envoi d'e-mails
 * réel ; les tests, une base jetable et une boîte d'envoi factice. Les tables sont celles de db/migrations/…_auth_tables.sql (schéma `auth`).
 */
export interface Mail { to: string; subject: string; text: string }
export type Mailer = (mail: Mail) => Promise<void>;

export interface AuthDeps {
  pool: Pool;
  mailer: Mailer;
  baseURL: string;
  /** ≥ 32 caractères, secret serveur (jamais NEXT_PUBLIC_). */
  secret: string;
  production?: boolean;
  /** Origines autorisées (en plus de baseURL). */
  trustedOrigins?: string[];
}

import { PASSWORD_MIN } from './constants';
import { BRAND } from '@/config/brand';
export { PASSWORD_MIN };

export function createAuth(d: AuthDeps) {
  if (d.secret.length < 32) throw new Error('BETTER_AUTH_SECRET doit faire au moins 32 caractères.');
  return betterAuth({
    appName: BRAND.name,
    baseURL: d.baseURL,
    secret: d.secret,
    database: d.pool,
    trustedOrigins: d.trustedOrigins,
    user: {
      modelName: 'auth.users',
      fields: { emailVerified: 'email_verified', createdAt: 'created_at', updatedAt: 'updated_at' },
      deleteUser: { enabled: true },
    },
    session: {
      modelName: 'auth.sessions',
      fields: { userId: 'user_id', expiresAt: 'expires_at', ipAddress: 'ip_address', userAgent: 'user_agent', createdAt: 'created_at', updatedAt: 'updated_at' },
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    account: {
      modelName: 'auth.accounts',
      fields: {
        accountId: 'account_id', providerId: 'provider_id', userId: 'user_id', accessToken: 'access_token', refreshToken: 'refresh_token', idToken: 'id_token',
        accessTokenExpiresAt: 'access_token_expires_at', refreshTokenExpiresAt: 'refresh_token_expires_at', createdAt: 'created_at', updatedAt: 'updated_at',
      },
    },
    verification: {
      modelName: 'auth.verifications',
      fields: { expiresAt: 'expires_at', createdAt: 'created_at', updatedAt: 'updated_at' },
    },
    advanced: {
      database: { generateId: 'uuid' },
      useSecureCookies: !!d.production,
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,          // aucune session avant la confirmation de l'adresse
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,      // un mot de passe volé ne doit pas laisser de session ouverte après réinitialisation
      sendResetPassword: async ({ user, url }) => {
        await d.mailer({
          to: user.email,
          subject: `${BRAND.name} — réinitialisation du mot de passe / password reset`,
          text: `Pour choisir un nouveau mot de passe (lien valable 1 h) :\n${url}\n\nTo choose a new password (link valid for 1 hour):\n${url}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message. / If you did not request this, ignore this message.`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60,
      sendVerificationEmail: async ({ user, url }) => {
        await d.mailer({
          to: user.email,
          subject: `${BRAND.name} — confirmez votre adresse / confirm your address`,
          text: `Bienvenue ! Confirmez votre adresse (lien valable 1 h) :\n${url}\n\nWelcome! Confirm your address (link valid for 1 hour):\n${url}`,
        });
      },
    },
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;
