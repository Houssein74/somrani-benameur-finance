'use client'
// Navigation : 5 onglets en bas sur téléphone, colonne à gauche sur ordinateur (option A, validée le 4 déc.).
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Icone } from './ui'
import type { NomIcone } from './icones'

export const ONGLETS: { id: NomIcone; nom: string; href: string; sous?: [string, string][] }[] = [
  { id: 'aujourdhui', nom: 'Aujourd’hui', href: '/', sous: [['/ensemble', 'Vue d’ensemble'], ['/insights', 'Insights et recommandations']] },
  { id: 'deposer', nom: 'Déposer', href: '/deposer', sous: [['/deposer/verifier', 'À vérifier'], ['/classer', 'Classer les dépenses']] },
  { id: 'transactions', nom: 'Transactions', href: '/transactions', sous: [['/transactions/abonnements', 'Abonnements'], ['/transactions/factures', 'Factures et contrats'], ['/transactions/amazon', 'Amazon']] },
  {
    id: 'analyses', nom: 'Analyses', href: '/analyses',
    sous: [['/analyses/flux', 'Flux et résultat'], ['/analyses/reconciliation', 'Réconciliation'], ['/analyses/budget', 'Budget'], ['/analyses/plan', 'Plan de redressement'], ['/analyses/revenus', 'Revenus'], ['/analyses/tresorerie', 'Trésorerie 90 jours'], ['/analyses/chalet', 'Chalet'], ['/analyses/duplex', 'Duplex'], ['/analyses/fiscalite', 'Fiscalité']],
  },
  {
    id: 'patrimoine', nom: 'Patrimoine', href: '/patrimoine',
    sous: [['/patrimoine/simulateur', 'Simulateur'], ['/patrimoine/retraite', 'Retraite'], ['/patrimoine/renouvellement', 'Renouvellement'], ['/patrimoine/chalet', 'Garder ou vendre le chalet'], ['/patrimoine/celi', 'CELI'], ['/patrimoine/etudes', 'Études des filles'], ['/patrimoine/valeur-nette', 'Valeur nette'], ['/patrimoine/placements', 'Placements'], ['/patrimoine/dettes', 'Dettes'], ['/patrimoine/hypotheses', 'Hypothèses']],
  },
]

const REGLAGES: [string, string][] = [['/reglages/comptes', 'Comptes et biens'], ['/reglages/regles', 'Règles comptables'], ['/reglages/claude', 'Claude'], ['/reglages/detecteurs', 'Détecteurs'], ['/reglages/acces', 'Accès et MCP'], ['/reglages/parametres', 'Paramètres annuels'], ['/reglages/systeme', 'Système']]

/** Sur ordinateur, les écrans de l'onglet ouvert s'affichent juste dessous (option A). */
function SousEcrans({ path, sous }: { path: string; sous: [string, string][] }) {
  return (
    <>
      {sous.map(([href, nom]) => (
        <Link key={href} className="sub" href={href} aria-current={path === href || path.startsWith(href + '/') ? 'page' : undefined}>
          {nom}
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
          </Link>
          {path.startsWith('/reglages') && <SousEcrans path={path} sous={REGLAGES} />}
        </div>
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
