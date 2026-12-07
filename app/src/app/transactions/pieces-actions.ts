'use server'
// Étiquette fiscale d'une opération, posée depuis le journal.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { poserEtiquette } from '@/lib/documents/etiquettes'

export async function etiquetteAction(f: FormData) {
  const membre = await idMembreCourant()
  if (!membre) throw new Error('Membre non reconnu.')
  const garde = new URLSearchParams()
  const avant = new URLSearchParams(String(f.get('retour') ?? ''))
  for (const k of ['q', 'mois', 'compte', 'nature', 'categorie', 'bien', 'marchand', 'du', 'au', 'n', 'op']) {
    const v = avant.get(k)
    if (v) garde.set(k, v)
  }
  try {
    poserEtiquette(bd(), String(f.get('id') ?? ''), String(f.get('etiquette') ?? '') || null, f.get('marchand') ? 'marchand' : 'une', membre)
    garde.set('ok', 'Étiquette fiscale enregistrée.')
  } catch (e) {
    garde.set('erreur', e instanceof Error ? e.message : 'Échec de l’enregistrement.')
  }
  revalidatePath('/', 'layout')
  redirect(`/transactions?${garde}#op`)
}
