// Appariement des pièces à leurs paiements. Une pièce n'est jamais une dépense : c'est son paiement qui compte, une fois.
//
// - Facture : le paiement vise le même fournisseur (texte de ses paiements), au montant égal ou à un montant
//   d'arrangement connu, entre la date de la facture et 10 jours après l'échéance. Sans paiement 3 jours après
//   l'échéance : « en retard ».
// - Versement de taxes : même organisme (ou « taxes »), montant égal, de 20 jours avant à 10 jours après sa date.
// - Reçu : montant au cent, 0 à 5 jours d'écart, le marchand départage.
// - Amazon : un débit par expédition (montant au cent, 0 à 7 jours après l'expédition), sinon la commande entière ;
//   un remboursement, de 3 jours avant à 10 jours après sa date.
// Les liens sont retrouvés par l'empreinte de l'opération quand une reprise du rejeu recrée les opérations.
// Idempotent : appelé à chaque lecture des écrans et des sources d'Aujourd'hui.
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core'
import type { BD } from '../db'
import * as s from '../db/schema'
import { aujourdhuiIso, compact, contient, ecart, plusJours } from './commun'

type Op = { id: string; compteId: string; date: string; cents: number; description: string; marchand: string | null; statut: string }

function operations(t: BD): Op[] {
  return t
    .select({ id: s.operation.id, compteId: s.operation.compteId, date: s.operation.dateOperation, cents: s.operation.montantCents, description: s.operation.descriptionMasquee, marchand: s.marchand.nom, statut: s.operation.statut })
    .from(s.operation)
    .leftJoin(s.marchand, eq(s.marchand.id, s.operation.marchandId))
    .where(inArray(s.operation.statut, ['actif', 'ventile']))
    .all()
}

/** Les noms (côté code) des colonnes d'un lien : l'id de l'opération et son empreinte (voir schema-documents). */
type Lien = { id: string; c: string; d: string; m: string; x: string }
const LIEN_OP: Lien = { id: 'operationId', c: 'opCompteId', d: 'opDate', m: 'opMontantCents', x: 'opDescription' }
const LIEN_REMB: Lien = { id: 'remboursementId', c: 'remboursementCompteId', d: 'remboursementDate', m: 'remboursementMontantCents', x: 'remboursementDescription' }
type Table = SQLiteTable & Record<string, SQLiteColumn>
const col = (table: Table, k: string) => table[k] as SQLiteColumn

function lier(t: BD, table: Table, id: string, lien: Lien, op: Op | null) {
  t.update(table)
    .set({ [lien.id]: op?.id ?? null, [lien.c]: op?.compteId ?? null, [lien.d]: op?.date ?? null, [lien.m]: op?.cents ?? null, [lien.x]: op?.description ?? null } as never)
    .where(eq(col(table, 'id'), id))
    .run()
}

const LIENS: { table: Table; lien: Lien }[] = [
  { table: s.facture as unknown as Table, lien: LIEN_OP },
  { table: s.versementTaxes as unknown as Table, lien: LIEN_OP },
  { table: s.achatArticle as unknown as Table, lien: LIEN_OP },
  { table: s.achatArticle as unknown as Table, lien: LIEN_REMB },
  { table: s.travaux as unknown as Table, lien: LIEN_OP },
  { table: s.pieceJointe as unknown as Table, lien: LIEN_OP },
]

/** Un lien vers une opération disparue (reprise du rejeu) est retrouvé par l'empreinte, sinon défait. */
export function relier(t: BD, ops: Op[] = operations(t)) {
  const parId = new Map(ops.map((o) => [o.id, o]))
  const parEmpreinte = new Map(ops.filter((o) => o.statut === 'actif' || o.statut === 'ventile').map((o) => [`${o.compteId}|${o.date}|${o.cents}|${o.description}`, o]))
  for (const { table, lien } of LIENS) {
    const rows = t
      .select({ id: col(table, 'id'), op: col(table, lien.id), c: col(table, lien.c), d: col(table, lien.d), m: col(table, lien.m), x: col(table, lien.x) })
      .from(table)
      .where(isNotNull(col(table, lien.id)))
      .all() as { id: string; op: string; c: string; d: string; m: number; x: string }[]
    for (const r of rows) {
      if (parId.has(r.op)) continue
      lier(t, table, r.id, lien, parEmpreinte.get(`${r.c}|${r.d}|${r.m}|${r.x}`) ?? null)
    }
  }
}

/** Le meilleur candidat : écart de dates le plus petit, puis le texte qui ressemble le plus. */
function choisir(cands: Op[], date: string, nom?: string | null): Op | null {
  if (!cands.length) return null
  return [...cands].sort((a, b) => Math.abs(ecart(date, a.date)) - Math.abs(ecart(date, b.date)) || +contient(b.description, nom) - +contient(a.description, nom))[0]
}

