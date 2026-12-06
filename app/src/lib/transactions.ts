// Le journal des opérations : chercher, filtrer, corriger, séparer, exporter. Toute écriture passe par le journal.
import { and, asc, desc, eq, gte, inArray, isNull, like, lt, lte, ne, notInArray, or, sql, type SQL } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'
import { creer, modifier, type Qui } from './journal'
import { choisirCategorie, natureDe } from './ia/categoriser'

/** Une correction à la main : jamais remplacée par une règle, un marchand ou Claude. */
export const REGLE_VOUS = 'vous'
export const REGLE_SEPARE = 'separe'

export type Filtres = { q?: string; mois?: string; du?: string; au?: string; compte?: string; nature?: string; categorie?: string; bien?: string; marchand?: string }

/** Les natures de « Dépenses » au sens des règles comptables : achats et intérêts, remboursements d'achats déduits. */
export const NATURES_DEPENSES: s.Nature[] = ['depense', 'interets', 'remboursement']
/** Un revenu qui porte un bien par sa catégorie (même règle que les comptes de résultat des biens). */
const BIEN_PAR_CATEGORIE: Record<string, string> = { 'location-chalet': 'chalet', loyer: 'duplex' }

export const NATURES_LIBELLE: Record<s.Nature, string> = {
  depense: 'Dépense',
  revenu: 'Revenu',
  transfert: 'Transfert',
  remboursement: 'Remboursement',
  capital: 'Capital',
  interets: 'Intérêts',
  epargne: 'Épargne',
}

function conditions(f: Filtres): SQL[] {
  const c: SQL[] = [notInArray(s.operation.statut, ['ventile', 'remplace'])]
  if (f.mois && /^\d{4}-\d{2}$/.test(f.mois)) c.push(gte(s.operation.dateOperation, `${f.mois}-01`), lte(s.operation.dateOperation, `${f.mois}-31`))
  if (f.mois && /^\d{4}$/.test(f.mois)) c.push(gte(s.operation.dateOperation, `${f.mois}-01-01`), lte(s.operation.dateOperation, `${f.mois}-12-31`))
  // Une période de mois (du AAAA-MM au AAAA-MM inclus) : celle d'un chiffre des analyses.
  if (f.du && /^\d{4}-\d{2}$/.test(f.du)) c.push(gte(s.operation.dateOperation, `${f.du}-01`))
  if (f.au && /^\d{4}-\d{2}$/.test(f.au)) c.push(lte(s.operation.dateOperation, `${f.au}-31`))
  if (f.compte) c.push(eq(s.operation.compteId, f.compte))
  if (f.nature === 'aucune') c.push(isNull(s.operation.nature))
  else if (f.nature === 'depenses') c.push(inArray(s.operation.nature, NATURES_DEPENSES))
  else if (f.nature) c.push(eq(s.operation.nature, f.nature as s.Nature))
  if (f.categorie === 'aucune') c.push(isNull(s.operation.categorieId))
  else if (f.categorie) c.push(eq(s.operation.categorieId, f.categorie))
  // Le bien d'une opération : le sien, sinon celui de son compte (une hypothèque), sinon celui de sa catégorie (le loyer).
  if (f.bien) {
    const cats = Object.entries(BIEN_PAR_CATEGORIE).filter(([, b]) => b === f.bien).map(([c]) => c)
    c.push(
      or(
        eq(s.operation.bienId, f.bien),
        and(isNull(s.operation.bienId), eq(s.compte.bienId, f.bien)),
        cats.length ? and(isNull(s.operation.bienId), isNull(s.compte.bienId), inArray(s.operation.categorieId, cats)) : undefined,
      )!,
    )
  }
  if (f.marchand) c.push(eq(s.operation.marchandId, f.marchand))
  const q = f.q?.trim()
  if (q) {
    // Un montant (« 652,43 » ou « 652 ») cherche le montant ; sinon la description et le nom du marchand.
    const n = /^-?\d+([,.]\d{1,2})?$/.test(q) ? Math.round(Math.abs(Number(q.replace(',', '.'))) * 100) : null
    const texte = `%${q.replace(/[%_]/g, '')}%`
    c.push(
      n != null
        ? /[,.]/.test(q)
          ? sql`abs(${s.operation.montantCents}) = ${n}`
          : sql`abs(${s.operation.montantCents}) >= ${n} and abs(${s.operation.montantCents}) < ${n + 100}`
        : or(like(s.operation.descriptionMasquee, texte), like(s.marchand.nom, texte))!,
    )
  }
  return c
}

