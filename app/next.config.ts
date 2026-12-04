import type { NextConfig } from 'next'

const config: NextConfig = {
  output: 'standalone',
  // better-sqlite3 est un module natif : il reste hors du paquet du serveur.
  serverExternalPackages: ['better-sqlite3'],
  poweredByHeader: false,
  // Les migrations Drizzle sont lues au démarrage : on les embarque avec le serveur autonome.
  outputFileTracingIncludes: { '/**': ['./drizzle/**/*'] },
}

export default config
