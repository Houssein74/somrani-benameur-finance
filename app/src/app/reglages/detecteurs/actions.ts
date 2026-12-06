'use server'
// Réglages › Détecteurs : poids et seuil de chaque détecteur, affichage d'Aujourd'hui, webhook Home Assistant.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { enregistrerReglages, regler, aujourdhui } from '@/lib/aujourdhui/moteur'
import { IDS_DETECTEURS, type IdDetecteur } from '@/lib/aujourdhui/types'
import { enregistrerWebhook, envoyer } from '@/lib/rappels/webhook'

async function qui(): Promise<string> {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  return id
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'Échec de l’enregistrement.')
function retour(o: { ok?: string; erreur?: string }, ancre = ''): never {
  const q = new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][])
  revalidatePath('/', 'layout')
  redirect(`/reglages/detecteurs${q.size ? `?${q}` : ''}${ancre}`)
}
const nombre = (v: FormDataEntryValue | null, min: number, max: number) => {
  const n = Number(String(v ?? '').replace(',', '.'))
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`Entrez un nombre entre ${String(min).replace('.', ',')} et ${String(max).replace('.', ',')}.`)
  return n
}

export async function reglerDetecteurAction(f: FormData) {
  const m = await qui()
  const id = String(f.get('detecteur') ?? '') as IdDetecteur
  if (!IDS_DETECTEURS.includes(id)) retour({ erreur: 'Détecteur inconnu.' })
  try {
    if (f.get('defaut')) regler(bd(), id, { poids: 1, multiplicateurSeuil: 1, actif: true, note: null }, m)
    else regler(bd(), id, { poids: nombre(f.get('poids'), 0, 2), multiplicateurSeuil: nombre(f.get('seuil'), 0.25, 10), actif: f.get('actif') === 'on', note: `réglé à la main` }, m)
  } catch (e) {
    retour({ erreur: message(e) }, '#detecteurs')
  }
  retour({ ok: 'Détecteur réglé.' }, '#detecteurs')
}

export async function reglagesAffichageAction(f: FormData) {
  const m = await qui()
  try {
    enregistrerReglages(bd(), { scoreMin: nombre(f.get('scoreMin'), 0, 1), max: Math.round(nombre(f.get('max'), 1, 10)), notifUrgence: nombre(f.get('notifUrgence'), 0, 2), redaction: f.get('redaction') === 'on' }, m)
  } catch (e) {
    retour({ erreur: message(e) }, '#affichage')
  }
  retour({ ok: 'Affichage enregistré.' }, '#affichage')
}

export async function webhookAction(f: FormData) {
  await qui()
  try {
    const url = String(f.get('url') ?? '').trim()
    enregistrerWebhook(f.get('effacer') ? null : url || null)
  } catch (e) {
    retour({ erreur: message(e) }, '#notifications')
  }
  retour({ ok: f.get('effacer') ? 'Adresse effacée.' : 'Adresse enregistrée. Essayez-la avec « Envoyer un essai ».' }, '#notifications')
}

export async function essaiWebhookAction() {
  await qui()
  const n = aujourdhui(bd()).affiches.length
  const r = await envoyer({ titre: 'Boussole', message: `Boussole : essai de notification (${n} élément${n > 1 ? 's' : ''} aujourd’hui)`, nombre: n, urgents: 0 })
  retour(r.ok ? { ok: 'Essai envoyé : la notification devrait arriver sur vos téléphones.' } : { erreur: `L’essai n’est pas passé : ${r.raison}` }, '#notifications')
}
