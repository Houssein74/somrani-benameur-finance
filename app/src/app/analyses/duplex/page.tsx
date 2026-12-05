import { EcranBien } from '@/components/bien'

export const dynamic = 'force-dynamic'

export default async function Duplex({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string; frais?: string; pour?: string; chercher?: string }> }) {
  return <EcranBien bienId="duplex" question="Le logement loué rapporte-t-il ?" sp={await searchParams} />
}
