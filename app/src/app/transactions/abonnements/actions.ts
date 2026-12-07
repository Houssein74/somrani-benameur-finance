'use server'
// Abonnements : votre décision sur chaque service (actif, à annuler, à bloquer, annulé), ou l'ajouter à la main.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { decider, GENRES, rangerPrelevement, STATUT_LIBELLE, type Genre, type Statut } from '@/lib/abonnements'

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

/** Range un prélèvement : abonnement, frais fixe, frais du chalet ou du duplex, assurance de prêt. */
export async function rangerAction(f: FormData) {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  const marchandId = String(f.get('marchand') ?? '')
  const genre = String(f.get('genre') ?? '') as Genre
  let ok = ''
  try {
    if (!(genre in GENRES)) throw new Error('Choix inconnu.')
    rangerPrelevement(bd(), marchandId, genre, id)
    ok = genre === 'abonnement' ? 'Remis dans les abonnements.' : genre === 'frais_fixe' ? 'Rangé dans les frais fixes : il ne compte plus dans les abonnements.' : `Rangé : « ${GENRES[genre]} », et ajouté aux frais de ce bien.`
  } catch (e) {
    revalidatePath('/', 'layout')
    redirect(`/transactions/abonnements?erreur=${encodeURIComponent(e instanceof Error ? e.message : 'Échec.')}`)
  }
  revalidatePath('/', 'layout')
  redirect(`/transactions/abonnements?ok=${encodeURIComponent(ok)}#a-${marchandId}`)
}
