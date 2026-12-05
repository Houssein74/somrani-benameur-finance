'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { centsDe } from '@/lib/documents/commun'
import { enregistrerDroitsReer } from '@/lib/documents/fiscalite'

export async function droitsReerAction(f: FormData) {
  if (!(await idMembreCourant())) throw new Error('Membre non reconnu.')
  const annee = Number(f.get('annee'))
  const brut = String(f.get('montant') ?? '').trim()
  const cents = brut ? centsDe(brut) : null
  const q = new URLSearchParams({ annee: String(annee - 1) })
  if (brut && (cents == null || cents < 0)) q.set('erreur', 'Un montant positif, par exemple 12 500.')
  else {
    enregistrerDroitsReer(bd(), annee, cents)
    q.set('ok', cents == null ? 'Droits REER retirés.' : 'Droits REER enregistrés.')
  }
  revalidatePath('/analyses/fiscalite')
  redirect(`/analyses/fiscalite?${q}`)
}
