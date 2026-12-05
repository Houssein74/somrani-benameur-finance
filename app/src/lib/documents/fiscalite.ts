// Fiscalité : tout ce qui sert à la déclaration d'une année civile, regroupé, avec ses pièces. L'app ne remplit aucun
// formulaire et ne donne pas d'avis fiscal ; elle rassemble les chiffres et les pièces pour vous ou votre fiscaliste.
//
// Locatif : une opération appartient à un bien par elle-même, son compte ou sa catégorie (comme le compte de résultat).
// Seuls les montants payés comptent (les frais « déclarés » du chalet n'ont pas de pièce) ; le capital d'un prêt
// jamais, ses intérêts oui. Duplex : part louée. Chalet : usage locatif réglé dans Réglages › Comptes.
// Travaux « amélioration » ou « à trancher » : hors des dépenses de l'année, listés à part.
import fs from 'node:fs'
import path from 'node:path'
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import type { BD } from '../db'
import { dossierDonnees } from '../db'
import * as s from '../db/schema'
import { operationsEntre, type OpA } from '../analyses'
import { estDepense, estRevenu } from '../ledger/definitions'
import { aujourdhuiIso, plusJours } from './commun'
import { apparierPieces } from './appariement'
import { ETIQUETTES_FISCALES, operationsEtiquetees } from './etiquettes'
import { classeur, type Cellule, type Feuille } from './xlsx'
import { zip, type Entree } from './zip'

export const SEUIL_TAXES_CHALET = 3_000_000 // 30 000 $ sur 4 trimestres : TPS et TVQ (petit fournisseur)

export type Locatif = {
  bienId: string
  nom: string
  part: number | null // part déductible (duplex : part louée ; chalet : usage locatif) ; null : à régler
  partNote: string
  revenus: number
  revenusParSource: { nom: string; cents: number }[]
  depenses: { categorie: string; brut: number; deductible: number | null }[]
  totalBrut: number
  totalDeductible: number | null
  aTrancher: { description: string; cents: number; nature: string }[]
  pieces: { type: string; nom: string; documentId: string | null }[]
  opIds: string[]
}

export type DossierFiscal = {
  annee: number
  locatifs: Locatif[]
  revenus: { cle: string; nom: string; formulaire: string; cents: number; n: number; note: string }[]
  etiquettes: { id: string; nom: string; formulaire: string; note: string; cents: number; n: number }[]
  reer: { cotisations: number; droits: number | null }
  reee: { cotisations: number }
  alerteChalet: { revenus12Mois: number; seuil: number; niveau: 'approche' | 'depasse' } | null
  fraisDeclaresIgnores: number
  annees: number[]
}

const REVENUS: { cle: string; nom: string; formulaire: string; note: string }[] = [
  { cle: 'paie', nom: 'Paies nettes déposées', formulaire: 'T4 · relevé 1 attendus', note: 'Montants nets reçus ; les feuillets de l’employeur donnent le brut et l’impôt retenu (UAR comprises).' },
  { cle: 'youtube', nom: 'YouTube', formulaire: 'T2125 · TP-80 (revenu d’entreprise)', note: 'Aucun frais compté : les outils IA et logiciels sont personnels.' },
  { cle: 'placements-revenu', nom: 'Intérêts et dividendes reçus', formulaire: 'T5 · relevé 3 attendus', note: 'Ceux versés dans vos comptes ; ceux des comptes enregistrés ne s’imposent pas.' },
  { cle: 'impot-retour', nom: 'Remboursements d’impôt et allocations', formulaire: 'information', note: 'Pas un revenu imposable en soi.' },
]

const PART_CHALET = 'usage locatif du chalet'

export function anneesDisponibles(t: BD): number[] {
  const r = t.select({ d: s.operation.dateOperation }).from(s.operation).all()
  return [...new Set(r.map((x) => Number(x.d.slice(0, 4))))].sort((a, b) => b - a)
}