export function chercher(bd: BD, f: Filtres, limite = 400) {
  const where = and(...conditions(f))
  const rows = bd
    .select({
      o: s.operation,
      compte: s.compte.nom,
      derniers4: s.compte.derniers4,
      typeCompte: s.compte.type,
      categorie: s.categorie.nom,
      marchand: s.marchand.nom,
      bien: s.bien.nom,
      genre: s.document.genre,
    })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .leftJoin(s.categorie, eq(s.categorie.id, s.operation.categorieId))
    .leftJoin(s.marchand, eq(s.marchand.id, s.operation.marchandId))
    .leftJoin(s.bien, eq(s.bien.id, s.operation.bienId))
    .leftJoin(s.document, eq(s.document.id, s.operation.documentId))
    .where(where)
    .orderBy(desc(s.operation.dateOperation), asc(s.operation.id))
    .limit(limite)
    .all()
  const t = bd
    .select({ n: sql<number>`count(*)`, entrees: sql<number>`coalesce(sum(case when ${s.operation.montantCents} > 0 then ${s.operation.montantCents} end), 0)`, sorties: sql<number>`coalesce(sum(case when ${s.operation.montantCents} < 0 then ${s.operation.montantCents} end), 0)` })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .leftJoin(s.marchand, eq(s.marchand.id, s.operation.marchandId))
    .where(where)
    .get()!
  return { rows, n: t.n, entrees: t.entrees, sorties: t.sorties, totaux: totaux(bd, where) }
}

/**
 * Les totaux de l'en-tête, selon les règles comptables (opérations actives seulement) : les revenus, les dépenses
 * (intérêts compris, remboursements déduits), et à part ce qui n'est ni l'un ni l'autre : virements entre vos comptes,
 * paiements de carte, capital remboursé, épargne, mouvements pas encore classés.
 */
export type Totaux = { revenus: number; depenses: number; autres: { entrees: number; sorties: number; n: number } }
function totaux(bd: BD, where: SQL | undefined): Totaux {
  const r = bd
    .select({ nature: s.operation.nature, positif: sql<number>`${s.operation.montantCents} > 0`, cents: sql<number>`coalesce(sum(${s.operation.montantCents}), 0)`, n: sql<number>`count(*)` })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .leftJoin(s.marchand, eq(s.marchand.id, s.operation.marchandId))
    .where(and(where, eq(s.operation.statut, 'actif')))
    .groupBy(s.operation.nature, sql`2`)
    .all()
  const res: Totaux = { revenus: 0, depenses: 0, autres: { entrees: 0, sorties: 0, n: 0 } }
  for (const x of r) {
    if (x.nature === 'revenu') res.revenus += x.cents
    else if (x.nature && NATURES_DEPENSES.includes(x.nature)) res.depenses -= x.cents
    else {
      if (x.positif) res.autres.entrees += x.cents
      else res.autres.sorties -= x.cents
      res.autres.n += x.n
    }
  }
  return res
}

/** D'où vient la ligne : relevé, export, capture, ou estimation de l'app. */
export function source(genre: string | null | undefined, regleId: string | null): string {
  if (regleId === 'estimation') return 'estimé'
  if (regleId === REGLE_SEPARE) return 'séparé'
  if (!genre) return 'fait par l’app'
  if (genre === 'image') return 'capture'
  if (genre === 'csv' || genre === 'xlsx' || genre === 'xls') return 'export'
  return 'relevé'
}

export type LigneJournal = ReturnType<typeof chercher>['rows'][number]

export function moisConnus(bd: BD): string[] {
  return bd
    .select({ m: sql<string>`distinct substr(${s.operation.dateOperation}, 1, 7)` })
    .from(s.operation)
    .orderBy(desc(sql`substr(${s.operation.dateOperation}, 1, 7)`))
    .all()
    .map((r) => r.m)
}

