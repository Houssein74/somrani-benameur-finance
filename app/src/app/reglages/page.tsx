import { Ligne, Tete } from '@/components/ui'
import { GROUPES_REGLAGES } from '@/components/sommaires'
import { compter } from '@/lib/requetes'
import { bd } from '@/lib/db'
import { aRevoir } from '@/lib/parametres-annuels'
import { etapesAFaire } from '@/lib/a-faire'
import { construireBase } from '@/lib/simulateur/base'
import { etatMiseEnRoute } from '@/lib/mise-en-route'

export const dynamic = 'force-dynamic'

/** Réglages en sept groupes (revue B5) ; chaque écran est à un toucher. */
export default function Reglages() {
  const t = bd()
  const n = compter()
  const revoir = aRevoir(t).length
  const afaire = etapesAFaire(t).filter((e) => !e.fait).length
  let miseEnRoute: string | undefined
  try {
    const { faites, total } = etatMiseEnRoute(t, construireBase(t))
    miseEnRoute = faites >= total ? 'Tout est fait' : `${faites} sur ${total} faites`
  } catch {
    miseEnRoute = undefined
  }
  const reponses: Record<string, string | undefined> = {
    '/reglages/comptes': `${n.comptes} compte${n.comptes > 1 ? 's' : ''}`,
    '/reglages/a-faire': afaire ? `${afaire} à faire` : 'Tout est fait',
    '/reglages/mise-en-route': miseEnRoute,
    '/reglages/parametres': revoir ? `${revoir} à revoir` : undefined,
  }
  return (
    <>
      <div className="topline"><span className="note">Réglages</span></div>
      <Tete titre="Réglages" />
      {GROUPES_REGLAGES.map(([groupe, lignes], i) => (
        <section key={groupe} className="groupe-sommaire" aria-labelledby={`reg-groupe-${i}`}>
          <h2 id={`reg-groupe-${i}`} className="titre-section groupe-sommaire-titre">{groupe}</h2>
          <div className="stack">
            {lignes.map(([titre, href, note]) => <Ligne key={href} href={href} titre={titre} reponse={reponses[href]} note={note} />)}
          </div>
        </section>
      ))}
    </>
  )
}
