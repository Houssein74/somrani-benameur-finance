// Les pièces tirées d'un document : facture (et ses lignes), facture de travaux (et le registre), police d'assurance,
// compte de taxes (et ses versements), reçu, positions d'un relevé de placement. Une pièce n'est jamais une dépense :
// elle s'attache à son paiement (voir appariement.ts).
import fs from 'node:fs'
import path from 'node:path'
import Anthropic from '@anthropic-ai/sdk'
import { and, eq, inArray } from 'drizzle-orm'
import type { BD } from '../db'
import { dossierDonnees } from '../db'
import * as s from '../db/schema'
import { lireCle } from '../ia/cle'
import { cout, depenseDuMois, modele, plafond } from '../ia/reglages'
import { bloc, suffixe } from '../ingestion/lecteurs/claude'
import { inscrire } from '../journal'
import { compact, dateOk, empreinteAdresse, nouvelId } from './commun'
import { appelerPieceAvecCle, CONSIGNES_PIECE, type AppelerPiece, type Piece } from './lecture-piece'

const maintenant = () => new Date().toISOString()
const PLACEMENT = ['reer', 'celi', 'reee', 'cri', 'courtage', 'rente'] as const

/** Le bien d'une adresse lue : connu si vous l'avez déjà relié une fois. undefined : pas encore relié. */
function bienDeLAdresse(t: BD, empreinte: string | null): { bienId: string | null } | undefined {
  if (!empreinte) return undefined
  const a = t.select().from(s.adresseBien).where(eq(s.adresseBien.empreinte, empreinte)).get()
  return a ? { bienId: a.famille ? null : a.bienId } : undefined
}

function fournisseurDe(t: BD, nom: string, type: (typeof s.TYPES_FOURNISSEUR)[number]): string {
  const cle = compact(nom)
  const existant = t.select().from(s.fournisseur).all().find((f) => compact(f.nom) === cle)
  if (existant) return existant.id
  const id = nouvelId('fourn')
  // Le texte de ses paiements, par défaut son nom sans accents : « HYDRO-QUEBEC ». Corrigeable à l'écran.
  const motif = nom.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+(INC|LTEE|LTD)\.?$/, '')
  t.insert(s.fournisseur).values({ id, nom, type, motifPaiement: motif }).run()
  return id
}

/** Ce qu'un document avait déjà donné : retiré avant d'enregistrer une nouvelle lecture (relire ne double rien). */
export function oublierPieces(t: BD, documentId: string) {
  const fs_ = t.select({ id: s.facture.id }).from(s.facture).where(eq(s.facture.documentId, documentId)).all().map((x) => x.id)
  if (fs_.length) t.delete(s.factureLigne).where(inArray(s.factureLigne.factureId, fs_)).run()
  t.delete(s.facture).where(eq(s.facture.documentId, documentId)).run()
  t.delete(s.police).where(eq(s.police.documentId, documentId)).run()
  const cts = t.select({ id: s.compteTaxes.id }).from(s.compteTaxes).where(eq(s.compteTaxes.documentId, documentId)).all().map((x) => x.id)
  if (cts.length) t.delete(s.versementTaxes).where(inArray(s.versementTaxes.compteTaxesId, cts)).run()
  t.delete(s.compteTaxes).where(eq(s.compteTaxes.documentId, documentId)).run()
  t.delete(s.pieceJointe).where(eq(s.pieceJointe.documentId, documentId)).run()
  // Un registre de travaux tranché à la main (réparation ou amélioration) est gardé.
  t.delete(s.travaux).where(and(eq(s.travaux.documentId, documentId), eq(s.travaux.nature, 'a_trancher'))).run()
  t.delete(s.position).where(eq(s.position.documentId, documentId)).run()
}

