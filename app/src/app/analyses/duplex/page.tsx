import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

/** Ancienne adresse : le duplex s'ouvre maintenant dans « Nos immeubles », avec les mêmes paramètres. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const q = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === 'string' && k !== 'bien' ? [[k, v]] : [])))
  q.set('bien', 'duplex')
  redirect(`/analyses/immeubles?${q}`)
}
