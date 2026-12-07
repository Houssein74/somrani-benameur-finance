'use client'
// Navigation : 5 onglets en bas sur téléphone, colonne à gauche sur ordinateur (option A, validée le 4 déc.).
import Link, { useLinkStatus } from 'next/link'
import { usePathname } from 'next/navigation'
import { Icone } from './ui'
import type { NomIcone } from './icones'
import { GROUPES_PATRIMOINE, GROUPES_REGLAGES, SOMMAIRE_ANALYSES } from './sommaires'

const PATRIMOINE: [string, string][] = [
  ...GROUPES_PATRIMOINE.flatMap(([, l]) => l.map(([nom, , href]): [string, string] => [href, nom])),
  ['/patrimoine/hypotheses', 'Ce que la projection suppose'],
]

export const ONGLETS: { id: NomIcone; nom: string; href: string; sous?: [string, string][] }[] = [
  { id: 'aujourdhui', nom: 'Aujourd’hui', href: '/', sous: [['/ensemble', 'Vue d’ensemble'], ['/insights', 'Tout ce que l’app a remarqué']] },
  { id: 'deposer', nom: 'Déposer', href: '/deposer', sous: [['/deposer/verifier', 'À vérifier'], ['/classer', 'Classer les dépenses']] },
  { id: 'transactions', nom: 'Transactions', href: '/transactions', sous: [['/transactions/abonnements', 'Abonnements'], ['/transactions/factures', 'Factures et contrats'], ['/transactions/amazon', 'Amazon']] },
  { id: 'analyses', nom: 'Analyses', href: '/analyses', sous: SOMMAIRE_ANALYSES.map(([nom, , href]) => [href, nom]) },
  { id: 'patrimoine', nom: 'Patrimoine', href: '/patrimoine', sous: PATRIMOINE },
]

const REGLAGES: [string, string][] = GROUPES_REGLAGES.flatMap(([, l]) => l.map(([nom, href]): [string, string] => [href, nom]))

/** Le lien touché s'allume tout de suite, avant que l'écran arrive (audit UI, lot 1). */
function EnCours() {
  const { pending } = useLinkStatus()
  return <span className={`b-encours${pending ? ' is-pending' : ''}`} aria-hidden="true" />
}

/** Sur ordinateur, les écrans de l'onglet ouvert s'affichent juste dessous (option A). */
function SousEcrans({ path, sous }: { path: string; sous: [string, string][] }) {
  return (
    <>
      {sous.map(([href, nom]) => (
        <Link key={href} className="sub" href={href} aria-current={path === href || path.startsWith(href + '/') ? 'page' : undefined}>
          {nom}
          <EnCours />
        </Link>
      ))}
    </>
  )
}

function actif(path: string, href: string) {
  if (href === '/') return path === '/' || path.startsWith('/ensemble') || path.startsWith('/insights')
  if (href === '/deposer' && path.startsWith('/classer')) return true
  return path === href || path.startsWith(href + '/')
}

export function Navigation({ aVerifier }: { aVerifier: number }) {
  const path = usePathname() ?? '/'
  const badge = aVerifier > 0 ? (aVerifier > 9 ? '9+' : String(aVerifier)) : null
  return (
    <>
      <nav className="side" aria-label="Navigation principale">
        <div className="brand">Boussole</div>
        {ONGLETS.map((o) => (
          <div key={o.id} className="side-g">
            <Link href={o.href} aria-current={path === o.href ? 'page' : actif(path, o.href) ? 'true' : undefined}>
              <Icone nom={o.id} />
              {o.nom}
              <EnCours />
              {o.id === 'deposer' && badge && <span className="b-badge" aria-label={`${aVerifier} cas à vérifier`}>{badge}</span>}
            </Link>
            {o.sous && actif(path, o.href) && <SousEcrans path={path} sous={o.sous} />}
          </div>
        ))}
        <div className="sep" />
        <div className="side-g">
          <Link href="/reglages" aria-current={path === '/reglages' ? 'page' : path.startsWith('/reglages/') ? 'true' : undefined}>
            <Icone nom="reglages" />
            Réglages
            <EnCours />
          </Link>
          {path.startsWith('/reglages') && <SousEcrans path={path} sous={REGLAGES} />}
        </div>
      </nav>
      <nav className="b-tabbar" aria-label="Navigation principale">
        {ONGLETS.map((o) => (
          <Link key={o.id} className="b-tab" href={o.href} aria-current={actif(path, o.href) ? 'page' : undefined}>
            <Icone nom={o.id} />
            <EnCours />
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