export function apparierPieces(t: BD, aujourdhui = aujourdhuiIso()) {
  t.transaction((tx) => {
    const b = tx as unknown as BD
    const ops = operations(b)
    relier(b, ops)
    const sorties = ops.filter((o) => o.cents < 0 && o.statut === 'actif')
    const pris = new Set<string>()
    for (const { table, lien } of LIENS) for (const r of b.select({ op: col(table, lien.id) }).from(table).where(isNotNull(col(table, lien.id))).all() as { op: string }[]) pris.add(r.op)
    apparierFactures(b, sorties, pris, aujourdhui)
    apparierTaxes(b, sorties, pris, aujourdhui)
    apparierRecus(b, sorties, pris)
    apparierAmazon(b, ops, pris)
    // Une facture de travaux payée : son registre suit le même paiement.
    for (const tr of b.select().from(s.travaux).where(isNotNull(s.travaux.factureId)).all()) {
      if (tr.operationId) continue
      const f = b.select().from(s.facture).where(eq(s.facture.id, tr.factureId!)).get()
      const op = f?.operationId ? ops.find((o) => o.id === f.operationId) : undefined
      if (op) lier(b, LIENS[4].table, tr.id, LIEN_OP, op)
    }
  })
}

function apparierFactures(t: BD, sorties: Op[], pris: Set<string>, aujourdhui: string) {
  const fournisseurs = new Map(t.select().from(s.fournisseur).all().map((f) => [f.id, f]))
  const factures = t.select().from(s.facture).all()
  // Montants d'arrangement : un fournisseur payé au moins deux fois du même montant (versements égaux d'Hydro-Québec).
  const arrangement = new Map<string, Set<number>>()
  for (const [id, f] of fournisseurs) {
    const montants = sorties.filter((o) => contient(o.description, f.motifPaiement) || contient(o.marchand, f.motifPaiement)).map((o) => -o.cents)
    const compte = new Map<number, number>()
    for (const m of montants) compte.set(m, (compte.get(m) ?? 0) + 1)
    arrangement.set(id, new Set([...compte].filter(([, n]) => n >= 2).map(([m]) => m)))
  }
  for (const f of [...factures].sort((a, b) => a.date.localeCompare(b.date))) {
    let opId = f.operationId
    if (!opId && f.montantCents > 0) {
      const fo = fournisseurs.get(f.fournisseurId)
      const fin = plusJours(f.echeance ?? plusJours(f.date, 30), 10)
      const debut = f.statut === 'a_venir' && f.echeance ? plusJours(f.echeance, -20) : f.date
      const cands = sorties.filter(
        (o) =>
          !pris.has(o.id) &&
          o.date >= debut &&
          o.date <= fin &&
          (contient(o.description, fo?.motifPaiement) || contient(o.marchand, fo?.motifPaiement) || contient(o.description, fo?.nom)) &&
          (-o.cents === f.montantCents || arrangement.get(f.fournisseurId)?.has(-o.cents)),
      )
      const exacts = cands.filter((o) => -o.cents === f.montantCents)
      const op = choisir(exacts.length ? exacts : cands, f.echeance ?? f.date, fo?.nom)
      if (op) {
        pris.add(op.id)
        lier(t, LIENS[0].table, f.id, LIEN_OP, op)
        opId = op.id
      }
    }
    const statut = f.montantCents <= 0 ? 'creditee' : opId ? 'payee' : f.echeance && f.echeance > aujourdhui ? (f.statut === 'a_venir' ? 'a_venir' : 'a_payer') : f.echeance && ecart(f.echeance, aujourdhui) > 3 ? 'en_retard' : 'a_payer'
    if (statut !== f.statut) t.update(s.facture).set({ statut }).where(eq(s.facture.id, f.id)).run()
  }
}

function apparierTaxes(t: BD, sorties: Op[], pris: Set<string>, aujourdhui: string) {
  const comptes = new Map(t.select().from(s.compteTaxes).all().map((c) => [c.id, c]))
  for (const v of t.select().from(s.versementTaxes).all().sort((a, b) => a.date.localeCompare(b.date))) {
    const c = comptes.get(v.compteTaxesId)
    let opId = v.operationId
    if (!opId) {
      const cands = sorties.filter(
        (o) =>
          !pris.has(o.id) &&
          -o.cents === v.montantCents &&
          o.date >= plusJours(v.date, -20) &&
          o.date <= plusJours(v.date, 10) &&
          (contient(o.description, c?.motifPaiement) || contient(o.description, c?.organisme) || /tax|munic|ville|scolaire|css/i.test(o.description)),
      )
      const op = choisir(cands, v.date, c?.organisme)
      if (op) {
        pris.add(op.id)
        lier(t, LIENS[1].table, v.id, LIEN_OP, op)
        opId = op.id
      }
    }
    const statut = opId ? 'payee' : v.date > aujourdhui ? 'a_venir' : ecart(v.date, aujourdhui) > 3 ? 'en_retard' : 'a_payer'
    if (statut !== v.statut) t.update(s.versementTaxes).set({ statut }).where(eq(s.versementTaxes.id, v.id)).run()
  }
}

