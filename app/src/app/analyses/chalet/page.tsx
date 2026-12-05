import { EcranBien } from '@/components/bien'

export const dynamic = 'force-dynamic'

export default async function Chalet({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string; frais?: string; pour?: string; chercher?: string }> }) {
  return <EcranBien bienId="chalet" question="Le chalet rapporte-t-il ?" sp={await searchParams} />
}