export function uneOperation(bd: BD, id: string) {
  return bd
    .select({ o: s.operation, compte: s.compte.nom, derniers4: s.compte.derniers4, typeCompte: s.compte.type, categorie: s.categorie.nom, marchand: s.marchand, document: s.document })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .leftJoin(s.categorie, eq(s.categorie.id, s.operation.categorieId))
    .leftJoin(s.marchand, eq(s.marchand.id, s.operation.marchandId))
    .leftJoin(s.document, eq(s.document.id, s.operation.documentId))
    .where(eq(s.operation.id, id))
    .get()
}

/** Les autres opérations du même marchand, du même sens, qui ne viennent pas d'une correction à la main. */
function semblablesDe(bd: BD, o: typeof s.operation.$inferSelect) {
  if (!o.marchandId) return []
  return bd
    .select({ id: s.operation.id, cents: s.operation.montantCents })
    .from(s.operation)
    .where(
      and(
        eq(s.operation.marchandId, o.marchandId),
        ne(s.operation.id, o.id),
        eq(s.operation.statut, 'actif'),
        isNull(s.operation.groupeTransfert),
        o.montantCents < 0 ? lt(s.operation.montantCents, 0) : gte(s.operation.montantCents, 0),
        or(isNull(s.operation.regleId), ne(s.operation.regleId, REGLE_VOUS)),
      ),
    )
    .all()
}
export const nbSemblables = (bd: BD, o: typeof s.operation.$inferSelect) => semblablesDe(bd, o).length

export type Portee = 'une' | 'semblables' | 'regle'

/**
 * Corrige la catégorie (et le bien) d'une opération. « semblables » : aussi les autres opérations du même marchand ;
 * « regle » : et les futures, en donnant la catégorie au marchand (sa règle).
 */
export function corriger(bd: BD, v: { id: string; categorieId: string | null; bienId: string | null; portee: Portee }, qui: Qui): number {
  const o = bd.select().from(s.operation).where(eq(s.operation.id, v.id)).get()
  if (!o) throw new Error('Opération introuvable.')
  const cat = v.categorieId ? bd.select().from(s.categorie).where(eq(s.categorie.id, v.categorieId)).get() : null
  if (v.categorieId && !cat) throw new Error('Catégorie inconnue.')
  if (v.bienId && !bd.select().from(s.bien).where(eq(s.bien.id, v.bienId)).get()) throw new Error('Bien inconnu.')
  const pour = (cents: number) =>
    cat ? { categorieId: cat.id, nature: natureDe(cents, cat.nature) } : { categorieId: null, nature: (cents < 0 ? 'depense' : 'remboursement') as s.Nature }
  const nom = (o.descriptionMasquee ?? '').slice(0, 40)
  let n = 0
  if (v.portee === 'regle' && o.marchandId && (!cat || cat.nature === 'depense' || cat.nature === 'interets')) {
    n += choisirCategorie(bd, o.marchandId, cat?.id ?? null, qui)
  } else if (v.portee !== 'une') {
    for (const x of semblablesDe(bd, o)) {
      if (modifier(bd, 'operation', x.id, { ...pour(x.cents), regleId: REGLE_VOUS }, qui, `${nom} (semblable) : ${cat?.nom ?? 'sans catégorie'}`) != null) n++
    }
  }
  if (modifier(bd, 'operation', o.id, { ...pour(o.montantCents), regleId: REGLE_VOUS, bienId: v.bienId }, qui, `${nom} : ${cat?.nom ?? 'sans catégorie'}`) != null) n++
  return n
}

/** « C'est un transfert » : un mouvement entre vos comptes, ni revenu ni dépense. */
export function marquerTransfert(bd: BD, id: string, qui: Qui) {
  const o = bd.select().from(s.operation).where(eq(s.operation.id, id)).get()
  if (!o) throw new Error('Opération introuvable.')
  return modifier(bd, 'operation', id, { categorieId: 'virement', nature: 'transfert', regleId: REGLE_VOUS }, qui, `${(o.descriptionMasquee ?? '').slice(0, 40)} : transfert`)
}

/**
 * Sépare un achat en parts (par exemple épicerie et pharmacie au même passage en caisse). L'original reste, marqué
 * « ventilé », et ne compte plus ; ses parts comptent à sa place. La somme des parts doit être exactement le montant.
 */
