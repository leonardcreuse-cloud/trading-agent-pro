import 'server-only';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Mail, Mailer } from './config';

/**
 * Envoi des e-mails transactionnels (confirmation d'adresse, réinitialisation). Fournisseur : Resend (API HTTP, aucune dépendance).
 *   RESEND_API_KEY + EMAIL_FROM   → envoi réel ;
 *   sinon, hors production        → écrit le message dans la console (et dans MAIL_OUTBOX_DIR s'il est défini : tests de bout en bout) ;
 *   sinon, en production          → ÉCHEC explicite : on ne prétend jamais avoir envoyé un message qui n'est pas parti.
 */
export function emailConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!(env.RESEND_API_KEY && env.EMAIL_FROM);
}

/** Les inscriptions sont ouvertes si l'on sait envoyer la confirmation (ou si l'on développe en local). */
export function signupOpen(env: NodeJS.ProcessEnv = process.env): boolean {
  return emailConfigured(env) || env.NODE_ENV !== 'production';
}

export function makeMailer(env: NodeJS.ProcessEnv = process.env): Mailer {
  return async (mail: Mail) => {
    if (emailConfigured(env)) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: env.EMAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text }),
      });
      if (!res.ok) throw new Error(`envoi d'e-mail refusé par le fournisseur (HTTP ${res.status})`);   // le corps n'est pas relayé : il peut citer l'adresse
      return;
    }
    if (env.NODE_ENV === 'production') throw new Error('e-mail non configuré (RESEND_API_KEY / EMAIL_FROM)');
    console.log(`[mail] à ${mail.to} — ${mail.subject}\n${mail.text}`);
    if (env.MAIL_OUTBOX_DIR) {
      mkdirSync(env.MAIL_OUTBOX_DIR, { recursive: true });
      writeFileSync(path.join(env.MAIL_OUTBOX_DIR, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`), JSON.stringify(mail));
    }
  };
}
