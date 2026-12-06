// Nos immeubles (revue B5) : le chalet et le logement loué du duplex sur un seul écran, un sélecteur en haut.
// Les anciennes adresses /analyses/chalet et /analyses/duplex redirigent ici avec leurs paramètres.
import Link from 'next/link'
import { EcranBien } from '@/components/bien'

export const dynamic = 'force-dynamic'

const BIENS = [
  { id: 'chalet', nom: 'Chalet', question: 'Le chalet rapporte-t-il ?' },
  { id: 'duplex', nom: 'Logement loué', question: 'Le logement loué rapporte-t-il ?' },
] as const

type Sp = { bien?: string; ok?: string; erreur?: string; frais?: string; pour?: string; chercher?: string }

export default async function NosImmeubles({ searchParams }: { searchParams: Promise<Sp> }) {
  const sp = await searchParams
  const choisi = BIENS.find((b) => b.id === sp.bien) ?? BIENS[0]
  const selecteur = (
    <nav className="b-seg b-seg--liens" aria-label="Immeuble">
      {BIENS.map((b) => (
        <Link key={b.id} href={`/analyses/immeubles?bien=${b.id}`} aria-current={b.id === choisi.id ? 'page' : undefined}>
          {b.nom}
        </Link>
      ))}
    </nav>
  )
  return <EcranBien bienId={choisi.id} question={choisi.question} sp={sp} selecteur={selecteur} />
}
