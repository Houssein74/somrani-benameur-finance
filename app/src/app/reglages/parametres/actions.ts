'use server'
// Corriger un paramètre annuel (plafond CELI, REER, SCEE, seuil de la PSV). Par le journal.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { enregistrerParametre } from '@/lib/parametres-annuels'

export async function parametreAction(f: FormData) {
  const qui = await idMembreCourant()
  const n = (k: string) => Number(String(f.get(k) ?? '').replace(/[\s  $%]/g, '').replace(',', '.'))
  try {
    if (!qui) throw new Error('Membre non reconnu.')
    enregistrerParametre(bd(), String(f.get('cle') ?? ''), { valeur: n('valeur'), an: n('an'), source: String(f.get('source') ?? ''), verifieLe: String(f.get('verifieLe') ?? '') }, qui)
  } catch (e) {
    redirect(`/reglages/parametres?${new URLSearchParams({ erreur: e instanceof Error ? e.message : 'Échec.' })}`)
  }
  revalidatePath('/', 'layout')
  redirect(`/reglages/parametres?${new URLSearchParams({ ok: 'Paramètre enregistré.' })}`)
}
