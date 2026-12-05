// Les données de l'écran « Factures et contrats » : factures et leurs paiements, consommation, lignes Bell, polices,
// comptes de taxes et évaluation foncière, reçus et garanties, registre des travaux. Et les choix faits à l'écran
// (bien d'une adresse, texte des paiements d'un fournisseur, nature des travaux), tous inscrits au journal.
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { creer, modifier, supprimer, type Qui } from '../journal'
import { aujourdhuiIso, ecart, nouvelId, plusJours } from './commun'
import { apparierPieces } from './appariement'

const NOM_BIEN = (t: BD) => new Map(t.select().from(s.bien).all().map((b) => [b.id, b.nom]))

export type LigneFacture = {
  id: string
  fournisseur: string
  fournisseurId: string
  type: string
  genre: 'service' | 'travaux'
  bien: string | null
  bienId: string | null
  aAttribuer: boolean
  date: string
  periode: string | null
  periodeDebut: string | null
  periodeFin: string | null
  consommation: number | null
  unite: string | null
  montantCents: number
  echeance: string | null
  statut: (typeof s.STATUTS_FACTURE)[number]
  paiement: { id: string; date: string } | null
  documentId: string | null
  description: string | null
  compte4: string | null
  lignes: (typeof s.factureLigne.$inferSelect)[]
}

export function factures(t: BD): LigneFacture[] {
  const biens = NOM_BIEN(t)
  const rows = t.select({ f: s.facture, fo: s.fournisseur }).from(s.facture).innerJoin(s.fournisseur, eq(s.fournisseur.id, s.facture.fournisseurId)).orderBy(desc(s.facture.date), asc(s.facture.echeance)).all()
  const lignes = t.select().from(s.factureLigne).all()
  return rows.map(({ f, fo }) => ({
    id: f.id,
    fournisseur: fo.nom,
    fournisseurId: fo.id,
    type: fo.type,
    genre: f.genre,
    bien: f.bienId ? (biens.get(f.bienId) ?? f.bienId) : f.adresseEmpreinte ? null : 'Famille',
    bienId: f.bienId,
    aAttribuer: !f.bienId && !!f.adresseEmpreinte,
    date: f.date,
    periode: f.periodeDebut && f.periodeFin ? `${f.periodeDebut}|${f.periodeFin}` : null,
    periodeDebut: f.periodeDebut,
    periodeFin: f.periodeFin,
    consommation: f.consommation,
    unite: f.unite,
    montantCents: f.montantCents,
    echeance: f.echeance,
    statut: f.statut,
    paiement: f.operationId && f.opDate ? { id: f.operationId, date: f.opDate } : null,
    documentId: f.documentId,
    description: f.description,
    compte4: f.compte4,
    lignes: lignes.filter((l) => l.factureId === f.id),
  }))
}

/** Un compteur : même fournisseur, même lieu (bien ou famille), même numéro de client. */
const cleCompteur = (f: LigneFacture) => `${f.fournisseurId}|${f.bienId ?? 'famille'}|${f.compte4 ?? ''}`

export type Conso = { cle: string; compteur: string; unite: string; periodes: { debut: string; fin: string; quantite: number; montantCents: number; avant: number | null }[]; alerte: { quantite: number; avant: number; hausse: number; excedentCents: number; parAn: number } | null }

/**
 * Consommation par compteur : chaque période comparée à la même période l'an passé (fin à 365 jours ± 20), ou à la
 * moyenne des périodes précédentes faute d'historique. Alerte au-delà de + 20 %.
 */
