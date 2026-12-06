'use server'
// Enregistre ce que le lien « Ce que l'on sait déjà » propose. Tout passe par le journal.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { appliquerPreRemplir, lirePreRemplir } from '@/lib/pre-remplir'

export async function preRemplirAction(f: FormData) {
  const qui = await idMembreCourant()
  const d = String(f.get('d') ?? '')
  let n = 0
  try {
    if (!qui) throw new Error('Membre non reconnu.')
    n = appliquerPreRemplir(bd(), lirePreRemplir(d), qui)
  } catch (e) {
    redirect(`/reglages/pre-remplir?${new URLSearchParams({ d, erreur: e instanceof Error ? e.message : 'Échec de l’enregistrement.' })}`)
  }
  revalidatePath('/', 'layout')
  redirect(`/reglages/pre-remplir?${new URLSearchParams({ ok: `C’est fait : ${n} élément${n > 1 ? 's' : ''} enregistré${n > 1 ? 's' : ''}. Le simulateur, les budgets et Aujourd’hui en tiennent déjà compte.` })}`)
}
