'use client';
import { createAuthClient } from 'better-auth/react';

/** Client d'authentification côté navigateur (même origine : /api/auth). */
export const authClient = createAuthClient();

/** Code d'erreur Better Auth → clé de message (jamais le texte brut du serveur). */
export function errorKey(e: { code?: string; status?: number } | null | undefined): 'invalid' | 'notVerified' | 'tooShort' | 'tooLong' | 'tooMany' | 'badEmail' | 'mismatch' | 'generic' {
  if (!e) return 'generic';
  if (e.status === 429) return 'tooMany';
  switch (e.code) {
    case 'INVALID_EMAIL_OR_PASSWORD': case 'INVALID_PASSWORD': return e.code === 'INVALID_PASSWORD' ? 'mismatch' : 'invalid';
    case 'EMAIL_NOT_VERIFIED': return 'notVerified';
    case 'PASSWORD_TOO_SHORT': return 'tooShort';
    case 'PASSWORD_TOO_LONG': return 'tooLong';
    case 'INVALID_EMAIL': return 'badEmail';
    default: return 'generic';
  }
}