/** Enregistre la pièce lue. Rend un court résumé pour le journal. */
export function enregistrerPiece(bd: BD, documentId: string, p: Piece): string {
  return bd.transaction((tx) => {
    const t = tx as unknown as BD
    oublierPieces(t, documentId)
    if ((p.genre === 'facture' || p.genre === 'travaux') && p.facture) return enregistrerFacture(t, documentId, p.genre, p.facture)
    if (p.genre === 'police' && p.police) return enregistrerPolice(t, documentId, p.police)
    if (p.genre === 'compte_taxes' && p.taxes) return enregistrerTaxes(t, documentId, p.taxes)
    if (p.genre === 'recu' && p.recu) {
      const r = p.recu
      t.insert(s.pieceJointe)
        .values({ id: nouvelId('recu'), documentId, type: 'recu', marchand: r.marchand, date: dateOk(r.date), montantCents: Math.abs(r.montantCents), description: r.articles.slice(0, 10).join(', ') || null, finGarantie: dateOk(r.finGarantie) })
        .run()
      return `Reçu de ${r.marchand}`
    }
    if (p.genre === 'positions') return enregistrerPositions(t, documentId, p)
    return 'Rien à retenir'
  })
}

function enregistrerFacture(t: BD, documentId: string, genre: 'facture' | 'travaux', f: NonNullable<Piece['facture']>): string {
  const date = dateOk(f.date) ?? dateOk(f.periodeFin) ?? maintenant().slice(0, 10)
  const fournisseurId = fournisseurDe(t, f.fournisseur, f.typeFournisseur)
  const adresse = empreinteAdresse(f.adresseDesservie)
  const lieu = bienDeLAdresse(t, adresse)
  const base = {
    documentId,
    fournisseurId,
    genre: genre === 'travaux' || ['travaux', 'entretien', 'deneigement'].includes(f.typeFournisseur) ? ('travaux' as const) : ('service' as const),
    compte4: f.compte4 ? suffixe(f.compte4) || null : null,
    date,
    periodeDebut: dateOk(f.periodeDebut),
    periodeFin: dateOk(f.periodeFin),
    description: f.description,
    taxesCents: f.taxesCents,
    bienId: lieu?.bienId ?? null,
    adresseEmpreinte: lieu ? null : adresse,
    consommation: f.consommation,
    unite: f.unite,
    forfait: f.forfait,
    fraisRetardCents: f.fraisRetardCents,
  }
  const versements = f.versements.filter((v) => dateOk(v.date) && v.montantCents > 0)
  let premiere = ''
  if (versements.length >= 2) {
    // Un contrat payé en plusieurs fois (déneigement) : chaque versement est une échéance, appariée à son paiement.
    versements.forEach((v, i) => {
      const id = nouvelId('fact')
      if (!i) premiere = id
      t.insert(s.facture).values({ ...base, id, montantCents: v.montantCents, echeance: v.date, description: `${f.description ? `${f.description} · ` : ''}versement ${i + 1} sur ${versements.length}`, statut: 'a_venir' }).run()
    })
  } else {
    premiere = nouvelId('fact')
    t.insert(s.facture).values({ ...base, id: premiere, montantCents: f.montantCents, echeance: dateOk(f.echeance), statut: f.montantCents <= 0 ? 'creditee' : 'a_payer' }).run()
    for (const l of f.lignes)
      t.insert(s.factureLigne).values({ id: nouvelId('ligne'), factureId: premiere, ligne: l.ligne, membre: l.membre, libelle: l.libelle, quantite: l.quantite, unite: l.unite, montantCents: l.montantCents, ponctuel: l.ponctuel }).run()
  }
  // Une rénovation entre aussi au registre des travaux du bien ; réparation ou amélioration se décide avec votre fiscaliste.
  if (f.typeFournisseur === 'travaux')
    t.insert(s.travaux)
      .values({ id: nouvelId('trav'), bienId: lieu?.bienId ?? null, adresseEmpreinte: lieu ? null : adresse, date, description: f.description || `Travaux de ${f.fournisseur}`, fournisseur: f.fournisseur, montantCents: Math.abs(f.montantCents), factureId: premiere, documentId })
      .run()
  return `${genre === 'travaux' ? 'Facture de travaux' : 'Facture'} de ${f.fournisseur}${versements.length >= 2 ? ` en ${versements.length} versements` : ''}`
}

