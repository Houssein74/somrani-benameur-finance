// La coquille commune des écrans de questions du patrimoine : base construite, sinon un écran vide utile.
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Retour, Tete, Vide } from '@/components/ui'
import { bd } from '@/lib/db'
import { construireBase, type BaseConstruite } from '@/lib/simulateur/base'
import { preReglages, type Leviers } from '@/lib/simulateur/scenarios'

export function EcranQuestion({ titre, contexte, children }: { titre: string; contexte: ReactNode; children: (b: BaseConstruite, depart: Leviers) => ReactNode }) {
  const b = construireBase(bd())
  if (!b)
    return (
      <>
        <Retour href="/patrimoine" libelle="Patrimoine" />
        <Vide titre="Rien à projeter encore" texte="Ces écrans partent de vos 12 derniers mois de relevés." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  return (
    <>
      <Retour href="/patrimoine" libelle="Patrimoine" />
      <Tete titre={titre} contexte={contexte} />
      {b.manques.length > 0 && (
        <div className="b-card" style={{ marginBottom: 16, borderLeft: '3px solid var(--watch)' }}>
          <p className="corps" style={{ margin: 0 }}>{b.manques.length} hypothèse{b.manques.length > 1 ? 's' : ''} manque{b.manques.length > 1 ? 'nt' : ''} pour une projection honnête. <Link href="/patrimoine/hypotheses">Les compléter</Link></p>
        </div>
      )}
      {children(b, preReglages(b)[0].p)}
    </>
  )
}