function apparierRecus(t: BD, sorties: Op[], pris: Set<string>) {
  for (const r of t.select().from(s.pieceJointe).where(eq(s.pieceJointe.type, 'recu')).all()) {
    if (r.operationId || !r.date || !r.montantCents) continue
    const cands = sorties.filter((o) => !pris.has(o.id) && -o.cents === r.montantCents && Math.abs(ecart(r.date!, o.date)) <= 5)
    const op = choisir(cands, r.date, r.marchand)
    if (op) {
      pris.add(op.id)
      lier(t, LIENS[5].table, r.id, LIEN_OP, op)
    }
  }
}

const AMAZON = /amazon|amzn/i

function apparierAmazon(t: BD, ops: Op[], pris: Set<string>) {
  const debits = ops.filter((o) => o.cents < 0 && AMAZON.test(`${o.description} ${o.marchand ?? ''}`) && !pris.has(o.id))
  const credits = ops.filter((o) => o.cents > 0 && o.statut === 'actif' && AMAZON.test(`${o.description} ${o.marchand ?? ''}`) && !pris.has(o.id))
  for (const d of t.select().from(s.achatDetail).all()) {
    const arts = t.select().from(s.achatArticle).where(eq(s.achatArticle.detailId, d.id)).all()
    const sans = arts.filter((a) => !a.operationId)
    if (sans.length) {
      // Par expédition d'abord : Amazon débite chaque envoi à part.
      const parExp = new Map<string, typeof sans>()
      for (const a of sans) parExp.set(a.expedition ?? d.date, [...(parExp.get(a.expedition ?? d.date) ?? []), a])
      const lierGroupe = (groupe: typeof sans, date: string) => {
        const total = groupe.reduce((x, a) => x + a.prixCents + a.taxesCents, 0)
        const op = choisir(debits.filter((o) => !pris.has(o.id) && -o.cents === total && ecart(date, o.date) >= -1 && ecart(date, o.date) <= 7), date)
        if (!op) return false
        pris.add(op.id)
        for (const a of groupe) lier(t, LIENS[2].table, a.id, LIEN_OP, op)
        return true
      }
      let tous = true
      for (const [date, groupe] of parExp) if (!lierGroupe(groupe, date)) tous = false
      // Une seule opération pour toute la commande (expéditions groupées, carte-cadeau absente) : essai sur l'ensemble.
      if (!tous) {
        const restants = t.select().from(s.achatArticle).where(and(eq(s.achatArticle.detailId, d.id))).all().filter((a) => !a.operationId)
        if (restants.length) lierGroupe(restants, restants.map((a) => a.expedition ?? d.date).sort()[0])
      }
    }
    for (const a of t.select().from(s.achatArticle).where(eq(s.achatArticle.detailId, d.id)).all()) {
      if (a.remboursementId || !a.rembourseCents || !a.rembourseLe) continue
      const op = choisir(credits.filter((o) => !pris.has(o.id) && o.cents === a.rembourseCents && ecart(a.rembourseLe!, o.date) >= -3 && ecart(a.rembourseLe!, o.date) <= 10), a.rembourseLe)
      if (op) {
        pris.add(op.id)
        lier(t, LIENS[3].table, a.id, LIEN_REMB, op)
      }
    }
  }
}

/** Les pièces attachées à une opération : pour le journal (Transactions). */
export function piecesDeLOperation(t: BD, opId: string) {
  const ids = [opId, ...t.select({ p: s.operation.parentId }).from(s.operation).where(eq(s.operation.id, opId)).all().map((x) => x.p).filter(Boolean)] as string[]
  const factures = t
    .select({ f: s.facture, fournisseur: s.fournisseur.nom })
    .from(s.facture)
    .innerJoin(s.fournisseur, eq(s.fournisseur.id, s.facture.fournisseurId))
    .where(inArray(s.facture.operationId, ids))
    .all()
  const taxes = t
    .select({ v: s.versementTaxes, c: s.compteTaxes })
    .from(s.versementTaxes)
    .innerJoin(s.compteTaxes, eq(s.compteTaxes.id, s.versementTaxes.compteTaxesId))
    .where(inArray(s.versementTaxes.operationId, ids))
    .all()
  const articles = t
    .select({ a: s.achatArticle, commande: s.achatDetail.commande, detailId: s.achatDetail.id })
    .from(s.achatArticle)
    .innerJoin(s.achatDetail, eq(s.achatDetail.id, s.achatArticle.detailId))
    .where(inArray(s.achatArticle.operationId, ids))
    .all()
  const recus = t.select().from(s.pieceJointe).where(inArray(s.pieceJointe.operationId, ids)).all()
  const trav = t.select().from(s.travaux).where(inArray(s.travaux.operationId, ids)).all()
  return { factures, taxes, articles, recus, travaux: trav }
}

export const motifCompact = compact