function enregistrerPolice(t: BD, documentId: string, p: NonNullable<Piece['police']>): string {
  const adresse = empreinteAdresse(p.adresseAssuree)
  const lieu = p.type === 'chalet' ? { bienId: 'chalet' } : p.type === 'auto' ? { bienId: null } : bienDeLAdresse(t, adresse)
  t.insert(s.police)
    .values({
      id: nouvelId('police'),
      documentId,
      type: p.type,
      assureur: p.assureur,
      bienId: lieu?.bienId ?? null,
      adresseEmpreinte: lieu ? null : adresse,
      vehicule: p.vehicule,
      debut: dateOk(p.debut),
      fin: dateOk(p.fin),
      primeCents: p.primeAnnuelleCents,
      frequencePaiement: p.frequencePaiement,
      franchiseCents: p.franchiseCents,
      protections: p.protections.slice(0, 8),
      renouvellement: dateOk(p.renouvellement) ?? dateOk(p.fin),
      motifPaiement: p.assureur.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase(),
    })
    .run()
  return `Police ${p.type} de ${p.assureur}`
}

function enregistrerTaxes(t: BD, documentId: string, x: NonNullable<Piece['taxes']>): string {
  const adresse = empreinteAdresse(x.adresseImmeuble)
  const lieu = bienDeLAdresse(t, adresse)
  const id = nouvelId('taxes')
  t.insert(s.compteTaxes)
    .values({
      id,
      documentId,
      organisme: x.organisme,
      type: x.type,
      bienId: lieu?.bienId ?? null,
      adresseEmpreinte: lieu ? null : adresse,
      annee: x.annee,
      totalCents: x.totalCents,
      evalTerrainCents: x.evalTerrainCents,
      evalBatimentCents: x.evalBatimentCents,
      evalTotalCents: x.evalTotalCents,
      motifPaiement: x.organisme.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase(),
    })
    .run()
  const vs = x.versements.filter((v) => dateOk(v.date) && v.montantCents > 0)
  for (const v of vs.length ? vs : [{ date: `${x.annee}-03-01`, montantCents: x.totalCents }])
    t.insert(s.versementTaxes).values({ id: nouvelId('vers'), compteTaxesId: id, date: v.date, montantCents: v.montantCents }).run()
  return `Compte de taxes ${x.type} ${x.annee} (${x.organisme})`
}

/** Positions d'un relevé de placement : rattachées aux comptes publiés de ce document (par les 4 derniers caractères). */
function enregistrerPositions(t: BD, documentId: string, p: Piece): string {
  const date = dateOk(p.date) ?? t.select({ d: s.document.dateReleve }).from(s.document).where(eq(s.document.id, documentId)).get()?.d
  if (!date) return 'Positions sans date : ignorées'
  const duDoc = [...new Set(t.select({ c: s.solde.compteId }).from(s.solde).where(eq(s.solde.documentId, documentId)).all().map((x) => x.c))]
  const comptes = t.select().from(s.compte).where(inArray(s.compte.type, [...PLACEMENT])).all()
  let n = 0
  for (const x of p.positions) {
    const suf = suffixe(x.compte)
    const c =
      (suf && comptes.find((k) => k.derniers4 === suf && duDoc.includes(k.id))) ||
      (suf && comptes.find((k) => k.derniers4 === suf)) ||
      (duDoc.length === 1 ? comptes.find((k) => k.id === duDoc[0]) : undefined)
    if (!c || !(x.quantite > 0)) continue
    const sym = x.symbole?.toUpperCase().replace(/[^A-Z0-9.]/g, '') || null
    const bourse = (x.bourse?.toUpperCase().replace(/[^A-Z]/g, '') || (sym ? (x.devise === 'USD' ? 'US' : 'TSX') : 'FONDS')) as string
    const titreId = sym ? `${bourse}:${sym}` : `FONDS:${compact(x.nom).slice(0, 40)}`
    // Les titres américains ont une source gratuite chaque soir ; le reste garde la valeur du dernier relevé.
    const source = sym && x.devise === 'USD' ? 'twelvedata' : 'releve'
    t.insert(s.titre).values({ id: titreId, symbole: sym, bourse, devise: x.devise, nom: x.nom, source }).onConflictDoNothing().run()
    t.insert(s.position)
      .values({ compteId: c.id, titreId, date, quantite: x.quantite, valeurCents: x.valeurCadCents, documentId })
      .onConflictDoUpdate({ target: [s.position.compteId, s.position.titreId, s.position.date], set: { quantite: x.quantite, valeurCents: x.valeurCadCents, documentId } })
      .run()
    n++
  }
  return `${n} position${n > 1 ? 's' : ''} au ${date}`
}

// Lecture -------------------------------------------------------------------------------------------------------

