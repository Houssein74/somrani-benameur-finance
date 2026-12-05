'use server'
// Factures et contrats : relier un lieu à un bien, corriger le texte des paiements d'un fournisseur, trancher des
// travaux, lire les documents gardés. Tout passe par le journal.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { centsDe } from '@/lib/documents/commun'
import { ajouterTravaux, attribuerLieu, changerBien, changerMotif, natureTravaux, policeFaite, retirerTravaux } from '@/lib/documents/factures'
import { relirePieces } from '@/lib/documents/pieces'
import { NATURES_TRAVAUX } from '@/lib/db/schema'

async function qui(): Promise<string> {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  return id
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'Échec de l’enregistrement.')

function retour(o: { ok?: string; erreur?: string }, ancre = '', page = '/transactions/factures'): never {
  revalidatePath('/', 'layout')
  const q = new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][])
  redirect(`${page}?${q}${ancre}`)
}

const bienDe = (f: FormData) => {
  const v = String(f.get('bien') ?? '')
  return v === 'famille' || !v ? null : v
}

export async function lieuAction(f: FormData) {
  const m = await qui()
  let n = 0
  try {
    n = attribuerLieu(bd(), String(f.get('empreinte') ?? ''), bienDe(f), m)
  } catch (e) {
    retour({ erreur: message(e) })
  }
  retour({ ok: `Lieu relié : ${n} pièce${n > 1 ? 's' : ''} attribuée${n > 1 ? 's' : ''}. Les prochaines du même lieu le seront seules.` })
}

const GENRES = ['facture', 'police', 'compteTaxes', 'travaux', 'pieceJointe'] as const

export async function bienAction(f: FormData) {
  const m = await qui()
  const genre = String(f.get('genre') ?? '') as (typeof GENRES)[number]
  const id = String(f.get('id') ?? '')
  try {
    if (!GENRES.includes(genre)) throw new Error('Pièce inconnue.')
    changerBien(bd(), genre, id, bienDe(f), m)
  } catch (e) {
    retour({ erreur: message(e) })
  }
  retour({ ok: 'Bien enregistré.' }, `#${id}`)
}

export async function motifAction(f: FormData) {
  const m = await qui()
  try {
    changerMotif(bd(), String(f.get('fournisseur') ?? ''), String(f.get('motif') ?? ''), m)
  } catch (e) {
    retour({ erreur: message(e) })
  }
  retour({ ok: 'Texte des paiements enregistré : les factures sans paiement sont cherchées de nouveau.' })
}

export async function natureAction(f: FormData) {
  const m = await qui()
  const id = String(f.get('id') ?? '')
  try {
    natureTravaux(bd(), id, String(f.get('nature') ?? '') as (typeof NATURES_TRAVAUX)[number], String(f.get('note') ?? '').trim() || null, m)
  } catch (e) {
    retour({ erreur: message(e) }, '#travaux')
  }
  retour({ ok: 'Travaux enregistrés.' }, '#travaux')
}

export async function ajouterTravauxAction(f: FormData) {
  const m = await qui()
  try {
    ajouterTravaux(
      bd(),
      {
        bienId: String(f.get('bien') ?? ''),
        date: String(f.get('date') ?? ''),
        description: String(f.get('description') ?? ''),
        fournisseur: String(f.get('fournisseur') ?? '').trim() || null,
        montantCents: centsDe(f.get('montant')) ?? 0,
        nature: (String(f.get('nature') ?? 'a_trancher') as (typeof NATURES_TRAVAUX)[number]) || 'a_trancher',
      },
      m,
    )
  } catch (e) {
    retour({ erreur: message(e) }, '#travaux')
  }
  retour({ ok: 'Travaux ajoutés au registre.' }, '#travaux')
}

export async function retirerTravauxAction(f: FormData) {
  const m = await qui()
  try {
    retirerTravaux(bd(), String(f.get('id') ?? ''), m)
  } catch (e) {
    retour({ erreur: message(e) }, '#travaux')
  }
  retour({ ok: 'Retiré du registre (annulable dans Réglages › Système).' }, '#travaux')
}

export async function policeFaiteAction(f: FormData) {
  const m = await qui()
  try {
    policeFaite(bd(), String(f.get('id') ?? ''), m)
  } catch (e) {
    retour({ erreur: message(e) }, '#polices')
  }
  retour({ ok: 'Renouvellement noté comme fait.' }, '#polices')
}

export async function lireGardesAction(f: FormData) {
  await qui()
  const quoi = String(f.get('quoi') ?? 'pieces') === 'positions' ? 'positions' : 'pieces'
  const page = quoi === 'positions' ? '/patrimoine/placements' : '/transactions/factures'
  let r: Awaited<ReturnType<typeof relirePieces>> | null = null
  try {
    r = await relirePieces(bd(), quoi)
  } catch (e) {
    retour({ erreur: message(e) }, '', page)
  }
  if (r!.message && !r!.lus) retour({ erreur: r!.message }, '', page)
  retour({ ok: `${r!.lus} document${r!.lus > 1 ? 's' : ''} lu${r!.lus > 1 ? 's' : ''}${r!.restants ? `, ${r!.restants} restant${r!.restants > 1 ? 's' : ''}${r!.message ? ` (${r!.message})` : ''}` : ''}.` }, '', page)
}