export function consommations(t: BD, liste = factures(t)): Conso[] {
  const par = new Map<string, LigneFacture[]>()
  for (const f of liste) if (f.consommation != null && f.unite && f.periodeFin && f.genre === 'service') par.set(cleCompteur(f), [...(par.get(cleCompteur(f)) ?? []), f])
  const res: Conso[] = []
  for (const [cle, fs] of par) {
    const tri = [...fs].sort((a, b) => a.periodeFin!.localeCompare(b.periodeFin!))
    const periodes = tri.map((f, i) => {
      const an = tri.find((g) => Math.abs(ecart(g.periodeFin!, f.periodeFin!) - 365) <= 20)
      const avant = an ? an.consommation! : i >= 2 ? tri.slice(0, i).reduce((x, g) => x + g.consommation!, 0) / i : null
      return { debut: f.periodeDebut ?? f.periodeFin!, fin: f.periodeFin!, quantite: f.consommation!, montantCents: f.montantCents, avant }
    })
    const der = periodes[periodes.length - 1]
    const nbParAn = periodes.length >= 2 ? Math.max(1, Math.round(365 / Math.max(20, ecart(periodes[0].fin, der.fin) / (periodes.length - 1)))) : 6
    const alerte =
      der.avant && der.quantite > der.avant * 1.2
        ? { quantite: der.quantite, avant: der.avant, hausse: der.quantite / der.avant - 1, excedentCents: Math.round(der.montantCents * (1 - der.avant / der.quantite)), parAn: nbParAn }
        : null
    const f0 = tri[0]
    res.push({ cle, compteur: `${f0.fournisseur}${f0.bien ? `, ${f0.bien.toLowerCase()}` : ''}${f0.compte4 ? ` ··${f0.compte4}` : ''}`, unite: f0.unite!, periodes, alerte })
  }
  return res
}

export type LignePrix = { cle: string; nom: string; fournisseur: string; points: { date: string; montantCents: number }[]; hausse: { de: number; a: number } | null }

/** Le coût de chaque ligne d'une facture unifiée (Bell) ; hausse : + 5 % et + 2 $ sur la moyenne des 3 précédentes. */
export function lignesSuivies(t: BD, liste = factures(t)): LignePrix[] {
  const par = new Map<string, LignePrix>()
  for (const f of [...liste].sort((a, b) => a.date.localeCompare(b.date)))
    for (const l of f.lignes) {
      if (l.ponctuel) continue
      const cle = `${f.fournisseurId}|${l.ligne}`
      const x = par.get(cle) ?? { cle, nom: `${l.ligne}${l.membre ? ` (${l.membre})` : ''}`, fournisseur: f.fournisseur, points: [], hausse: null }
      const deja = x.points.find((p) => p.date === f.date)
      if (deja) deja.montantCents += l.montantCents
      else x.points.push({ date: f.date, montantCents: l.montantCents })
      par.set(cle, x)
    }
  for (const x of par.values()) x.hausse = hausse(x.points)
  return [...par.values()]
}

/** + 5 % et + 2 $ par rapport à la moyenne des 3 précédents. */
export function hausse(points: { montantCents: number }[]): { de: number; a: number } | null {
  if (points.length < 2) return null
  const der = points[points.length - 1].montantCents
  const prec = points.slice(-4, -1)
  const moy = Math.round(prec.reduce((x, p) => x + p.montantCents, 0) / prec.length)
  return der > moy * 1.05 && der - moy > 200 ? { de: moy, a: der } : null
}

export type LignePolice = typeof s.police.$inferSelect & { bien: string | null; aAttribuer: boolean; precedente: number | null; hausse: number | null; bientot: boolean; prelevements: { n: number; cents: number } }

export function polices(t: BD, aujourdhui = aujourdhuiIso()): LignePolice[] {
  const biens = NOM_BIEN(t)
  const toutes = t.select().from(s.police).orderBy(desc(s.police.debut)).all()
  const sorties = t
    .select({ date: s.operation.dateOperation, cents: s.operation.montantCents, d: s.operation.descriptionMasquee })
    .from(s.operation)
    .where(and(eq(s.operation.statut, 'actif'), isNull(s.operation.groupeTransfert)))
    .all()
    .filter((o) => o.cents < 0 && o.date >= plusJours(aujourdhui, -365))
  const compactD = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '')
  return toutes.map((p) => {
    const prec = toutes.find((q) => q.id !== p.id && q.type === p.type && q.bienId === p.bienId && (q.vehicule ?? '') === (p.vehicule ?? '') && (q.debut ?? '') < (p.debut ?? ''))
    const motif = compactD(p.motifPaiement ?? p.assureur)
    const pr = motif.length >= 3 ? sorties.filter((o) => compactD(o.d).includes(motif)) : []
    const h = p.primeCents && prec?.primeCents && p.primeCents > prec.primeCents * 1.05 ? p.primeCents - prec.primeCents : null
    return {
      ...p,
      bien: p.bienId ? (biens.get(p.bienId) ?? p.bienId) : p.adresseEmpreinte ? null : p.type === 'auto' ? 'Famille' : 'Famille',
      aAttribuer: !p.bienId && !!p.adresseEmpreinte,
      precedente: prec?.primeCents ?? null,
      hausse: h,
      bientot: !!p.renouvellement && p.renouvellement >= aujourdhui && ecart(aujourdhui, p.renouvellement) <= 30 && !p.fait,
      prelevements: { n: pr.length, cents: -pr.reduce((x, o) => x + o.cents, 0) },
    }
  })
}