export type OptionsPiece = { appelerPiece?: AppelerPiece }
type Doc = typeof s.document.$inferSelect

function noter(bd: BD, documentId: string, statut: (typeof s.STATUTS_LECTURE_PIECE)[number], genre: string | null, message: string | null) {
  bd.insert(s.lecturePiece)
    .values({ documentId, statut, genre, quand: maintenant(), message })
    .onConflictDoUpdate({ target: s.lecturePiece.documentId, set: { statut, genre, quand: maintenant(), message } })
    .run()
}

/**
 * Seconde lecture d'un document lu par Claude : « référence » (facture, police, taxes, reçu, travaux) ou relevé de
 * placement (positions). Même plafond mensuel et même table des coûts que la lecture des relevés. Sans clé ou sans
 * marge sous le plafond, le document reste gardé, et l'écran dit pourquoi la pièce n'est pas extraite.
 */
export async function lirePiece(bd: BD, d: Doc, octets: Uint8Array, o: OptionsPiece = {}): Promise<void> {
  const cle = lireCle()
  if (!cle && !o.appelerPiece) return noter(bd, d.id, 'sans_cle', null, 'Ajoutez la clé Claude dans Réglages › Claude pour en tirer la facture, la police ou le reçu.')
  const max = plafond(bd)
  if (depenseDuMois(bd) >= max) return noter(bd, d.id, 'plafond', null, `Gardé sans extraction : le plafond de Claude pour ce mois (${max} $ US) est atteint.`)
  const b = bloc({ octets, genre: d.genre, mime: d.mime, nom: d.nomOriginal })
  if (typeof b === 'string') return noter(bd, d.id, 'erreur', null, b)
  const m = modele(bd)
  const placement = d.typeDocument === 'placement'
  const indice = placement ? 'C’est un relevé de placement : rends ses positions (genre positions).' : 'Ce document n’est pas un relevé de compte.'
  let r: Awaited<ReturnType<AppelerPiece>>
  try {
    r = await (o.appelerPiece ?? appelerPieceAvecCle(cle!))({ modele: m, systeme: CONSIGNES_PIECE, contenu: [b, { type: 'text', text: `Fichier : ${d.nomOriginal}. ${indice}` }] })
  } catch (e) {
    bd.insert(s.appelIa).values({ quand: maintenant(), documentId: d.id, modele: m, entree: 0, sortie: 0, coutMicro: 0, resultat: 'erreur' }).run()
    const msg = e instanceof Anthropic.APIError ? `Claude n’a pas pu lire la pièce (${e.status ?? 'réseau'}).` : 'Claude n’a pas pu lire la pièce.'
    return noter(bd, d.id, 'erreur', null, msg)
  }
  bd.insert(s.appelIa).values({ quand: maintenant(), documentId: d.id, modele: r.modeleServi, entree: r.entree, sortie: r.sortie, coutMicro: cout(r.modeleServi, r.entree, r.sortie), resultat: r.arret === 'refusal' ? 'refus' : r.piece ? 'ok' : 'erreur' }).run()
  if (!r.piece || r.arret === 'refusal' || r.arret === 'max_tokens') return noter(bd, d.id, 'erreur', null, 'Lecture de la pièce incomplète.')
  const p = r.piece
  if (p.genre === 'autre' || (p.genre === 'positions' && !p.positions.length)) return noter(bd, d.id, 'rien', p.genre, null)
  const resume = enregistrerPiece(bd, d.id, p)
  // Le type du document dit ce qu'il est (un relevé de placement le reste : ses soldes sont publiés).
  if (!placement) bd.update(s.document).set({ typeDocument: p.genre }).where(eq(s.document.id, d.id)).run()
  noter(bd, d.id, 'lue', p.genre, resume)
  inscrire(bd, { qui: 'systeme', action: 'lire', entite: 'piece', entiteId: d.id, avant: null, apres: { genre: p.genre }, resume: `${d.nomOriginal} : ${resume}` })
}

