// Dépôt depuis l'écran Déposer : un ou plusieurs fichiers, en multipart. Répond ce qui a été reçu.
import { NextResponse } from 'next/server'
import { idMembreCourant } from '@/lib/identite'
import { recevoirFormulaire, TAILLE_MAX } from '@/lib/ingestion/reception'

export async function POST(req: Request) {
  const qui = await idMembreCourant()
  if (!qui) return NextResponse.json({ erreur: 'Non identifié' }, { status: 403 })
  const taille = Number(req.headers.get('content-length') ?? 0)
  if (taille > TAILLE_MAX + 1024 * 1024) return NextResponse.json({ erreur: 'Fichier de plus de 50 Mo' }, { status: 413 })
  try {
    return NextResponse.json({ recus: await recevoirFormulaire(await req.formData(), qui, 'depot') })
  } catch (e) {
    return NextResponse.json({ erreur: (e as Error).message }, { status: 400 })
  }
}