export type LigneTaxes = typeof s.compteTaxes.$inferSelect & {
  bien: string | null
  aAttribuer: boolean
  versements: (typeof s.versementTaxes.$inferSelect)[]
  hausse: number | null
  hausseEval: number | null
}

export function comptesDeTaxes(t: BD): LigneTaxes[] {
  const biens = NOM_BIEN(t)
  const cs = t.select().from(s.compteTaxes).orderBy(desc(s.compteTaxes.annee), asc(s.compteTaxes.type)).all()
  const vs = t.select().from(s.versementTaxes).orderBy(asc(s.versementTaxes.date)).all()
  return cs.map((c) => {
    const prec = cs.find((x) => x.id !== c.id && x.annee === c.annee - 1 && x.type === c.type && x.bienId === c.bienId)
    return {
      ...c,
      bien: c.bienId ? (biens.get(c.bienId) ?? c.bienId) : null,
      aAttribuer: !c.bienId,
      versements: vs.filter((v) => v.compteTaxesId === c.id),
      hausse: prec && c.totalCents > prec.totalCents * 1.05 ? c.totalCents / prec.totalCents - 1 : null,
      hausseEval: prec?.evalTotalCents && c.evalTotalCents && c.evalTotalCents > prec.evalTotalCents * 1.05 ? c.evalTotalCents / prec.evalTotalCents - 1 : null,
    }
  })
}

/** Rôle municipal (le plus récent) à côté de votre valeur marchande : il ne la remplace jamais. */
export function evaluationsFoncieres(t: BD) {
  const taxes = comptesDeTaxes(t).filter((c) => c.bienId && c.evalTotalCents)
  return t
    .select()
    .from(s.bien)
    .all()
    .map((b) => {
      const role = taxes.find((c) => c.bienId === b.id)
      const marche = t.select().from(s.evaluation).where(and(eq(s.evaluation.bienId, b.id), ne(s.evaluation.source, 'role_municipal'))).orderBy(desc(s.evaluation.date)).limit(1).get()
      return { bienId: b.id, bien: b.nom, role: role ? { annee: role.annee, total: role.evalTotalCents!, terrain: role.evalTerrainCents, batiment: role.evalBatimentCents } : null, marche: marche ? { cents: marche.valeurCents, date: marche.date, source: marche.source } : null }
    })
    .filter((x) => x.role || x.marche)
}

export function recus(t: BD) {
  return t.select().from(s.pieceJointe).where(eq(s.pieceJointe.type, 'recu')).orderBy(desc(s.pieceJointe.date)).all()
}

export type RegistreBien = { bienId: string | null; bien: string; lignes: (typeof s.travaux.$inferSelect)[]; reparations: number; ameliorations: number; aTrancher: number; coutFiscal: number | null }

export function registreTravaux(t: BD): RegistreBien[] {
  const biens = t.select().from(s.bien).all()
  const tous = t.select().from(s.travaux).orderBy(desc(s.travaux.date)).all()
  const groupes = [...biens.map((b) => ({ id: b.id as string | null, nom: b.nom, cout: b.coutFiscal })), { id: null, nom: 'À attribuer', cout: null }]
  return groupes
    .map((g) => {
      const lignes = tous.filter((x) => x.bienId === g.id)
      const somme = (n: string) => lignes.filter((x) => x.nature === n).reduce((a, x) => a + x.montantCents, 0)
      return { bienId: g.id, bien: g.nom, lignes, reparations: somme('reparation'), ameliorations: somme('amelioration'), aTrancher: somme('a_trancher'), coutFiscal: g.cout }
    })
    .filter((g) => g.lignes.length || g.bienId)
}

