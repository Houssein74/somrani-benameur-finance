import type { Metadata, Viewport } from 'next'
import '@/styles/tokens.css'
import '@/styles/composants.css'
import '@/styles/app.css'
import '@/styles/mesure.css'
import '@/styles/simulateur.css'
import '@/styles/plan.css'
import '@/styles/mise-en-route.css'
import '@/styles/retours.css'
import '@/styles/audit-ui.css'
import { Suspense } from 'react'
import { Retours } from '@/components/retours'
import { dernierJournal } from '@/lib/requetes'
import { Navigation } from '@/components/Navigation'
import { Etiquette } from '@/components/ui'
import { idMembreCourant } from '@/lib/identite'
import { membre, nbAVerifier } from '@/lib/requetes'
import { bd } from '@/lib/db'
import { noterVisite } from '@/lib/acces'
import { modeDemo } from '@/lib/db'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Boussole',
  description: 'Comprendre, simuler, décider : les finances de la famille, à deux.',
  icons: { icon: '/icones/boussole-192.png', apple: '/icones/apple-touch-icon.png' },
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' }

export default async function Racine({ children }: { children: React.ReactNode }) {
  const id = await idMembreCourant()
  const m = id ? membre(id) : undefined
  const theme = m?.theme === 'clair' ? 'light' : m?.theme === 'sombre' ? 'dark' : undefined

  if (!m || !m.actif) {
    return (
      <html lang="fr">
        <body>
          <main style={{ padding: '40px 20px', maxWidth: 560 }}>
            <h1 className="titre-ecran">Boussole n’est pas encore ouverte pour vous</h1>
            <p className="corps b-muted">
              {m ? `${m.nom} sera activée quand Houssein aura terminé les premiers essais.` : 'Ce membre n’existe pas dans la base.'} Rien n’est perdu : vos dépôts et vos comptes seront là.
            </p>
          </main>
        </body>
      </html>
    )
  }

  const { headers } = await import('next/headers')
  noterVisite(bd(), m.id, (await headers()).get('user-agent'))

  return (
    <html lang="fr" data-theme={theme}>
      <body>
        <a className="b-sauter" href="#contenu">Aller au contenu</a>
        <div className="app">
          <Navigation aVerifier={nbAVerifier()} />
          <main id="contenu" tabIndex={-1}>
            {modeDemo() && (
              <div className="banniere">
                <Etiquette type="exemple" /> Mode démo : toutes les données sont fictives.
              </div>
            )}
            {children}
          </main>
        </div>
        <Suspense>
          <Retours dernierJournal={dernierJournal(m.id)} />
        </Suspense>
      </body>
    </html>
  )
}
