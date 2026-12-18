/** Données structurées (schema.org) : JSON sérialisé avec échappement de « < » pour qu'aucune valeur ne puisse refermer la balise. */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}