export function separer(bd: BD, id: string, parts: { montantCents: number; categorieId: string }[], qui: Qui) {
  const o = bd.select().from(s.operation).where(eq(s.operation.id, id)).get()
  if (!o) throw new Error('Opération introuvable.')
  if (o.statut !== 'actif') throw new Error('Seule une opération active se sépare.')
  if (parts.length < 2) throw new Error('Il faut au moins deux parts.')
  const signe = o.montantCents < 0 ? -1 : 1
  const total = parts.reduce((x, p) => x + p.montantCents, 0)
  if (total !== Math.abs(o.montantCents)) throw new Error(`Les parts font ${(total / 100).toFixed(2)} $ au lieu de ${(Math.abs(o.montantCents) / 100).toFixed(2)} $.`)
  const cats = new Map(bd.select().from(s.categorie).where(inArray(s.categorie.id, parts.map((p) => p.categorieId))).all().map((c) => [c.id, c]))
  bd.transaction((tx) => {
    const t = tx as unknown as BD
    parts.forEach((p, i) => {
      const cat = cats.get(p.categorieId)
      if (!cat) throw new Error('Catégorie inconnue.')
      const cents = signe * p.montantCents
      const { id: _id, empreinte: _e, ...base } = o
      creer(
        t,
        'operation',
        { ...base, id: `${o.id}-part${i + 1}`, montantCents: cents, categorieId: cat.id, nature: natureDe(cents, cat.nature), regleId: REGLE_SEPARE, parentId: o.id, statut: 'actif', groupeTransfert: null },
        qui,
        `Part ${i + 1} : ${cat.nom}`,
      )
    })
    modifier(t, 'operation', o.id, { statut: 'ventile' }, qui, `${(o.descriptionMasquee ?? '').slice(0, 40)} : séparée en ${parts.length}`)
  })
}

/** Un marchand mois par mois (dépense nette), sur les 12 derniers mois où il apparaît. */
export function marchandParMois(bd: BD, marchandId: string) {
  const m = bd.select().from(s.marchand).where(eq(s.marchand.id, marchandId)).get()
  if (!m) return null
  const rows = bd
    .select({ mois: sql<string>`substr(${s.operation.dateOperation}, 1, 7)`, cents: sql<number>`-sum(${s.operation.montantCents})` })
    .from(s.operation)
    .where(and(eq(s.operation.marchandId, marchandId), eq(s.operation.statut, 'actif'), isNull(s.operation.groupeTransfert)))
    .groupBy(sql`1`)
    .orderBy(sql`1`)
    .all()
  if (!rows.length) return { marchand: m, mois: [], total: 0 }
  // Les 12 mois qui finissent au dernier mois connu, trous compris.
  const fin = rows[rows.length - 1].mois
  const mois: { mois: string; cents: number }[] = []
  for (let i = 11; i >= 0; i--) {
    const d = new Date(`${fin}-01T12:00:00Z`)
    d.setUTCMonth(d.getUTCMonth() - i)
    const k = d.toISOString().slice(0, 7)
    mois.push({ mois: k, cents: rows.find((r) => r.mois === k)?.cents ?? 0 })
  }
  return { marchand: m, mois, total: mois.reduce((x, r) => x + r.cents, 0) }
}

export const champ = (v: string | number | null | undefined) => {
  const t = v == null ? '' : String(v)
  return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}

/** Export pour Excel : CSV en UTF-8 avec BOM, séparé par des points-virgules, montants à virgule (format fr-CA). */
export function exporterCsv(bd: BD, f: Filtres): string {
  const { rows } = chercher(bd, f, 100_000)
  const tete = ['Date', 'Compte', 'Description', 'Marchand', 'Catégorie', 'Nature', 'Bien', 'Montant']
  const lignes = rows.map((r) =>
    [
      r.o.dateOperation,
      `${r.compte}${r.derniers4 ? ` ··${r.derniers4}` : ''}`,
      r.o.descriptionMasquee,
      r.marchand,
      r.categorie,
      r.o.nature ? NATURES_LIBELLE[r.o.nature] : '',
      r.bien,
      (r.o.montantCents / 100).toFixed(2).replace('.', ','),
    ]
      .map(champ)
      .join(';'),
  )
  return '﻿' + [tete.join(';'), ...lignes].join('\r\n') + '\r\n'
}