function locatif(t: BD, b: typeof s.bien.$inferSelect, ops: OpA[], annee: number): Locatif {
  const part = b.proRataLocatif > 0 ? b.proRataLocatif / 10_000 : b.usageLocatifPct > 0 ? b.usageLocatifPct / 100 : null
  const partNote = b.proRataLocatif > 0 ? `part louée ${Math.round(b.proRataLocatif / 100)} %` : b.usageLocatifPct > 0 ? `${PART_CHALET} ${b.usageLocatifPct} %` : 'usage locatif à régler dans Réglages › Comptes (à confirmer avec votre fiscaliste)'
  const de = `${annee}-01-01`
  const a = `${annee}-12-31`
  // Travaux du bien tranchés « amélioration » ou pas encore tranchés : leur paiement sort des dépenses de l'année.
  const travaux = t.select().from(s.travaux).where(eq(s.travaux.bienId, b.id)).all().filter((x) => x.date >= de && x.date <= a)
  const horsDepenses = new Set(travaux.filter((x) => x.nature !== 'reparation' && x.operationId).map((x) => x.operationId!))
  const duBien = ops.filter((o) => o.bien === b.id)
  const revs = duBien.filter((o) => estRevenu(o.nature))
  const deps = duBien.filter((o) => (estDepense(o.nature) || o.nature === 'remboursement') && !horsDepenses.has(o.id))
  // Articles Amazon attribués au bien, sur une opération qui ne l'est pas.
  const articles = t
    .select({ a: s.achatArticle })
    .from(s.achatArticle)
    .where(and(eq(s.achatArticle.bienId, b.id), isNotNull(s.achatArticle.operationId)))
    .all()
    .map((x) => x.a)
    .filter((x) => x.opDate && x.opDate >= de && x.opDate <= a && !duBien.some((o) => o.id === x.operationId))
  const parCat = new Map<string, number>()
  for (const o of deps) parCat.set(o.categorieNom ?? 'À classer', (parCat.get(o.categorieNom ?? 'À classer') ?? 0) - o.montantCents)
  for (const x of articles) parCat.set('Achats en ligne (articles)', (parCat.get('Achats en ligne (articles)') ?? 0) + x.prixCents + x.taxesCents)
  const depenses = [...parCat].map(([categorie, brut]) => ({ categorie, brut, deductible: part != null ? Math.round(brut * part) : null })).sort((x, y) => y.brut - x.brut)
  const parSource = new Map<string, number>()
  for (const o of revs) parSource.set(o.marchandNom ?? o.categorieNom ?? o.description, (parSource.get(o.marchandNom ?? o.categorieNom ?? o.description) ?? 0) + o.montantCents)
  const pieces = [
    ...t.select().from(s.facture).where(eq(s.facture.bienId, b.id)).all().filter((f) => f.date >= de && f.date <= a).map((f) => ({ type: 'facture', nom: `Facture du ${f.date}`, documentId: f.documentId })),
    ...t.select().from(s.police).where(eq(s.police.bienId, b.id)).all().filter((p) => (p.debut ?? '') <= a && (p.fin ?? '9999') >= de).map((p) => ({ type: 'police', nom: `Police ${p.assureur}`, documentId: p.documentId })),
    ...t.select().from(s.compteTaxes).where(and(eq(s.compteTaxes.bienId, b.id), eq(s.compteTaxes.annee, annee))).all().map((c) => ({ type: 'compte_taxes', nom: `Taxes ${c.type} ${c.annee}`, documentId: c.documentId })),
    ...travaux.map((x) => ({ type: 'travaux', nom: x.description, documentId: x.documentId })),
    ...t.select().from(s.pieceJointe).where(eq(s.pieceJointe.bienId, b.id)).all().filter((r) => (r.date ?? '') >= de && (r.date ?? '') <= a).map((r) => ({ type: 'recu', nom: `Reçu ${r.marchand ?? ''}`, documentId: r.documentId })),
  ]
  const totalBrut = depenses.reduce((x, d) => x + d.brut, 0)
  return {
    bienId: b.id,
    nom: b.nom,
    part,
    partNote,
    revenus: revs.reduce((x, o) => x + o.montantCents, 0),
    revenusParSource: [...parSource].map(([nom, cents]) => ({ nom, cents })).sort((x, y) => y.cents - x.cents),
    depenses,
    totalBrut,
    totalDeductible: part != null ? depenses.reduce((x, d) => x + (d.deductible ?? 0), 0) : null,
    aTrancher: travaux.filter((x) => x.nature !== 'reparation').map((x) => ({ description: x.description, cents: x.montantCents, nature: x.nature })),
    pieces,
    opIds: [...revs, ...deps].map((o) => o.id),
  }
}