/** Les documents gardés dont la pièce n'a pas (encore) été tirée, et pourquoi. */
export function lecturesEnAttente(t: BD) {
  const lus = new Map(t.select().from(s.lecturePiece).all().map((l) => [l.documentId, l]))
  const refs = t.select().from(s.document).where(and(eq(s.document.statut, 'reference'), eq(s.document.lecteur, 'claude'))).all()
  const placements = t.select().from(s.document).where(and(eq(s.document.typeDocument, 'placement'), eq(s.document.lecteur, 'claude'))).all()
  const attente = (ds: typeof refs) => ds.filter((d) => !['lue', 'rien'].includes(lus.get(d.id)?.statut ?? ''))
  const bloque = [...lus.values()].find((l) => l.statut === 'sans_cle' || l.statut === 'plafond')
  return { pieces: attente(refs.filter((d) => d.typeDocument === 'reference')).length, positions: attente(placements).length, message: bloque?.message ?? null }
}

export function ecranFactures(t: BD, aujourdhui = aujourdhuiIso()) {
  apparierPieces(t, aujourdhui)
  const liste = factures(t)
  return {
    factures: liste,
    consommations: consommations(t, liste),
    lignes: lignesSuivies(t, liste),
    polices: polices(t, aujourdhui),
    taxes: comptesDeTaxes(t),
    evaluations: evaluationsFoncieres(t),
    recus: recus(t),
    travaux: registreTravaux(t),
    attente: lecturesEnAttente(t),
    fournisseurs: t.select().from(s.fournisseur).orderBy(asc(s.fournisseur.nom)).all(),
    biens: t.select().from(s.bien).where(eq(s.bien.actif, true)).all(),
  }
}

// Choix faits à l'écran -------------------------------------------------------------------------------------------

/**
 * Relie le lieu d'une pièce à un bien (« famille » : vos étages, aucun bien). L'empreinte de l'adresse est retenue :
 * les prochaines pièces du même lieu sont attribuées seules. Toutes les pièces en attente de ce lieu suivent.
 */
export function attribuerLieu(t: BD, empreinte: string, bienId: string | null, qui: Qui): number {
  if (bienId && !t.select().from(s.bien).where(eq(s.bien.id, bienId)).get()) throw new Error('Bien inconnu.')
  const deja = t.select().from(s.adresseBien).where(eq(s.adresseBien.empreinte, empreinte)).get()
  const v = { bienId, famille: !bienId }
  const nom = bienId ?? 'famille'
  if (deja) modifier(t, 'adresseBien', empreinte, v, qui, `Lieu relié : ${nom}`)
  else creer(t, 'adresseBien', { empreinte, ...v }, qui, `Lieu relié : ${nom}`)
  let n = 0
  for (const f of t.select().from(s.facture).where(eq(s.facture.adresseEmpreinte, empreinte)).all()) n += +(modifier(t, 'facture', f.id, { bienId, adresseEmpreinte: null }, qui, `Facture attribuée : ${nom}`) != null)
  for (const p of t.select().from(s.police).where(eq(s.police.adresseEmpreinte, empreinte)).all()) n += +(modifier(t, 'police', p.id, { bienId, adresseEmpreinte: null }, qui, `Police attribuée : ${nom}`) != null)
  for (const c of t.select().from(s.compteTaxes).where(eq(s.compteTaxes.adresseEmpreinte, empreinte)).all()) n += +(modifier(t, 'compteTaxes', c.id, { bienId, adresseEmpreinte: null }, qui, `Compte de taxes attribué : ${nom}`) != null)
  for (const x of t.select().from(s.travaux).where(eq(s.travaux.adresseEmpreinte, empreinte)).all()) n += +(modifier(t, 'travaux', x.id, { bienId, adresseEmpreinte: null }, qui, `Travaux attribués : ${nom}`) != null)
  return n
}

/** Le bien d'une seule pièce, sans adresse lue (ou pour corriger). */
export function changerBien(t: BD, genre: 'facture' | 'police' | 'compteTaxes' | 'travaux' | 'pieceJointe', id: string, bienId: string | null, qui: Qui) {
  if (bienId && !t.select().from(s.bien).where(eq(s.bien.id, bienId)).get()) throw new Error('Bien inconnu.')
  return modifier(t, genre, id, { bienId, ...(genre === 'pieceJointe' ? {} : { adresseEmpreinte: null }) }, qui, `${genre === 'facture' ? 'Facture' : genre === 'police' ? 'Police' : genre === 'compteTaxes' ? 'Compte de taxes' : genre === 'travaux' ? 'Travaux' : 'Reçu'} : bien ${bienId ?? 'famille'}`)
}

