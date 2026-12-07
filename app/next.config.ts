import type { NextConfig } from 'next'

const config: NextConfig = {
  output: 'standalone',
  // Modules lus tels quels depuis node_modules : better-sqlite3 est natif ; pdf.js charge son « worker » lui-même.
  serverExternalPackages: ['better-sqlite3', 'pdfjs-dist'],
  poweredByHeader: false,
  // Les migrations Drizzle sont lues au démarrage : on les embarque avec le serveur autonome.
  outputFileTracingIncludes: { '/**': ['./drizzle/**/*', './node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'] },
  experimental: {
    // Peu de processus pour « Collecting page data » : Docker Desktop (Windows, WSL) n'a souvent que quelques Go,
    // et un processus par cœur épuisait la mémoire. NEXT_BUILD_CPUS pour en mettre plus sur une machine généreuse.
    cpus: Number(process.env.NEXT_BUILD_CPUS) || 2,
    // Le proxy (identité) garde le corps des requêtes en mémoire : au-delà de cette taille il serait coupé
    // sans erreur. Les dépôts sont limités à 50 Mo par fichier, envoyés un par un.
    proxyClientMaxBodySize: '60mb',
  },
}

export default config