export function dossierFiscal(t: BD, annee: number, aujourdhui = aujourdhuiIso()): DossierFiscal {
  apparierPieces(t, aujourdhui)
  const de = `${annee}-01-01`
  const a = `${annee}-12-31`
  const ops = operationsEntre(t, de, a)
  const biens = t.select().from(s.bien).where(eq(s.bien.actif, true)).all().filter((b) => b.proRataLocatif > 0 || b.usageLocatifPct > 0 || ops.some((o) => o.bien === b.id && estRevenu(o.nature)))
  const revenus = REVENUS.map((r) => {
    const xs = ops.filter((o) => o.categorieId === r.cle && estRevenu(o.nature))
    return { ...r, cents: xs.reduce((x, o) => x + o.montantCents, 0), n: xs.length }
  }).filter((r) => r.n > 0)
  const et = operationsEtiquetees(t, de, a)
  const etiquettes = ETIQUETTES_FISCALES.map((e) => {
    const xs = et.liste.filter((x) => x.etiquetteId === e.id)
    return { ...e, cents: -xs.reduce((x, o) => x + o.cents, 0), n: xs.length }
  })
  // Cotisations : sorties classées « Épargne » vers un REER ou un REEE (texte du relevé). Celles des 60 premiers jours
  // de l'année suivante comptent aussi pour cette année : l'écran le rappelle.
  const epargne = ops.filter((o) => o.categorieId === 'epargne' && o.montantCents < 0)
  const reer = -epargne.filter((o) => /reer|rrsp|retraite/i.test(o.description)).reduce((x, o) => x + o.montantCents, 0)
  const reee = -epargne.filter((o) => /reee|resp|etude|études/i.test(o.description)).reduce((x, o) => x + o.montantCents, 0)
  const droits = t.select().from(s.parametre).where(eq(s.parametre.cle, `fiscal.droits-reer.${annee + 1}`)).get()?.valeur as number | undefined
  // Chalet loué directement : TPS et TVQ au-delà de 30 000 $ de revenus sur 4 trimestres (à confirmer avec votre fiscaliste).
  const r12 = operationsEntre(t, plusJours(aujourdhui, -365), aujourdhui)
    .filter((o) => o.bien === 'chalet' && estRevenu(o.nature))
    .reduce((x, o) => x + o.montantCents, 0)
  const alerteChalet = r12 >= SEUIL_TAXES_CHALET ? { revenus12Mois: r12, seuil: SEUIL_TAXES_CHALET, niveau: 'depasse' as const } : r12 >= SEUIL_TAXES_CHALET * 0.85 ? { revenus12Mois: r12, seuil: SEUIL_TAXES_CHALET, niveau: 'approche' as const } : null
  const declares = t.select().from(s.fraisBien).all().filter((f) => f.montantCents != null && !f.motif).reduce((x, f) => x + (f.montantCents ?? 0) * (f.periode === 'mois' ? 12 : 1), 0)
  return {
    annee,
    locatifs: biens.map((b) => locatif(t, b, ops, annee)),
    revenus,
    etiquettes,
    reer: { cotisations: reer, droits: droits ?? null },
    reee: { cotisations: reee },
    alerteChalet,
    fraisDeclaresIgnores: declares,
    annees: anneesDisponibles(t),
  }
}

export function enregistrerDroitsReer(t: BD, annee: number, cents: number | null) {
  const cle = `fiscal.droits-reer.${annee}`
  if (cents == null) t.delete(s.parametre).where(eq(s.parametre.cle, cle)).run()
  else t.insert(s.parametre).values({ cle, valeur: cents }).onConflictDoUpdate({ target: s.parametre.cle, set: { valeur: cents } }).run()
}

// Export ------------------------------------------------------------------------------------------------------------

