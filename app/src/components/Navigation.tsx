'use client'
// Navigation : 5 onglets en bas sur téléphone, colonne à gauche sur ordinateur (option A, validée le 4 déc.).
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Icone } from './ui'
import type { NomIcone } from './icones'

export const ONGLETS: { id: NomIcone; nom: string; href: string; sous?: [string, string][] }[] = [
  { id: 'aujourdhui', nom: 'Aujourd’hui', href: '/' },
  { id: 'deposer', nom: 'Déposer', href: '/deposer' },
  { id: 'transactions', nom: 'Transactions', href: '/transactions' },
  { id: 'analyses', nom: 'Analyses', href: '/analyses' },
  { id: 'patrimoine', nom: 'Patrimoine', href: '/patrimoine' },
]

function actif(path: string, href: string) {
  return href === '/' ? path === '/' || path.startsWith('/ensemble') || path.startsWith('/insights') : path === href || path.startsWith(href + '/')
}

export function Navigation({ aVerifier }: { aVerifier: number }) {
  const path = usePathname() ?? '/'
  const badge = aVerifier > 0 ? (aVerifier > 9 ? '9+' : String(aVerifier)) : null
  return (
    <>
      <nav className="side" aria-label="Navigation principale">
        <div className="brand">Boussole</div>
        {ONGLETS.map((o) => (
          <Link key={o.id} href={o.href} aria-current={actif(path, o.href) ? 'page' : undefined}>
            <Icone nom={o.id} />
            {o.nom}
            {o.id === 'deposer' && badge && <span className="b-badge" aria-label={`${aVerifier} cas à vérifier`}>{badge}</span>}
          </Link>
        ))}
        <div className="sep" />
        <Link href="/reglages" aria-current={path.startsWith('/reglages') ? 'page' : undefined}>
          <Icone nom="reglages" />
          Réglages
        </Link>
      </nav>
      <nav className="b-tabbar" aria-label="Navigation principale">
        {ONGLETS.map((o) => (
          <Link key={o.id} className="b-tab" href={o.href} aria-current={actif(path, o.href) ? 'page' : undefined}>
            <Icone nom={o.id} />
            <span>
              {o.nom}
              {o.id === 'deposer' && badge && (
                <>
                  <span className="b-badge" aria-hidden="true">{badge}</span>
                  <span className="b-sr">, {aVerifier} cas à vérifier</span>
                </>
              )}
            </span>
          </Link>
        ))}
      </nav>
    </>
  )
}
