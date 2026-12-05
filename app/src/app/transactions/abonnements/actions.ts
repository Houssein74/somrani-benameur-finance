'use server'
// Abonnements : votre décision sur chaque service (actif, à annuler, à bloquer, annulé), ou l'ajouter à la main.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { decider, STATUT_LIBELLE, type Statut } from '@/lib/abonnements'

export async function deciderAction(f: FormData) {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  const marchandId = String(f.get('marchand') ?? '')
  const statut = String(f.get('statut') ?? 'actif') as Statut
  const depuis = String(f.get('depuis') ?? '')
  let ok = ''
  try {
    if (!(statut in STATUT_LIBELLE)) throw new Error('Statut inconnu.')
    decider(bd(), { marchandId, statut, note: String(f.get('note') ?? ''), aLaMain: f.get('aLaMain') === '1' }, id)
    ok = statut === 'actif' ? 'Enregistré.' : `Enregistré : « ${STATUT_LIBELLE[statut]} ». Un prochain prélèvement sera signalé.`
  } catch (e) {
    revalidatePath('/', 'layout')
    redirect(`${depuis || '/transactions/abonnements'}?erreur=${encodeURIComponent(e instanceof Error ? e.message : 'Échec.')}`)
  }
  revalidatePath('/', 'layout')
  redirect(depuis === '/transactions' ? `/transactions?ok=${encodeURIComponent(ok)}` : `/transactions/abonnements?ok=${encodeURIComponent(ok)}#a-${marchandId}`)
}