const d$ = (c: number | null) => (c == null ? null : Math.round(c) / 100)
const nomFichier = (x: string) => x.replace(/[\\/:*?"<>|]/g, '-').slice(0, 120)

/**
 * Le dossier de l'année, pour vous ou votre fiscaliste : un classeur Excel (une feuille par élément), les pièces
 * justificatives (factures, polices, comptes de taxes, reçus) et les relevés des opérations retenues, liés depuis le
 * classeur par des liens relatifs. Rend le fichier ZIP.
 */
export function exporterDossier(t: BD, annee: number): { nom: string; zip: Buffer } {
  const d = dossierFiscal(t, annee)
  const racine = `Boussole fiscalité ${annee}`
  const fichiers: Entree[] = []
  const docsAjoutes = new Map<string, string>()
  const docs = new Map(t.select().from(s.document).all().map((x) => [x.id, x]))
  const ajouterDoc = (id: string | null | undefined, dossier: string): string | null => {
    if (!id) return null
    if (docsAjoutes.has(id)) return docsAjoutes.get(id)!
    const doc = docs.get(id)
    if (!doc) return null
    const f = path.join(dossierDonnees(), doc.cheminArchive)
    if (!fs.existsSync(f)) return null
    const rel = `${dossier}/${nomFichier(`${doc.dateReleve ?? doc.recuLe.slice(0, 10)} ${path.basename(doc.cheminArchive)}`)}`
    fichiers.push({ nom: `${racine}/${rel}`, donnees: new Uint8Array(fs.readFileSync(f)) })
    docsAjoutes.set(id, rel)
    return rel
  }
  const lien = (rel: string | null, texte: string): Cellule => (rel ? { lien: rel, texte } : texte)

  const resume: Cellule[][] = [['Élément', 'Formulaire', 'Montant', 'Note']]
  for (const l of d.locatifs) {
    resume.push([`Revenus locatifs : ${l.nom.toLowerCase()}`, 'T776 · TP-128', d$(l.revenus), `Dépenses ${l.totalDeductible != null ? `déductibles ${(l.totalDeductible / 100).toFixed(2)} $` : 'brutes'} ; ${l.partNote}`])
  }
  for (const r of d.revenus) resume.push([r.nom, r.formulaire, d$(r.cents), r.note])
  for (const e of d.etiquettes.filter((x) => x.n)) resume.push([e.nom, e.formulaire, d$(e.cents), e.note])
  resume.push(['Cotisations REER repérées', 'Annexe 7', d$(d.reer.cotisations), `Celles des 60 premiers jours de ${annee + 1} comptent aussi.`])
  resume.push(['Droits REER (avis de cotisation)', 'avis de cotisation', d$(d.reer.droits), d.reer.droits == null ? 'à saisir dans Boussole' : ''])
  resume.push(['Cotisations REEE repérées', 'information', d$(d.reee.cotisations), 'Subventions (SCEE, IQEE) versées dans le REEE.'])
  const feuilles: Feuille[] = [{ nom: 'Résumé', lignes: resume, colonnesMontant: [2], largeurs: [40, 28, 14, 70] }]

  // Les opérations retenues, avec un lien vers le relevé d'origine.
  const opIds = [...new Set([...d.locatifs.flatMap((l) => l.opIds)])]
  const et = operationsEtiquetees(t, `${annee}-01-01`, `${annee}-12-31`)
  const toutes = [...new Set([...opIds, ...et.liste.map((x) => x.opId)])]
  const ops = toutes.length
    ? t
        .select({ o: s.operation, compte: s.compte.nom, categorie: s.categorie.nom, bien: s.bien.nom })
        .from(s.operation)
        .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
        .leftJoin(s.categorie, eq(s.categorie.id, s.operation.categorieId))
        .leftJoin(s.bien, eq(s.bien.id, s.operation.bienId))
        .where(inArray(s.operation.id, toutes))
        .all()
    : []
  const etiq = new Map(et.liste.map((x) => [x.opId, et.noms.get(x.etiquetteId) ?? '']))
  for (const l of d.locatifs) {
    const lignes: Cellule[][] = [['Date', 'Compte', 'Description', 'Catégorie', 'Montant', 'Part déductible', 'Relevé d’origine']]
    for (const r of ops.filter((x) => l.opIds.includes(x.o.id)).sort((x, y) => x.o.dateOperation.localeCompare(y.o.dateOperation))) {
      const rel = ajouterDoc(r.o.documentId, 'releves')
      const dep = r.o.montantCents < 0
      lignes.push([r.o.dateOperation, r.compte, r.o.descriptionMasquee, r.categorie, d$(r.o.montantCents), dep && l.part != null ? d$(Math.round(-r.o.montantCents * l.part)) : null, lien(rel, 'ouvrir')])
    }
    lignes.push([])
    lignes.push(['Total des revenus', null, null, null, d$(l.revenus)])
    lignes.push(['Total des dépenses (brut)', null, null, null, d$(-l.totalBrut), d$(l.totalDeductible)])
    for (const x of l.aTrancher) lignes.push(['Hors dépenses : travaux', null, x.description, x.nature === 'amelioration' ? 'amélioration (coût du bien)' : 'à trancher avec votre fiscaliste', d$(-x.cents)])
    feuilles.push({ nom: l.nom, lignes, colonnesMontant: [4, 5], largeurs: [12, 24, 40, 24, 14, 14, 16] })
  }
  const lEt: Cellule[][] = [['Date', 'Étiquette', 'Compte', 'Description', 'Montant', 'Relevé d’origine']]
  for (const x of et.liste) {
    const r = ops.find((o) => o.o.id === x.opId)
    if (!r) continue
    lEt.push([r.o.dateOperation, etiq.get(x.opId) ?? '', r.compte, r.o.descriptionMasquee, d$(x.cents), lien(ajouterDoc(r.o.documentId, 'releves'), 'ouvrir')])
  }
  feuilles.push({ nom: 'Opérations étiquetées', lignes: lEt, colonnesMontant: [4], largeurs: [12, 34, 24, 40, 14, 16] })

  // Pièces justificatives de l'année : factures, polices, comptes de taxes, reçus, travaux.
  const lP: Cellule[][] = [['Type', 'Bien', 'Date', 'Pièce', 'Montant', 'Fichier']]
  const biens = new Map(t.select().from(s.bien).all().map((b) => [b.id, b.nom]))
  const dansAnnee = (x: string | null | undefined) => !!x && x.startsWith(String(annee))
  for (const f of t.select({ f: s.facture, n: s.fournisseur.nom }).from(s.facture).innerJoin(s.fournisseur, eq(s.fournisseur.id, s.facture.fournisseurId)).all().filter((x) => dansAnnee(x.f.date)))
    lP.push(['Facture', f.f.bienId ? biens.get(f.f.bienId) ?? '' : 'Famille', f.f.date, f.n, d$(f.f.montantCents), lien(ajouterDoc(f.f.documentId, 'pieces'), 'ouvrir')])
  for (const p of t.select().from(s.police).all().filter((x) => (x.debut ?? '') <= `${annee}-12-31` && (x.fin ?? '9999') >= `${annee}-01-01`))
    lP.push(['Police d’assurance', p.bienId ? biens.get(p.bienId) ?? '' : 'Famille', p.debut, `${p.assureur} (${p.type})`, d$(p.primeCents), lien(ajouterDoc(p.documentId, 'pieces'), 'ouvrir')])
  for (const c of t.select().from(s.compteTaxes).where(eq(s.compteTaxes.annee, annee)).all())
    lP.push(['Compte de taxes', c.bienId ? biens.get(c.bienId) ?? '' : '', String(c.annee), `${c.organisme} (${c.type})`, d$(c.totalCents), lien(ajouterDoc(c.documentId, 'pieces'), 'ouvrir')])
  for (const r of t.select().from(s.pieceJointe).all().filter((x) => dansAnnee(x.date)))
    lP.push(['Reçu', r.bienId ? biens.get(r.bienId) ?? '' : '', r.date, r.marchand, d$(r.montantCents), lien(ajouterDoc(r.documentId, 'pieces'), 'ouvrir')])
  feuilles.push({ nom: 'Pièces', lignes: lP, colonnesMontant: [4], largeurs: [20, 14, 12, 40, 14, 16] })

  const lT: Cellule[][] = [['Bien', 'Date', 'Travaux', 'Entreprise', 'Montant', 'Nature', 'Note']]
  for (const x of t.select().from(s.travaux).all().filter((y) => dansAnnee(y.date)))
    lT.push([x.bienId ? biens.get(x.bienId) ?? '' : 'à attribuer', x.date, x.description, x.fournisseur, d$(x.montantCents), { reparation: 'réparation', amelioration: 'amélioration', a_trancher: 'à trancher' }[x.nature], x.note])
  feuilles.push({ nom: 'Registre des travaux', lignes: lT, colonnesMontant: [4], largeurs: [14, 12, 40, 24, 14, 14, 40] })

  fichiers.unshift({ nom: `${racine}/Boussole fiscalité ${annee}.xlsx`, donnees: new Uint8Array(classeur(feuilles)) })
  fichiers.push({
    nom: `${racine}/LISEZMOI.txt`,
    donnees: `Dossier fiscal ${annee} préparé par Boussole le ${aujourdhuiIso()}.\r\n\r\nOuvrez le classeur : chaque feuille est un élément de la déclaration ; les liens « ouvrir » mènent aux pièces et aux relevés rangés dans ce dossier (gardez-les ensemble).\r\nBoussole ne remplit aucun formulaire et ne donne pas d’avis fiscal : elle rassemble les chiffres et les pièces.\r\n`,
  })
  return { nom: `${racine}.zip`, zip: zip(fichiers) }
}
