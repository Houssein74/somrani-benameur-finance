import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

/** Ancienne adresse : la question « renouvellement » s'ouvre maintenant dans le simulateur (une seule porte). */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const q = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === 'string' && k !== 'question' ? [[k, v]] : [])))
  q.set('question', 'renouvellement')
  redirect(`/patrimoine/simulateur?${q}`)
}
