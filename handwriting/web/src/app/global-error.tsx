'use client';

/**
 * Dernier filet : l'erreur s'est produite dans la mise en page racine elle-même (traductions, en-tête…), donc sans fournisseur de langue
 * ni feuille de style de l'application. Texte bilingue, volontairement minimal.
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', margin: 0, minHeight: '100dvh', display: 'grid', placeContent: 'center', padding: 24, gap: 12, maxWidth: 560 }}>
        <h1 style={{ margin: 0, fontFamily: 'Georgia, serif' }}>Something went wrong · Une erreur est survenue</h1>
        <p style={{ margin: 0, color: '#555' }}>Nothing was charged. · Rien n&apos;a été facturé.</p>
        <p style={{ margin: 0 }}><button type="button" onClick={reset} style={{ padding: '10px 16px', font: 'inherit', cursor: 'pointer' }}>Try again · Réessayer</button></p>
      </body>
    </html>
  );
}
