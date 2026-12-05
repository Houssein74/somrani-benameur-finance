// Capital et intérêts estimés, pour un prêt sans relevé qui les donne (hypothèque du chalet, prêt auto, Financeit).
// Il faut le taux du prêt et le texte de ses paiements sur le compte qui paie (Réglages › Comptes). Le solde du prêt
// part du solde connu le plus proche (relevé annuel, capture) et suit les paiements, jour par jour, au taux donné.
// Une hypothèque canadienne se compose deux fois l'an ; un prêt, chaque mois. Le résultat est marqué « estimé » :
// le relevé annuel du prêt dira le vrai partage, et un relevé qui donne la ligne de capital remplace l'estimation.
import crypto from 'node:crypto'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { attribuerBiens, defairePaiement, ventilerPaiements } from './ventilation'
import { ecartJours } from './texte'

export const REGLE_ESTIMATION = 'estimation'

const norm = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()
/** Jours de a à b (positif si b est après a). */
const jours = (a: string, b: string) => ecartJours(b, a)
const court = (texte: string) => crypto.createHash('sha256').update(texte).digest('hex').slice(0, 20)

/** Taux annuel effectif : composé deux fois l'an pour une hypothèque, chaque mois pour un prêt. */
export function tauxEffectif(type: string, tauxPct: number): number {
  const t = tauxPct / 100
  return type === 'hypotheque' ? (1 + t / 2) ** 2 - 1 : (1 + t / 12) ** 12 - 1
}

type Paiement = { id: string; date: string; cents: number }
type Ancre = { date: string; dette: number } // dette en cents, positive, en fin de journée

/**
 * La dette juste avant chaque paiement, à partir de l'ancre la plus proche en date : vers l'avant, elle croît des
 * intérêts et baisse de chaque paiement ; vers l'arrière, on défait les mêmes pas.
 */
export function dettesAvant(paiements: Paiement[], ancres: Ancre[], r: number): Map<string, number> {
  const f = (jours: number) => (1 + r) ** (jours / 365)
  const res = new Map<string, number>()
  if (!ancres.length) return res
  const ps = [...paiements].sort((a, b) => a.date.localeCompare(b.date))
  for (const p of ps) {
    const a = [...ancres].sort((x, y) => Math.abs(ecartJours(x.date, p.date)) - Math.abs(ecartJours(y.date, p.date)))[0]
    let d = a.dette
    let t = a.date
    if (a.date < p.date) {
      for (const q of ps.filter((q) => q.date > a.date && q.date <= p.date)) {
        d *= f(jours(t, q.date))
        t = q.date
        if (q.id === p.id) break
        d -= q.cents
      }
      res.set(p.id, d)
    } else {
      for (const q of ps.filter((q) => q.date >= p.date && q.date <= a.date).reverse()) {
        d = d / f(jours(q.date, t)) + q.cents
        t = q.date
        if (q.id === p.id) break
      }
      res.set(p.id, d)
    }
  }
  return res
}

/** Défait toutes les estimations : les paiements redeviennent entiers. */
export function defaireEstimations(t: BD) {
  const parents = t.select({ p: s.operation.parentId }).from(s.operation).where(eq(s.operation.regleId, REGLE_ESTIMATION)).all()
  for (const id of new Set(parents.map((x) => x.p).filter(Boolean) as string[])) defairePaiement(t, id)
}

/**
 * Refait toutes les estimations d'après les réglages des dettes. Les coupes exactes (ligne de capital du relevé du prêt)
 * passent d'abord et ne sont jamais estimées. Rend le nombre de paiements coupés par estimation.
 */
export function estimerPaiements(t: BD): number {
  defaireEstimations(t)
  ventilerPaiements(t)
  const dettes = t
    .select({ d: s.dette, c: s.compte })
    .from(s.dette)
    .innerJoin(s.compte, eq(s.compte.id, s.dette.compteId))
    .where(inArray(s.compte.type, ['hypotheque', 'pret']))
    .all()
    .filter((x) => x.d.taux != null && x.d.motifPaiement?.trim())
  let n = 0
  for (const { d, c } of dettes) {
    const motif = norm(d.motifPaiement!)
    const ops = t
      .select({ o: s.operation })
      .from(s.operation)
      .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
      .where(and(inArray(s.compte.type, ['cheques', 'marge']), eq(s.operation.statut, 'actif'), isNull(s.operation.parentId), isNull(s.operation.groupeTransfert)))
      .all()
      .map((x) => x.o)
      .filter((o) => o.montantCents < 0 && norm(o.descriptionMasquee).includes(motif) && (!d.debut || o.dateOperation >= d.debut))
    if (!ops.length) continue
    const ancres = t
      .select()
      .from(s.solde)
      .where(eq(s.solde.compteId, c.id))
      .all()
      .map((x) => ({ date: x.date, dette: -x.soldeCents }))
      .filter((x) => x.dette > 0)
    const r = tauxEffectif(c.type, d.taux!)
    const paiements = ops.map((o) => ({ id: o.id, date: o.dateOperation, cents: -o.montantCents })).sort((a, b) => a.date.localeCompare(b.date))
    const avant = dettesAvant(paiements, ancres, r)
    paiements.forEach((p, i) => {
      const dette = avant.get(p.id)
      if (dette == null) return
      // Intérêts courus depuis le paiement précédent (ou l'écart avec le suivant pour le premier).
      const n0 = i > 0 ? jours(paiements[i - 1].date, p.date) : paiements[1] ? jours(p.date, paiements[1].date) : 30
      const interets = Math.min(p.cents, Math.max(0, Math.round(dette * (1 - (1 + r) ** (-n0 / 365)))))
      couperEstime(t, ops.find((o) => o.id === p.id)!, p.cents - interets, interets, c.nom, c.bienId)
      n++
    })
  }
  attribuerBiens(t)
  return n
}

function couperEstime(t: BD, paiement: typeof s.operation.$inferSelect, capital: number, interets: number, pret: string, bienDuPret: string | null) {
  const commun = {
    compteId: paiement.compteId,
    documentId: paiement.documentId,
    dateOperation: paiement.dateOperation,
    dateInscription: paiement.dateInscription,
    prioriteSource: paiement.prioriteSource,
    confiance: 0.5,
    deposePar: paiement.deposePar,
    // Le bien du prêt (chalet, duplex) : ses intérêts entrent au compte de résultat du bien.
    bienId: paiement.bienId ?? bienDuPret,
    parentId: paiement.id,
    regleId: REGLE_ESTIMATION,
  }
  const parts = [
    { ...commun, id: court(`${paiement.id}|capital-estime`), rang: 0, montantCents: -capital, descriptionMasquee: `${paiement.descriptionMasquee} (capital estimé, ${pret})`, categorieId: 'capital', nature: 'capital' as const },
    { ...commun, id: court(`${paiement.id}|interets-estimes`), rang: 1, montantCents: -interets, descriptionMasquee: `${paiement.descriptionMasquee} (intérêts estimés, ${pret})`, categorieId: 'interets', nature: 'interets' as const },
  ].filter((x) => x.montantCents !== 0)
  t.insert(s.operation).values(parts).run()
  t.update(s.operation).set({ statut: 'ventile' }).where(eq(s.operation.id, paiement.id)).run()
}

