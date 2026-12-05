// Capital et intérêts d'un paiement de prêt, quand le relevé du prêt les donne.
// Le compte chèques montre « VERS. PRET HYP. −1 000,00 » ; le relevé de l'hypothèque montre, le même jour,
// « VARIATION DE CAPITAL +600,00 ». Le paiement se coupe alors en deux : 600,00 $ de capital (un transfert vers
// la dette, apparié avec la ligne de l'hypothèque) et 400,00 $ d'intérêts (une dépense). Exact, rien d'estimé.
// Le paiement d'origine reste en base au statut « ventile » ; ses deux parts le remplacent dans tous les calculs.
import crypto from 'node:crypto'
import { and, between, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { ajouterJours, ecartJours } from './texte'

/** Un paiement de prêt vu du compte qui paie. */
export const PAIEMENT_PRET = /PRET HYP|VERS\. PRET|HYPOTH|MORTGAGE|PMT PRET|PAIEMENT PRET/i

const court = (texte: string) => crypto.createHash('sha256').update(texte).digest('hex').slice(0, 20)
export const REGLE_VENTILATION = 'ventilation'

export function ventilerPaiements(t: BD): number {
  // Les lignes de capital des prêts pas encore rattachées à un paiement.
  const capitaux = t
    .select({ op: s.operation, institution: s.compte.institution })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .where(and(inArray(s.compte.type, ['hypotheque', 'pret']), eq(s.operation.statut, 'actif'), eq(s.operation.categorieId, 'capital'), isNull(s.operation.groupeTransfert)))
    .all()
    .filter((x) => x.op.montantCents > 0)
  if (!capitaux.length) return 0

  // Regroupés par jour et par institution : deux hypothèques payées le même jour se départagent par la taille.
  const parJour = new Map<string, typeof capitaux>()
  for (const c of capitaux) {
    const k = `${c.op.dateOperation}|${c.institution}`
    parJour.set(k, [...(parJour.get(k) ?? []), c])
  }
  const regularite = regularites(t)
  let n = 0
  for (const groupe of parJour.values()) {
    const { dateOperation } = groupe[0].op
    // Les parts d'un paiement déjà coupé ont un parentId : elles ne sont jamais recoupées.
    const paiements = t
      .select({ op: s.operation, institution: s.compte.institution })
      .from(s.operation)
      .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
      .where(
        and(
          inArray(s.compte.type, ['cheques', 'marge']),
          eq(s.operation.statut, 'actif'),
          isNull(s.operation.groupeTransfert),
          isNull(s.operation.parentId),
          between(s.operation.dateOperation, ajouterJours(dateOperation, -3), ajouterJours(dateOperation, 3)),
        ),
      )
      .all()
      .filter((p) => p.op.montantCents < 0 && PAIEMENT_PRET.test(p.op.descriptionMasquee) && p.institution === groupe[0].institution)
    // Le plus proche en date d'abord. Le même jour, un autre prêt peut être payé du même compte (l'hypothèque du chalet,
    // sans relevé) : on garde les paiements dont le montant revient d'habitude avec une ligne de capital, puis les plus
    // gros paiements vont avec les plus gros capitaux.
    const proches = paiements.sort((a, b) => Math.abs(ecartJours(a.op.dateOperation, dateOperation)) - Math.abs(ecartJours(b.op.dateOperation, dateOperation)))
    const jour = proches
      .filter((p) => p.op.dateOperation === proches[0]?.op.dateOperation)
      .sort((a, b) => (regularite.get(cle(b.op)) ?? 0) - (regularite.get(cle(a.op)) ?? 0) || a.op.montantCents - b.op.montantCents)
      .slice(0, groupe.length)
      .sort((a, b) => a.op.montantCents - b.op.montantCents)
    const caps = [...groupe].sort((a, b) => b.op.montantCents - a.op.montantCents)
    caps.forEach((c, i) => {
      const p = jour[i]
      if (!p || -p.op.montantCents < c.op.montantCents) return
      couper(t, p.op, c.op)
      n++
    })
  }
  return n
}

/**
 * Les parts d'un paiement de prêt portent le bien du prêt (chalet, duplex) : le capital par la ligne du relevé du prêt
 * à laquelle il est apparié, les intérêts par leur part sœur. Refait après chaque coupe et quand un compte change de bien.
 */
export function attribuerBiens(t: BD) {
  t.run(sql`update operation set bien_id = coalesce((select c.bien_id from operation o2 join compte c on c.id = o2.compte_id where o2.groupe_transfert = operation.groupe_transfert and o2.id <> operation.id and c.type in ('hypotheque', 'pret')), bien_id) where regle_id = ${REGLE_VENTILATION} and groupe_transfert is not null`)
  t.run(sql`update operation set bien_id = coalesce((select o2.bien_id from operation o2 where o2.parent_id = operation.parent_id and o2.id <> operation.id and o2.groupe_transfert is not null), bien_id) where regle_id = ${REGLE_VENTILATION} and groupe_transfert is null and parent_id is not null`)
}

const cle = (o: { compteId: string; montantCents: number }) => `${o.compteId}|${o.montantCents}`

/**
 * Pour chaque montant de paiement de prêt d'un compte, la part de ses occurrences qui tombent à 3 jours d'une ligne de
 * capital de la même banque. Un paiement d'hypothèque Tout-En-Un revient toujours avec la sienne (1) ; celui d'un prêt
 * sans relevé ne la croise que par hasard (proche de 0).
 */
function regularites(t: BD): Map<string, number> {
  const lignes = t
    .select({ date: s.operation.dateOperation, institution: s.compte.institution })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .where(and(inArray(s.compte.type, ['hypotheque', 'pret']), eq(s.operation.categorieId, 'capital'), inArray(s.operation.statut, ['actif'])))
    .all()
  const paiements = t
    .select({ op: s.operation, institution: s.compte.institution })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .where(and(inArray(s.compte.type, ['cheques', 'marge']), inArray(s.operation.statut, ['actif', 'ventile']), isNull(s.operation.parentId)))
    .all()
    .filter((p) => p.op.montantCents < 0 && PAIEMENT_PRET.test(p.op.descriptionMasquee))
  const compte = new Map<string, { avec: number; total: number }>()
  for (const p of paiements) {
    const k = cle(p.op)
    const c = compte.get(k) ?? { avec: 0, total: 0 }
    c.total++
    if (lignes.some((l) => l.institution === p.institution && Math.abs(ecartJours(l.date, p.op.dateOperation)) <= 3)) c.avec++
    compte.set(k, c)
  }
  return new Map([...compte].map(([k, c]) => [k, c.avec / c.total]))
}

function couper(t: BD, paiement: typeof s.operation.$inferSelect, capital: typeof s.operation.$inferSelect) {
  const groupe = crypto.randomUUID()
  const interets = paiement.montantCents + capital.montantCents // négatif : la part qui n'a pas réduit la dette
  const commun = {
    compteId: paiement.compteId,
    documentId: paiement.documentId,
    dateOperation: paiement.dateOperation,
    dateInscription: paiement.dateInscription,
    prioriteSource: paiement.prioriteSource,
    confiance: paiement.confiance,
    deposePar: paiement.deposePar,
    bienId: paiement.bienId,
    parentId: paiement.id,
    regleId: REGLE_VENTILATION,
  }
  t.insert(s.operation)
    .values([
      { ...commun, id: court(`${paiement.id}|capital`), rang: 0, montantCents: -capital.montantCents, descriptionMasquee: `${paiement.descriptionMasquee} (capital)`, categorieId: 'capital', nature: 'capital', groupeTransfert: groupe },
      ...(interets < 0 ? [{ ...commun, id: court(`${paiement.id}|interets`), rang: 1, montantCents: interets, descriptionMasquee: `${paiement.descriptionMasquee} (intérêts)`, categorieId: 'interets', nature: 'interets' as const }] : []),
    ])
    .run()
  t.update(s.operation).set({ statut: 'ventile' }).where(eq(s.operation.id, paiement.id)).run()
  t.update(s.operation).set({ groupeTransfert: groupe, nature: 'capital' }).where(eq(s.operation.id, capital.id)).run()
}

/** Défait la coupe d'un paiement : ses deux parts disparaissent, il redevient entier, la ligne de capital redevient libre. */
export function defairePaiement(t: BD, paiementId: string) {
  // Coupe exacte ou estimée (« estimation », voir estimation.ts).
  const regles = [REGLE_VENTILATION, 'estimation']
  const parts = t.select().from(s.operation).where(and(eq(s.operation.parentId, paiementId), inArray(s.operation.regleId, regles))).all()
  for (const p of parts) if (p.groupeTransfert) t.update(s.operation).set({ groupeTransfert: null }).where(and(eq(s.operation.groupeTransfert, p.groupeTransfert), eq(s.operation.categorieId, 'capital'))).run()
  t.delete(s.operation).where(and(eq(s.operation.parentId, paiementId), inArray(s.operation.regleId, regles))).run()
  t.update(s.operation).set({ statut: 'actif' }).where(and(eq(s.operation.id, paiementId), eq(s.operation.statut, 'ventile'))).run()
}

/** Une opération groupée qui part (relevé retiré) : si elle faisait partie d'une coupe, le paiement redevient entier. */
export function defaireVentilation(t: BD, groupeTransfert: string) {
  const parts = t.select().from(s.operation).where(and(eq(s.operation.groupeTransfert, groupeTransfert), eq(s.operation.regleId, REGLE_VENTILATION))).all()
  for (const p of parts) if (p.parentId) defairePaiement(t, p.parentId)
}