/** Le point d'entrée de l'ingestion, après la lecture d'un document. */
export async function apresLecture(bd: BD, id: string, octets: Uint8Array, o: OptionsPiece & { rejeu?: boolean }) {
  const d = bd.select().from(s.document).where(eq(s.document.id, id)).get()
  if (!d || d.lecteur !== 'claude') return
  if (d.typeDocument !== 'reference' && d.typeDocument !== 'placement') return
  // Un placement retenu (compte inconnu) : ses positions n'auraient aucun compte où aller. Elles sont lues une fois
  // le compte créé ou associé (lirePositionsDe), ou au prochain démarrage.
  if (d.typeDocument === 'placement' && d.statut !== 'publie') return
  // Le rejeu fournit son propre appel (avec cache) pour les relevés : la pièce n'y est lue que si on le demande.
  if (o.rejeu && !o.appelerPiece) return
  try {
    await lirePiece(bd, d, octets, o)
  } catch (e) {
    noter(bd, id, 'erreur', null, e instanceof Error ? e.message.slice(0, 200) : 'Erreur')
  }
}

/** Les positions d'un relevé de placement qui vient d'être publié (après la création ou l'association de son compte). */
export async function lirePositionsDe(bd: BD, id: string, o: OptionsPiece = {}) {
  const d = bd.select().from(s.document).where(eq(s.document.id, id)).get()
  if (!d || d.lecteur !== 'claude' || d.typeDocument !== 'placement' || d.statut !== 'publie') return
  const deja = bd.select().from(s.lecturePiece).where(eq(s.lecturePiece.documentId, id)).get()
  if (deja && (deja.statut === 'lue' || deja.statut === 'rien')) return
  const f = path.join(dossierDonnees(), d.cheminArchive)
  if (!fs.existsSync(f)) return
  try {
    await lirePiece(bd, d, new Uint8Array(fs.readFileSync(f)), o)
  } catch (e) {
    noter(bd, id, 'erreur', null, e instanceof Error ? e.message.slice(0, 200) : 'Erreur')
  }
}

/** Les documents gardés qui n'ont pas encore donné leur pièce (ou leurs positions). */
export function gardesALire(bd: BD, quoi: 'pieces' | 'positions') {
  const docs = bd
    .select()
    .from(s.document)
    .where(and(eq(s.document.lecteur, 'claude'), quoi === 'positions' ? eq(s.document.typeDocument, 'placement') : eq(s.document.statut, 'reference')))
    .all()
  const faits = new Set(bd.select().from(s.lecturePiece).where(inArray(s.lecturePiece.statut, ['lue', 'rien'])).all().map((x) => x.documentId))
  // Positions : seulement d'un placement publié (retenu, son compte n'existe pas encore).
  return docs.filter((x) => !faits.has(x.id) && (quoi === 'positions' ? x.statut === 'publie' : x.typeDocument === 'reference'))
}

/** Relit, à la demande, les documents gardés qui n'ont pas encore donné leur pièce (ou leurs positions). */
export async function relirePieces(bd: BD, quoi: 'pieces' | 'positions', o: OptionsPiece = {}): Promise<{ lus: number; restants: number; message: string | null }> {
  const aLire = gardesALire(bd, quoi)
  let lus = 0
  let message: string | null = null
  for (const d of aLire) {
    const f = path.join(dossierDonnees(), d.cheminArchive)
    if (!fs.existsSync(f)) continue
    await lirePiece(bd, d, new Uint8Array(fs.readFileSync(f)), o)
    const l = bd.select().from(s.lecturePiece).where(eq(s.lecturePiece.documentId, d.id)).get()
    if (l?.statut === 'sans_cle' || l?.statut === 'plafond') {
      message = l.message
      break
    }
    lus++
  }
  return { lus, restants: aLire.length - lus, message }
}

/**
 * Au démarrage : les documents gardés qui n'ont jamais été lus pour leur pièce (factures, polices…) ou leurs positions
 * (relevés de placement) le sont, une fois, sans que vous ayez à cliquer. Seulement avec une clé Claude ; même plafond
 * mensuel que le reste. Rend ce qui a été lu.
 */
export async function lireGardesAuDemarrage(bd: BD, o: OptionsPiece = {}): Promise<{ pieces: number; positions: number } | null> {
  if (!o.appelerPiece && !lireCle()) return null
  const p = await relirePieces(bd, 'pieces', o)
  if (p.message) return { pieces: p.lus, positions: 0 }
  const q = await relirePieces(bd, 'positions', o)
  return { pieces: p.lus, positions: q.lus }
}
