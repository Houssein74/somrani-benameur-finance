'use server'
// Décisions prises dans Déposer et À vérifier. Chaque changement de donnée passe par le journal.
import crypto from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { bd } from '@/lib/db'
import * as s from '@/lib/db/schema'
import { idMembreCourant } from '@/lib/identite'
import { creer, modifier } from '@/lib/journal'
import { reveiller } from '@/lib/ingestion/file'
import { publier, relire, resoudreCas, retirer } from '@/lib/ingestion/pipeline'
import { lirePositionsDe } from '@/lib/documents/pieces'

async function qui() {
  const id = await idMembreCourant()
  if (!id) throw new Error('Non identifié')
  return id
}

const champ = (f: FormData, k: string) => String(f.get(k) ?? '')
// La pastille « À vérifier » du menu vit dans la mise en page commune : on la recalcule à chaque décision.
const retour = (ici: string, r: { ok?: string; erreur?: string }) => {
  revalidatePath('/', 'layout')
  redirect(`${ici}?${new URLSearchParams(r as Record<string, string>)}`)
}

function cas(id: string) {
  const c = bd().select().from(s.aVerifier).where(and(eq(s.aVerifier.id, id), isNull(s.aVerifier.resoluLe))).get()
  if (!c) throw new Error('Ce cas est déjà réglé.')
  return c
}

/** Compte inconnu : on crée le compte, puis on republie le document. */
export async function creerCompteDepuisCas(f: FormData) {
  const moi = await qui()
  const ici = champ(f, 'ici') || '/deposer/verifier'
  const v = z
    .object({ cas: z.string(), institution: z.string().min(1), nom: z.string().min(1), type: z.enum(s.TYPES_COMPTE), titulaire: z.string(), derniers4: z.string().regex(/^(\d{4})?$/) })
    .safeParse(Object.fromEntries(['cas', 'institution', 'nom', 'type', 'titulaire', 'derniers4'].map((k) => [k, champ(f, k)])))
  if (!v.success) retour(ici, { erreur: 'Vérifiez les champs du compte.' })
  const d = v.data!
  const c = cas(d.cas)
  const id = crypto.randomUUID()
  // Sans numéro visible (placement lu sur une capture) : le compte est reconnu ensuite par son institution et son type.
  creer(bd(), 'compte', { id, institution: d.institution, nom: d.nom, type: d.type, titulaire: d.titulaire || null, derniers4: d.derniers4 || null }, moi, `Compte ${d.institution} ${d.nom}${d.derniers4 ? ` ··${d.derniers4}` : ''} ajouté depuis un dépôt`)
  resoudreCas(bd(), c.id, `compte ${id}`, moi)
  const r = c.documentId ? publier(bd(), c.documentId, moi, d.derniers4 ? {} : { compteId: id }) : null
  if (r?.publie && c.documentId) await lirePositionsDe(bd(), c.documentId)
  retour(ici, { ok: r?.publie ? `Compte ajouté, document publié : ${r.nouvelles} opération(s).` : 'Compte ajouté.' })
}

/** Compte inconnu : c'est un compte déjà saisi ; on lui donne ces 4 chiffres, puis on republie. */
export async function associerCompteDepuisCas(f: FormData) {
  const moi = await qui()
  const ici = champ(f, 'ici') || '/deposer/verifier'
  const c = cas(champ(f, 'cas'))
  const compteId = champ(f, 'compteId')
  const derniers4 = (c.donnees as { derniers4?: string } | null)?.derniers4
  if (!compteId) retour(ici, { erreur: 'Choisissez un compte.' })
  // Sans numéro visible (placement lu sur une page ou une capture) : ce document va à ce compte, sans le renommer.
  if (derniers4) modifier(bd(), 'compte', compteId, { derniers4 }, moi, `Compte associé aux relevés ··${derniers4}`)
  resoudreCas(bd(), c.id, `compte ${compteId}`, moi)
  const r = c.documentId ? publier(bd(), c.documentId, moi, derniers4 ? {} : { compteId }) : null
  if (r?.publie && c.documentId) await lirePositionsDe(bd(), c.documentId)
  retour(ici, { ok: r?.publie ? `Document publié : ${r.nouvelles} opération(s).` : 'Compte associé.' })
}

export async function publierMalgreEcart(f: FormData) {
  const moi = await qui()
  const ici = champ(f, 'ici') || '/deposer/verifier'
  const c = cas(champ(f, 'cas'))
  if (!c.documentId) retour(ici, { erreur: 'Aucun document.' })
  const r = publier(bd(), c.documentId!, moi, { malgreEcart: true })
  resoudreCas(bd(), c.id, 'publie malgre ecart', moi)
  retour(ici, { ok: r.publie ? `Publié malgré l’écart : ${r.nouvelles} opération(s).` : 'Le document attend encore une décision.' })
}

export async function relireDocument(f: FormData) {
  const moi = await qui()
  const id = champ(f, 'documentId')
  relire(bd(), id, moi)
  reveiller()
  retour(champ(f, 'ici') || `/deposer/${id}`, { ok: 'Le document est remis en lecture.' })
}

export async function retirerDocument(f: FormData) {
  const moi = await qui()
  const id = champ(f, 'documentId')
  const d = bd().select().from(s.document).where(eq(s.document.id, id)).get()
  if (!d) retour('/deposer', { erreur: 'Document introuvable.' })
  if (d!.statut === 'publie') {
    const n = retirer(bd(), id, moi)
    retour(champ(f, 'ici') || `/deposer/${id}`, { ok: `Document retiré : ${n} opération(s) enlevée(s). « Annuler » dans Réglages › Système le remet.` })
  }
  bd().update(s.document).set({ statut: 'retire' }).where(eq(s.document.id, id)).run()
  bd().update(s.aVerifier).set({ resoluLe: new Date().toISOString(), resolution: 'retire', resoluPar: moi }).where(and(eq(s.aVerifier.documentId, id), isNull(s.aVerifier.resoluLe))).run()
  retour(champ(f, 'ici') || `/deposer/${id}`, { ok: 'Document mis de côté : il ne compte pas.' })
}
