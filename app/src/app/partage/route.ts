// Cible du partage Android (Partager › Boussole) : les fichiers arrivent ici, puis on ouvre Déposer.
import { NextResponse } from 'next/server'
import { idMembreCourant } from '@/lib/identite'
import { recevoirFormulaire } from '@/lib/ingestion/reception'

export async function POST(req: Request) {
  const qui = await idMembreCourant()
  if (!qui) return new NextResponse('Non identifié', { status: 403 })
  let n = 0
  try {
    n = (await recevoirFormulaire(await req.formData(), qui, 'partage')).filter((r) => r.id).length
  } catch {
    n = 0
  }
  return NextResponse.redirect(new URL(`/deposer?partage=${n}`, req.url), 303)
}
