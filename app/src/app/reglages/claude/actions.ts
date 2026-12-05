'use server'
// Réglages › Claude : la clé (essayée avant d'être gardée), le modèle, le plafond mensuel, et la relecture
// des documents gardés. La clé n'est jamais renvoyée à l'écran.
import Anthropic from '@anthropic-ai/sdk'
import { and, eq, inArray } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import * as s from '@/lib/db/schema'
import { cleValide, effacerCle, enregistrerCle, lireCle } from '@/lib/ia/cle'
import { choisirModele, choisirPlafond, MODELES, modele, type Modele } from '@/lib/ia/reglages'
import { idMembreCourant } from '@/lib/identite'
import { reveiller } from '@/lib/ingestion/file'

const ICI = '/reglages/claude'

function retour(o: { ok?: string; erreur?: string }): never {
  revalidatePath('/', 'layout')
  redirect(`${ICI}?${new URLSearchParams(o as Record<string, string>)}`)
}

async function membre() {
  if (!(await idMembreCourant())) throw new Error('Membre non reconnu.')
}

/** Remet dans la file les PDF et images gardés sans être lus. Renvoie leur nombre. */
function relancerGardes(): number {
  const b = bd()
  const docs = b.select({ id: s.document.id }).from(s.document).where(and(eq(s.document.statut, 'non_lu'), inArray(s.document.genre, ['pdf', 'image']))).all()
  const quand = new Date().toISOString()
  b.transaction((tx) => {
    for (const d of docs) {
      tx.update(s.document).set({ statut: 'recu', raison: null }).where(eq(s.document.id, d.id)).run()
      tx.insert(s.tache).values({ type: 'lire_document', documentId: d.id, creeLe: quand }).run()
    }
  })
  if (docs.length) reveiller()
  return docs.length
}

export async function enregistrerCleAction(f: FormData) {
  await membre()
  const cle = String(f.get('cle') ?? '').trim()
  if (!cleValide(cle)) retour({ erreur: 'Ce n’est pas une clé de l’API Claude : elle commence par « sk-ant- ». Copiez-la en entier depuis la console Anthropic.' })
  try {
    // Essai gratuit : lire la fiche du modèle choisi. Aucun document n'est envoyé.
    await new Anthropic({ apiKey: cle, maxRetries: 1 }).models.retrieve(modele(bd()))
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) retour({ erreur: 'Anthropic refuse cette clé. Vérifiez qu’elle est active dans la console Anthropic.' })
    if (e instanceof Anthropic.APIConnectionError) retour({ erreur: 'Impossible de joindre Anthropic depuis le serveur. Vérifiez sa connexion à Internet, puis réessayez.' })
    retour({ erreur: 'L’essai de la clé a échoué. Réessayez dans un moment.' })
  }
  enregistrerCle(cle)
  const n = relancerGardes()
  retour({ ok: `Clé enregistrée et essayée.${n ? ` ${n} document(s) gardé(s) partent en lecture.` : ''}` })
}

export async function effacerCleAction() {
  await membre()
  effacerCle()
  retour({ ok: 'Clé effacée. Les nouveaux documents seront gardés sans être lus.' })
}

export async function reglerAction(f: FormData) {
  await membre()
  const m = String(f.get('modele') ?? '')
  const p = Number(String(f.get('plafond') ?? '').replace(',', '.').replace(/[\s$]/g, ''))
  if (!(m in MODELES)) retour({ erreur: 'Modèle inconnu.' })
  if (!Number.isFinite(p) || p < 0 || p > 500) retour({ erreur: 'Plafond : un montant entre 0 et 500 $ US par mois.' })
  choisirModele(bd(), m as Modele)
  choisirPlafond(bd(), Math.round(p * 100) / 100)
  retour({ ok: 'Réglages enregistrés.' })
}

export async function lireGardesAction() {
  await membre()
  if (!lireCle()) retour({ erreur: 'Ajoutez d’abord la clé.' })
  const n = relancerGardes()
  retour({ ok: n ? `${n} document(s) gardé(s) partent en lecture.` : 'Aucun document gardé à lire.' })
}
