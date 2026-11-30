# Hébergement et mise en ligne — Calamo

Calamo est une activité **à part entière** : son hébergement, sa base de données, son stockage, ses domaines, ses clés et son compte de paiement
doivent vivre dans **leur propre espace**, sans lien avec aucune autre activité du titulaire. Ce document décrit l'état actuel et la marche à suivre
pour y arriver. **Rien de ce qui suit (création d'équipe, transfert, suppression) n'est fait sans l'accord explicite du titulaire.**

## 1. État actuel (2026-11-30)

| Élément | État |
|---|---|
| Projet Vercel | `manuscrit` (`prj_PDXyyNbmbYPAWF8KjVQhdJuyd2Tk`), framework Next.js, Node 22.x, **Root Directory `handwriting/web`**, fichiers hors racine inclus (le moteur vit dans `../js`) |
| Équipe | **équipe de transition** (formule Pro) : à remplacer par une équipe dédiée à Calamo (§3) |
| Dépôt Git | `leonardcreuse-cloud/trading-agent-pro` (dossier `handwriting/`), application Vercel limitée à ce seul dépôt ; branche de production configurée : `main` (qui ne contient pas Calamo) |
| Déploiements | chaque envoi sur la branche de développement `claude/text-to-handwriting-converter-vyihty` crée un **aperçu** (tous « READY » à ce jour) |
| Protection | **Vercel Authentication** sur tous les déploiements sauf les domaines personnalisés : un aperçu ne s'ouvre qu'une fois connecté à Vercel avec un compte de l'équipe |
| Base de données | Neon (Postgres), connectée au projet ; **une seule base** pour les aperçus et la production |
| Stockage des pages | Vercel Blob, store privé `manuscrit-conversions` (Francfort) |
| E-mails | Resend ; expéditeur de test `onboarding@resend.dev` (n'écrit qu'à l'adresse du compte Resend) : **un domaine vérifié est indispensable avant toute ouverture** |
| Variables | `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `CRON_SECRET` (production), `MIGRATE_ON_PREVIEW` (aperçu), variables Neon et `BLOB_READ_WRITE_TOKEN` — valeurs jamais lues ni copiées |
| Au déploiement | `vercel-build` exécute `scripts/predeploy.mjs` : migrations puis synchronisation des offres, **en production** (ou en aperçu si `MIGRATE_ON_PREVIEW=1`, réglage de la phase de construction) ; un échec interrompt le déploiement |
| Tâche planifiée | `vercel.json` : `/api/internal/cron` chaque minute (file de rendu, expirations) — **exige la formule Pro** |

## 2. Pourquoi une équipe dédiée

* **Séparation nette** des deux activités : facturation, membres, journaux, domaines, quotas, droits d'accès, éventuelle cession.
* **Usage commercial** : la formule gratuite de Vercel est réservée à un usage non commercial ; Calamo vend un service, il lui faut une formule Pro.
* **Sécurité** : une fuite ou une erreur de manipulation d'un côté ne peut pas atteindre l'autre (clés, bases, domaines).
* **Propreté du dépôt** (recommandé) : Calamo vit aujourd'hui dans le dossier `handwriting/` d'un dépôt qui contient un autre projet. Un dépôt dédié
  (`calamo`) évite que la branche de production, les droits d'accès et l'historique soient partagés. Extraction avec historique :
  `git filter-repo --subdirectory-filter handwriting` sur un clone, puis envoi vers un nouveau dépôt ; le Root Directory Vercel devient alors `web`.

## 3. Marche à suivre (liste de contrôle)

À faire dans l'ordre. Les étapes marquées **(vous)** passent par une interface où des conditions sont à accepter ou un paiement à valider.

1. **(vous)** Créer l'équipe Vercel **Calamo** (vercel.com → *Add Team*) et choisir la formule **Pro** ; tarifs à vérifier sur vercel.com/pricing.
2. **(vous)** *(recommandé)* Créer le dépôt GitHub dédié et y pousser le dossier `handwriting/` (voir §2) ; installer l'application GitHub Vercel sur ce seul dépôt.
3. **Importer le projet** dans la nouvelle équipe : *Add New → Project* → dépôt → **Root Directory** `web` (ou `handwriting/web` si le dépôt n'est pas extrait),
   Framework *Next.js*, **Node 22.x**, option **« Include source files outside of the Root Directory in the Build Step »** activée.
   Nom du projet : `calamo`.
4. **(vous)** Stockage : *Storage → Create* → **Neon (Postgres)**, connecté au projet (crée `DATABASE_URL`, `DATABASE_URL_UNPOOLED`…) ; puis **Blob** en accès
   **privé**, région Francfort (crée `BLOB_READ_WRITE_TOKEN`). Les conditions d'utilisation de Neon s'acceptent à la main dans le tableau de bord.
5. **Variables d'environnement** (*Settings → Environment Variables*, type **Sensitive** pour les secrets) :

   | Variable | Valeur | Environnements |
   |---|---|---|
   | `BETTER_AUTH_SECRET` | aléatoire, ≥ 32 caractères (`openssl rand -base64 48`) | production, preview |
   | `CRON_SECRET` | aléatoire, ≥ 32 caractères | production |
   | `RESEND_API_KEY` | clé du compte Resend **de Calamo** | production, preview |
   | `EMAIL_FROM` | `Calamo <no-reply@votre-domaine>` (domaine vérifié chez Resend) | production, preview |
   | `NEXT_PUBLIC_SITE_URL` | `https://votre-domaine` | production |
   | `MIGRATE_ON_PREVIEW` | `1` **seulement** tant qu'une seule base sert aux aperçus et à la production | preview |

6. **Branche de production** : *Settings → Git → Production Branch* = la branche qui contient Calamo (idéalement `main` du nouveau dépôt).
7. **(vous)** **Domaine** : l'acheter (vérifier avant l'INPI/TMview/OMPI, voir `SAAS.md` D3), l'ajouter dans *Settings → Domains*, configurer le DNS ;
   le vérifier chez Resend (SPF, DKIM) pour que les e-mails de confirmation partent de ce domaine.
8. **Premier déploiement de production** : les migrations s'appliquent seules (`predeploy`). Contrôler `GET /api/health` (200), une inscription réelle
   (e-mail reçu, lien de confirmation), une conversion complète (téléchargement du PDF), puis `GET /api/internal/cron` avec `Authorization: Bearer <CRON_SECRET>`.
9. **Données** : la base actuelle ne contient que des comptes d'essai ; **aucune reprise n'est nécessaire** (à confirmer par le titulaire). Au besoin,
   `pg_dump` / `pg_restore` entre les deux bases Neon.
10. **Paiement (J6)** : ouvrir le compte Stripe **au nom de l'entreprise individuelle de Calamo** (SIRET), mode test d'abord ; clés et secret de webhook
    uniquement dans la nouvelle équipe ; `BILLING_OPEN` reste `false` jusqu'aux tests de bout en bout.
11. **Nettoyage** : une fois la nouvelle équipe validée, supprimer l'ancien projet `manuscrit` et son store Blob de l'équipe de transition
    **(uniquement sur demande explicite du titulaire)**.

## 4. Après la mise en ligne : contrôles

* `GET /api/health` → 200 ; pages `/en` et `/fr` (accueil, tarifs, FAQ, mentions légales) ; `robots.txt` et `sitemap.xml` à l'adresse du domaine.
* Mentions légales renseignées dans `web/src/config/legal.ts` (le bandeau « version provisoire » disparaît et les pages deviennent indexables).
* Authentification : inscription → e-mail → connexion → compte → suppression du compte (RGPD) ; limitation de débit (429 au-delà de 8 tentatives).
* Rendu : 3 pages de bienvenue consommées, puis refus (402) ; échec de rendu → pages remboursées.
* Sauvegardes de la base (Neon : fenêtre de restauration selon la formule) et alerte en cas d'erreur (jalon J9).