export function changerMotif(t: BD, fournisseurId: string, motif: string, qui: Qui) {
  const m = motif.trim()
  if (m.length < 3) throw new Error('Le texte des paiements doit avoir au moins 3 caractères.')
  // Les factures non payées seront appariées de nouveau avec ce texte.
  return modifier(t, 'fournisseur', fournisseurId, { motifPaiement: m }, qui, `Texte des paiements : « ${m} »`)
}

export function natureTravaux(t: BD, id: string, nature: (typeof s.NATURES_TRAVAUX)[number], note: string | null, qui: Qui) {
  if (!s.NATURES_TRAVAUX.includes(nature)) throw new Error('Nature inconnue.')
  const libelle = { reparation: 'réparation', amelioration: 'amélioration', a_trancher: 'à trancher' }[nature]
  return modifier(t, 'travaux', id, { nature, note }, qui, `Travaux : ${libelle}`)
}

export function ajouterTravaux(t: BD, v: { bienId: string; date: string; description: string; fournisseur: string | null; montantCents: number; nature: (typeof s.NATURES_TRAVAUX)[number] }, qui: Qui) {
  if (!t.select().from(s.bien).where(eq(s.bien.id, v.bienId)).get()) throw new Error('Choisissez le bien.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) throw new Error('Date au format AAAA-MM-JJ.')
  if (!v.description.trim()) throw new Error('Décrivez les travaux.')
  if (!(v.montantCents > 0)) throw new Error('Un montant positif, par exemple 8740.')
  const id = nouvelId('trav')
  creer(t, 'travaux', { id, ...v, description: v.description.trim() }, qui, `Travaux ajoutés : ${v.description.trim()}`)
  return id
}

export function retirerTravaux(t: BD, id: string, qui: Qui) {
  const x = t.select().from(s.travaux).where(eq(s.travaux.id, id)).get()
  if (!x) throw new Error('Ces travaux n’existent plus.')
  supprimer(t, 'travaux', id, qui, `Travaux retirés du registre : ${x.description}`)
}

export function policeFaite(t: BD, id: string, qui: Qui) {
  return modifier(t, 'police', id, { fait: aujourdhuiIso() }, qui, 'Renouvellement de police : c’est fait')
}

/** Ce qui est encore à relier : les pièces dont le lieu lu n'a pas de bien. Une ligne par lieu. */
export function lieuxAAttribuer(t: BD) {
  const par = new Map<string, string[]>()
  const add = (e: string | null, quoi: string) => e && par.set(e, [...(par.get(e) ?? []), quoi])
  for (const f of t.select({ e: s.facture.adresseEmpreinte, n: s.fournisseur.nom }).from(s.facture).innerJoin(s.fournisseur, eq(s.fournisseur.id, s.facture.fournisseurId)).where(isNotNull(s.facture.adresseEmpreinte)).all()) add(f.e, `facture ${f.n}`)
  for (const p of t.select().from(s.police).where(isNotNull(s.police.adresseEmpreinte)).all()) add(p.adresseEmpreinte, `police ${p.assureur}`)
  for (const c of t.select().from(s.compteTaxes).where(isNotNull(s.compteTaxes.adresseEmpreinte)).all()) add(c.adresseEmpreinte, `taxes ${c.type} ${c.annee}`)
  for (const x of t.select().from(s.travaux).where(isNotNull(s.travaux.adresseEmpreinte)).all()) add(x.adresseEmpreinte, `travaux ${x.description}`)
  return [...par].map(([empreinte, quoi]) => ({ empreinte, quoi: [...new Set(quoi)] }))
}

/** Taxes sans lieu lu ni bien (rare) : une ligne à attribuer à la main. */
export const taxesSansBien = (t: BD) => t.select().from(s.compteTaxes).where(and(isNull(s.compteTaxes.bienId), isNull(s.compteTaxes.adresseEmpreinte))).all()

export const idsDocumentsPieces = (t: BD) =>
  [...new Set([...t.select({ d: s.facture.documentId }).from(s.facture).all(), ...t.select({ d: s.police.documentId }).from(s.police).all(), ...t.select({ d: s.compteTaxes.documentId }).from(s.compteTaxes).all(), ...t.select({ d: s.pieceJointe.documentId }).from(s.pieceJointe).all()].map((x) => x.d).filter(Boolean))] as string[]

export const documentsDe = (t: BD, ids: string[]) => (ids.length ? t.select().from(s.document).where(inArray(s.document.id, ids)).all() : [])
