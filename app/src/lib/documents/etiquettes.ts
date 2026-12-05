// Étiquettes fiscales : posées à la main dans le journal (une opération, ou toutes celles d'un marchand), ou sur un
// article Amazon. Le locatif (chalet, part louée du duplex) ne passe pas par elles : il suit le bien de l'opération.
// L'app ne remplit aucun formulaire et ne donne pas d'avis fiscal : elle rassemble les chiffres et les pièces.
import { and, eq, inArray } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { creer, inscrire, modifier, type Qui } from '../journal'

export const ETIQUETTES_FISCALES: { id: string; nom: string; formulaire: string; note: string }[] = [
  { id: 'fisc-interets-placement', nom: 'Intérêts déductibles (emprunt pour placer)', formulaire: 'Annexe 4 · TP-1 ligne 260', note: 'Seulement les intérêts d’un emprunt fait pour gagner un revenu de placement.' },
  { id: 'fisc-don', nom: 'Don de bienfaisance', formulaire: 'Annexe 9 · TP-1 ligne 395', note: 'Avec le reçu officiel de l’organisme.' },
  { id: 'fisc-medical', nom: 'Frais médicaux', formulaire: 'Ligne 33099 · TP-1 ligne 381', note: 'Ceux qui ne sont pas remboursés par une assurance.' },
  { id: 'fisc-scolarite', nom: 'Frais de scolarité', formulaire: 'T2202 · relevé 8', note: 'Le feuillet de l’établissement fait foi.' },
]

export function semerEtiquettes(bd: BD) {
  bd.insert(s.etiquette).values(ETIQUETTES_FISCALES.map((e) => ({ id: e.id, nom: e.nom, fiscale: true }))).onConflictDoNothing().run()
}

const CLE_MARCHANDS = 'fiscal.marchands'

/** Les marchands dont toutes les opérations portent une étiquette : { marchandId: etiquetteId }. */
export function reglesMarchands(t: BD): Record<string, string> {
  return (t.select().from(s.parametre).where(eq(s.parametre.cle, CLE_MARCHANDS)).get()?.valeur as Record<string, string> | undefined) ?? {}
}

export function etiquettesDe(t: BD, opId: string): { id: string; nom: string; parMarchand: boolean }[] {
  const op = t.select().from(s.operation).where(eq(s.operation.id, opId)).get()
  const directes = t.select({ id: s.etiquette.id, nom: s.etiquette.nom }).from(s.operationEtiquette).innerJoin(s.etiquette, eq(s.etiquette.id, s.operationEtiquette.etiquetteId)).where(eq(s.operationEtiquette.operationId, opId)).all()
  const r = reglesMarchands(t)
  const parM = op?.marchandId && r[op.marchandId] ? t.select().from(s.etiquette).where(eq(s.etiquette.id, r[op.marchandId])).get() : undefined
  return [...directes.map((e) => ({ ...e, parMarchand: false })), ...(parM && !directes.some((d) => d.id === parM.id) ? [{ id: parM.id, nom: parM.nom, parMarchand: true }] : [])]
}

/**
 * Pose (ou retire, etiquetteId null) l'étiquette fiscale d'une opération. « marchand » : aussi toutes les opérations
 * passées et futures du même marchand.
 */
export function poserEtiquette(t: BD, opId: string, etiquetteId: string | null, portee: 'une' | 'marchand', qui: Qui) {
  const op = t.select().from(s.operation).where(eq(s.operation.id, opId)).get()
  if (!op) throw new Error('Opération introuvable.')
  if (etiquetteId && !t.select().from(s.etiquette).where(and(eq(s.etiquette.id, etiquetteId), eq(s.etiquette.fiscale, true))).get()) throw new Error('Étiquette inconnue.')
  const fiscales = t.select({ id: s.etiquette.id }).from(s.etiquette).where(eq(s.etiquette.fiscale, true)).all().map((e) => e.id)
  t.transaction((tx) => {
    const b = tx as unknown as BD
    if (fiscales.length) b.delete(s.operationEtiquette).where(and(eq(s.operationEtiquette.operationId, opId), inArray(s.operationEtiquette.etiquetteId, fiscales))).run()
    if (etiquetteId) b.insert(s.operationEtiquette).values({ operationId: opId, etiquetteId }).onConflictDoNothing().run()
    if (portee === 'marchand' && op.marchandId) {
      const r = { ...reglesMarchands(b) }
      if (etiquetteId) r[op.marchandId] = etiquetteId
      else delete r[op.marchandId]
      const deja = b.select().from(s.parametre).where(eq(s.parametre.cle, CLE_MARCHANDS)).get()
      if (deja) modifier(b, 'parametre', CLE_MARCHANDS, { valeur: r }, qui, `Étiquette fiscale du marchand ${etiquetteId ? 'posée' : 'retirée'}`)
      else creer(b, 'parametre', { cle: CLE_MARCHANDS, valeur: r }, qui, 'Étiquette fiscale du marchand posée')
    }
    inscrire(b, { qui, action: 'etiqueter', entite: 'operation', entiteId: opId, avant: null, apres: { etiquetteId, portee }, resume: `${op.descriptionMasquee.slice(0, 40)} : ${etiquetteId ? `étiquette « ${ETIQUETTES_FISCALES.find((e) => e.id === etiquetteId)?.nom ?? etiquetteId} »` : 'étiquette retirée'}` })
  })
}

/** Les opérations (actives) qui portent une étiquette fiscale entre deux dates : directes, par marchand, par article. */
export function operationsEtiquetees(t: BD, de: string, a: string) {
  const fiscales = new Map(t.select().from(s.etiquette).where(eq(s.etiquette.fiscale, true)).all().map((e) => [e.id, e.nom]))
  const res = new Map<string, { opId: string; etiquetteId: string; cents: number }>()
  const ops = t
    .select({ id: s.operation.id, date: s.operation.dateOperation, cents: s.operation.montantCents, marchandId: s.operation.marchandId, statut: s.operation.statut })
    .from(s.operation)
    .where(and(inArray(s.operation.statut, ['actif', 'ventile'])))
    .all()
    .filter((o) => o.date >= de && o.date <= a)
  const parId = new Map(ops.map((o) => [o.id, o]))
  for (const x of t.select().from(s.operationEtiquette).all()) {
    const o = parId.get(x.operationId)
    if (o && o.statut === 'actif' && fiscales.has(x.etiquetteId)) res.set(`${o.id}|${x.etiquetteId}`, { opId: o.id, etiquetteId: x.etiquetteId, cents: o.cents })
  }
  const r = reglesMarchands(t)
  for (const o of ops) if (o.statut === 'actif' && o.marchandId && r[o.marchandId] && ![...res.values()].some((x) => x.opId === o.id)) res.set(`${o.id}|${r[o.marchandId]}`, { opId: o.id, etiquetteId: r[o.marchandId], cents: o.cents })
  // Un article Amazon étiqueté : son prix, taxes comprises, sur l'opération de son expédition.
  for (const art of t.select().from(s.achatArticle).all()) {
    if (!art.etiquetteId || !art.operationId || !parId.has(art.operationId) || !fiscales.has(art.etiquetteId)) continue
    const k = `${art.operationId}|${art.etiquetteId}|${art.id}`
    res.set(k, { opId: art.operationId, etiquetteId: art.etiquetteId, cents: -(art.prixCents + art.taxesCents) })
  }
  return { liste: [...res.values()], noms: fiscales }
}

