// L'ingestion d'un document, étape par étape : Reçu → Reconnu → Lu → Masqué → Contrôlé → Recoupé → Classé → Publié.
// Vous déposez ; l'app ne pose aucune question. Ce qu'elle ne peut pas trancher va dans « À vérifier »,
// sans bloquer le reste, et les opérations du document ne comptent pas tant que vous n'avez pas décidé.
import Anthropic from '@anthropic-ai/sdk'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { and, between, eq, inArray, isNull, ne } from 'drizzle-orm'
import type { BD } from '../db'
import { dossierDonnees } from '../db'
import * as s from '../db/schema'
import { lireCle } from '../ia/cle'
import { demanderClassement, marchandDe } from '../ia/categoriser'
import { cout, depenseDuMois, modele, plafond } from '../ia/reglages'
import { inscrire } from '../journal'
import { cleMarchand, motif, REGLE_MARCHAND } from './classement'
import { extraire, genreDe } from './contenu'
import { balance, controler, type ControleCompte } from './controle'
import { reconnaitre } from './lecteurs'
import { appelerAvecCle, bloc, CONSIGNES, LECTEUR_CLAUDE, versReleve, type Appeler } from './lecteurs/claude'
import { masquer } from './masquage'
import { ajouterJours, ecartJours, ecartJoursOuvrables } from './texte'
import { ErreurLecture, type CompteLu, type OperationLue, type ReleveLu } from './types'
import { estimerPaiements, REGLE_ESTIMATION } from './estimation'
import { defairePaiement, defaireVentilation, REGLE_VENTILATION } from './ventilation'
import { enregistrerAmazon, lireAmazon } from '../documents/amazon'
import { apresLecture, type OptionsPiece } from '../documents/pieces'

export type Doc = typeof s.document.$inferSelect
type Op = typeof s.operation.$inferSelect

const maintenant = () => new Date().toISOString()
const sha256 = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex')
const court = (texte: string) => crypto.createHash('sha256').update(texte).digest('hex').slice(0, 20)

/** Priorité des sources : relevé PDF > export Excel ou CSV > capture. */
export const PRIORITE: Record<string, number> = { releve_compte: 3, releve_carte: 3, releve_pret: 3, placement: 3, export: 2, capture: 1 }

// 1. Reçu ---------------------------------------------------------------------------------------------------

export function recevoir(
  bd: BD,
  f: { octets: Uint8Array; nom: string; mime?: string; deposePar: string | null; source?: 'depot' | 'partage'; recuLe?: string },
): { id: string; deja: boolean; nom: string } {
  const empreinte = sha256(f.octets)
  const existant = bd.select().from(s.document).where(eq(s.document.sha256, empreinte)).get()
  if (existant) return { id: existant.id, deja: true, nom: existant.nomOriginal }
  const id = crypto.randomUUID()
  const genre = genreDe(f.nom, f.mime ?? '', f.octets)
  const ext = path.extname(f.nom).toLowerCase().replace(/[^.a-z0-9]/g, '') || `.${genre}`
  const relatif = path.join('archive', 'entrant', `${id}${ext}`)
  const absolu = path.join(dossierDonnees(), relatif)
  fs.mkdirSync(path.dirname(absolu), { recursive: true })
  fs.writeFileSync(absolu, f.octets)
  const quand = f.recuLe ?? maintenant()
  bd.transaction((tx) => {
    tx.insert(s.document)
      .values({ id, sha256: empreinte, nomOriginal: f.nom, mime: f.mime ?? null, taille: f.octets.length, genre, cheminArchive: relatif, source: f.source ?? 'depot', deposePar: f.deposePar, recuLe: quand })
      .run()
    tx.insert(s.tache).values({ type: 'lire_document', documentId: id, creeLe: quand }).run()
  })
  return { id, deja: false, nom: f.nom }
}

// 2 à 5. Reconnu, lu, masqué, contrôlé ------------------------------------------------------------------------

const RAISON_NON_LU: Record<string, string> = {
  xls: 'Ancien format Excel (.xls) : enregistrez-le en .xlsx ou en CSV, puis déposez-le de nouveau.',
  inconnu: 'Format de fichier inconnu. Il est gardé.',
}
const SANS_CLE = 'Gardé. Boussole ne le lit pas seule : ajoutez la clé Claude dans Réglages › Claude et il sera lu.'

export type Options = { appeler?: Appeler } & OptionsPiece

export async function traiterDocument(bd: BD, id: string, options: Options = {}): Promise<Doc> {
  const d = bd.select().from(s.document).where(eq(s.document.id, id)).get()
  if (!d) throw new Error(`Document introuvable : ${id}`)
  bd.update(s.document).set({ statut: 'en_lecture' }).where(eq(s.document.id, id)).run()
  const octets = new Uint8Array(fs.readFileSync(path.join(dossierDonnees(), d.cheminArchive)))
  let contenu: Awaited<ReturnType<typeof extraire>>
  try {
    contenu = await extraire(d.genre as Parameters<typeof extraire>[0], octets, d.nomOriginal)
  } catch (e) {
    // PDF protégé ou mal formé pour pdf.js : aucun lecteur local, mais Claude peut encore essayer.
    if (d.genre !== 'pdf') throw e
    contenu = { genre: 'inconnu' }
  }
  const pages = contenu.genre === 'pdf' ? contenu.pages.length : null
  // Lot 4 : l'historique de commandes Amazon (CSV) enrichit les dépenses, sans IA et sans créer d'opérations.
  const amazon = lireAmazon(contenu)
  if (amazon) {
    const resume = enregistrerAmazon(bd, id, amazon)
    bd.update(s.document).set({ statut: 'reference', lecteur: 'amazon', institution: 'Amazon', typeDocument: 'achat_detail', dateReleve: d.recuLe.slice(0, 10), pages, raison: null, confiance: 1, lu: { lecteur: 'amazon', institution: 'Amazon', typeDocument: 'reference', dateReleve: d.recuLe.slice(0, 10), comptes: [], avertissements: [], resume, faits: [] } satisfies ReleveLu, traiteLe: maintenant() }).where(eq(s.document.id, id)).run()
    inscrire(bd, { qui: d.deposePar ?? 'systeme', action: 'lire', entite: 'piece', entiteId: id, avant: null, apres: { genre: 'achat_detail' }, resume: `${d.nomOriginal} : ${resume}` })
    return lire(bd, id)
  }
  const lecteur = reconnaitre(contenu)
  const lecteurId = lecteur?.id ?? LECTEUR_CLAUDE.id
  let lu: ReleveLu
  try {
    if (lecteur) lu = masquer(lecteur.lire(contenu))
    else {
      const r = await lireParClaude(bd, d, octets, options.appeler)
      if (typeof r === 'string') {
        bd.update(s.document).set({ statut: 'non_lu', pages, raison: r, traiteLe: maintenant() }).where(eq(s.document.id, id)).run()
        return lire(bd, id)
      }
      lu = masquer(r)
    }
  } catch (e) {
    if (!(e instanceof ErreurLecture)) throw e
    const nom = lecteur?.nom ?? LECTEUR_CLAUDE.nom
    bd.transaction((tx) => {
      tx.update(s.document).set({ statut: 'a_verifier', pages, lecteur: lecteurId, raison: `Lecture impossible : ${e.message}`, traiteLe: maintenant() }).where(eq(s.document.id, id)).run()
      ouvrirCas(tx as unknown as BD, { type: 'lecture', documentId: id, titre: `${d.nomOriginal} n’a pas pu être lu`, detail: `${nom} : ${e.message}` })
    })
    return lire(bd, id)
  }
  const controles = controler(lu)
  const debut = lu.comptes.map((c) => c.periode.debut).sort()[0] ?? null
  const fin = lu.comptes.map((c) => c.periode.fin).sort().pop() ?? null
  const confiance = lecteurId === LECTEUR_CLAUDE.id ? 0.9 : lu.typeDocument === 'export' ? 0.85 : 1
  bd.update(s.document)
    .set({ lecteur: lecteurId, institution: lu.institution || null, typeDocument: lu.typeDocument, dateReleve: lu.dateReleve, periodeDebut: debut, periodeFin: fin, pages, lu, controles, confiance, traiteLe: maintenant() })
    .where(eq(s.document.id, id))
    .run()
  ranger(bd, id, lu)
  if (lu.typeDocument === 'reference' || !lu.comptes.length) {
    // Rien à publier : le document est gardé avec ce qu'il dit (résumé et faits), consultable depuis Déposer.
    bd.update(s.document).set({ statut: 'reference', raison: null }).where(eq(s.document.id, id)).run()
    await apresLecture(bd, id, octets, { appelerPiece: options.appelerPiece, rejeu: !!options.appeler }) // lot 4 : facture, police, taxes, reçu
    return lire(bd, id)
  }
  publier(bd, id, d.deposePar ?? 'systeme')
  await apresLecture(bd, id, octets, { appelerPiece: options.appelerPiece, rejeu: !!options.appeler }) // lot 4 : positions d'un placement
  return lire(bd, id)
}

/** Lecture par Claude ; renvoie la raison de ne pas lire (texte) quand il ne faut pas l'appeler. */
async function lireParClaude(bd: BD, d: Doc, octets: Uint8Array, appeler?: Appeler): Promise<ReleveLu | string> {
  if (d.genre !== 'pdf' && d.genre !== 'image' && d.genre !== 'csv') return RAISON_NON_LU[d.genre] ?? RAISON_NON_LU.inconnu
  const cle = lireCle()
  if (!cle && !appeler) return SANS_CLE
  const b = bloc({ octets, genre: d.genre, mime: d.mime, nom: d.nomOriginal })
  if (typeof b === 'string') return b
  const max = plafond(bd)
  if (depenseDuMois(bd) >= max) return `Gardé : le plafond de Claude pour ce mois (${max} $ US) est atteint. Relevez-le dans Réglages › Claude, ou il sera lu le mois prochain.`
  const m = modele(bd)
  let r: Awaited<ReturnType<Appeler>>
  try {
    r = await (appeler ?? appelerAvecCle(cle!))({ modele: m, systeme: CONSIGNES, contenu: [b, { type: 'text', text: `Fichier : ${d.nomOriginal}. Lis ce document.` }] })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      noterAppel(bd, d.id, m, 0, 0, 'erreur')
      return 'Gardé : Anthropic a refusé la clé Claude. Vérifiez-la dans Réglages › Claude, puis relancez la lecture.'
    }
    if (e instanceof Anthropic.BadRequestError) {
      noterAppel(bd, d.id, m, 0, 0, 'erreur')
      throw new ErreurLecture('Claude n’a pas pu ouvrir ce fichier (abîmé, protégé par un mot de passe ou trop de pages ?)')
    }
    throw e // réseau, limite de débit, panne : la file réessaie
  }
  noterAppel(bd, d.id, r.modeleServi, r.entree, r.sortie, r.arret === 'refusal' ? 'refus' : r.lecture ? 'ok' : 'erreur')
  if (r.arret === 'refusal') throw new ErreurLecture('Claude a refusé de lire ce document')
  if (r.arret === 'max_tokens') throw new ErreurLecture('document trop long pour une seule lecture')
  if (!r.lecture) throw new ErreurLecture('réponse de Claude incomplète')
  return versReleve(r.lecture, d.recuLe.slice(0, 10))
}

function noterAppel(bd: BD, documentId: string, m: string, entree: number, sortie: number, resultat: 'ok' | 'refus' | 'erreur') {
  bd.insert(s.appelIa).values({ quand: maintenant(), documentId, modele: m, entree, sortie, coutMicro: cout(m, entree, sortie), resultat }).run()
}

const lire = (bd: BD, id: string) => bd.select().from(s.document).where(eq(s.document.id, id)).get()!

/** Range l'original : archive/2026/BN carte ··0002/2026-11-24 BN carte ··0002.pdf. Le nom d'origine reste dans la base. */
function ranger(bd: BD, id: string, lu: ReleveLu) {
  const d = lire(bd, id)
  const c = lu.comptes[0]
  const types = lu.comptes.map((x) => x.type).filter((v, i, a) => a.indexOf(v) === i).join('+')
  const nom = [lu.institution, types || lu.typeDocument, lu.comptes.length === 1 && c.derniers4 ? `··${c.derniers4}` : '']
    .filter(Boolean)
    .join(' ')
    .replace(/[\\/:*?"<>|]/g, '-')
  const ext = path.extname(d.cheminArchive)
  let relatif = path.join('archive', lu.dateReleve.slice(0, 4), nom, `${lu.dateReleve} ${nom}${ext}`)
  if (relatif === d.cheminArchive) return
  if (fs.existsSync(path.join(dossierDonnees(), relatif))) relatif = relatif.replace(ext, ` (${id.slice(0, 8)})${ext}`)
  fs.mkdirSync(path.dirname(path.join(dossierDonnees(), relatif)), { recursive: true })
  fs.renameSync(path.join(dossierDonnees(), d.cheminArchive), path.join(dossierDonnees(), relatif))
  bd.update(s.document).set({ cheminArchive: relatif }).where(eq(s.document.id, id)).run()
}

// « À vérifier » ----------------------------------------------------------------------------------------------

export function ouvrirCas(bd: BD, c: { type: (typeof s.TYPES_A_VERIFIER)[number]; documentId?: string; operationId?: string; titre: string; detail?: string; donnees?: unknown }) {
  // Un même cas ouvert n'est jamais dupliqué (même document, même type, mêmes données).
  const ouverts = bd
    .select()
    .from(s.aVerifier)
    .where(and(eq(s.aVerifier.type, c.type), c.documentId ? eq(s.aVerifier.documentId, c.documentId) : isNull(s.aVerifier.documentId), isNull(s.aVerifier.resoluLe)))
    .all()
  if (ouverts.some((o) => JSON.stringify(o.donnees ?? null) === JSON.stringify(c.donnees ?? null) && o.operationId === (c.operationId ?? null))) return
  bd.insert(s.aVerifier)
    .values({ id: crypto.randomUUID(), type: c.type, documentId: c.documentId ?? null, operationId: c.operationId ?? null, titre: c.titre, detail: c.detail ?? null, donnees: c.donnees ?? null, creeLe: maintenant() })
    .run()
}

export function resoudreCas(bd: BD, casId: string, resolution: string, qui: string) {
  bd.update(s.aVerifier).set({ resoluLe: maintenant(), resolution, resoluPar: qui }).where(eq(s.aVerifier.id, casId)).run()
}

// Comptes ---------------------------------------------------------------------------------------------------

const nomNorm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const INSTITUTIONS: Record<string, RegExp> = { BN: /nationale|\bbn\b|\bbnc\b|\bnbc\b/i, RBC: /rbc|royale/i }

export function trouverCompte(bd: BD, institution: string, c: CompteLu): string | null {
  const memeInst = (x: { institution: string }) => !institution || !INSTITUTIONS[institution] || INSTITUTIONS[institution].test(x.institution)
  if (!c.derniers4) {
    // Sans numéro visible (placement, capture) : même institution, même type et même nom, sans hésitation possible.
    // Deux comptes de courtage de la même banque (courtage en direct, régime d'actions de l'employeur) ne se confondent pas.
    const sans = bd.select().from(s.compte).where(and(isNull(s.compte.derniers4), eq(s.compte.type, TYPE_COMPTE[c.type]))).all().filter(memeInst)
    const memeNom = c.libelle ? sans.filter((x) => nomNorm(x.nom) === nomNorm(c.libelle)) : sans
    if (memeNom.length === 1) return memeNom[0].id
    // Le même document reçu deux fois sous des noms un peu différents : même solde, au cent, le même jour.
    if (c.soldeClotureCents == null) return null
    const memeSolde = sans.filter((x) => bd.select().from(s.solde).where(and(eq(s.solde.compteId, x.id), eq(s.solde.date, c.periode.fin), eq(s.solde.soldeCents, c.soldeClotureCents!))).get())
    return memeSolde.length === 1 ? memeSolde[0].id : null
  }
  const candidats = bd.select().from(s.compte).where(eq(s.compte.derniers4, c.derniers4)).all()
  const parInst = candidats.filter(memeInst)
  const choix = parInst.length ? parInst : candidats
  if (choix.length) return choix[0].id
  // Une carte peut avoir été saisie avec le numéro d'une des cartes plutôt que celui du compte.
  const cartes = [...new Set(c.operations.map((o) => o.carte4).filter(Boolean))] as string[]
  for (const c4 of cartes) {
    const x = bd.select().from(s.compte).where(and(eq(s.compte.derniers4, c4), eq(s.compte.type, 'carte'))).get()
    if (x) return x.id
  }
  return null
}

export const TYPE_COMPTE: Record<CompteLu['type'], (typeof s.TYPES_COMPTE)[number]> = {
  cheques: 'cheques',
  epargne: 'cheques',
  carte: 'carte',
  marge: 'marge',
  hypotheque: 'hypotheque',
  pret: 'pret',
  reer: 'reer',
  celi: 'celi',
  reee: 'reee',
  cri: 'cri',
  courtage: 'courtage',
  rente: 'rente',
}

// 6 à 8. Recoupé, classé, publié --------------------------------------------------------------------------------

/**
 * Publie un document lu : ses opérations entrent toutes d'un coup, avec les soldes d'ouverture et de clôture.
 * Retenu (statut « à vérifier ») si un solde ne balance pas ou si un compte est inconnu.
 */
export function publier(bd: BD, id: string, qui: string, options: { malgreEcart?: boolean; compteId?: string } = {}): { publie: boolean; nouvelles: number; connues: number } {
  const d = lire(bd, id)
  const lu = d.lu as ReleveLu | null
  const controles = (d.controles ?? []) as ControleCompte[]
  if (!lu) throw new Error('Document pas encore lu')
  if (!options.malgreEcart && !balance(controles)) {
    bd.transaction((tx) => {
      tx.update(s.document).set({ statut: 'a_verifier', raison: 'Un solde ne balance pas' }).where(eq(s.document.id, id)).run()
      const ko = controles.filter((c) => c.ecartCents)
      ouvrirCas(tx as unknown as BD, {
        type: 'solde',
        documentId: id,
        titre: `${d.nomOriginal} ne balance pas`,
        detail: ko.map((c) => `Compte ··${c.derniers4} : solde d’ouverture + opérations − solde de clôture = ${((c.ecartCents ?? 0) / 100).toFixed(2).replace('.', ',')} $`).join(' · '),
      })
    })
    return { publie: false, nouvelles: 0, connues: 0 }
  }
  // Un document à un seul compte associé à la main (placement sans numéro visible) : ce compte-là.
  const comptes = lu.comptes.map((c) => (options.compteId && lu.comptes.length === 1 ? options.compteId : trouverCompte(bd, lu.institution, c)))
  const inconnus = lu.comptes.filter((_, i) => !comptes[i])
  if (inconnus.length) {
    bd.transaction((tx) => {
      tx.update(s.document).set({ statut: 'a_verifier', raison: 'Compte inconnu' }).where(eq(s.document.id, id)).run()
      for (const c of inconnus)
        ouvrirCas(tx as unknown as BD, {
          type: 'compte_inconnu',
          documentId: id,
          titre: `Compte ··${c.derniers4 || '?'} inconnu`,
          detail: `${lu.institution ? lu.institution + ', ' : ''}${c.libelle}. Créez-le, ou dites à quel compte il correspond.`,
          donnees: { derniers4: c.derniers4, type: TYPE_COMPTE[c.type], institution: lu.institution, libelle: c.libelle },
        })
    })
    return { publie: false, nouvelles: 0, connues: 0 }
  }

  return bd.transaction((tx) => {
    const t = tx as unknown as BD
    const priorite = PRIORITE[lu.typeDocument] ?? 2
    const confiance = lu.typeDocument === 'export' ? 0.85 : 1
    let nouvelles = 0
    let connues = 0
    const inserees: string[] = []
    lu.comptes.forEach((c, i) => {
      const compteId = comptes[i]!
      const typeCompte = t.select({ type: s.compte.type }).from(s.compte).where(eq(s.compte.id, compteId)).get()!.type
      const r = enregistrerOperations(t, { documentId: id, compteId, typeCompte, c, priorite, confiance, deposePar: d.deposePar })
      nouvelles += r.nouvelles
      connues += r.connues
      inserees.push(...r.ids)
      // Soldes : la veille du début (ouverture) et la fin (clôture).
      const soldes: [string, number | null][] = [
        [ajouterJours(c.periode.debut, -1), c.soldeOuvertureCents],
        [c.periode.fin, c.soldeClotureCents],
      ]
      for (const [date, cents] of soldes) {
        if (cents == null) continue
        t.insert(s.solde).values({ compteId, date, soldeCents: cents, documentId: id }).onConflictDoUpdate({ target: [s.solde.compteId, s.solde.date], set: { soldeCents: cents, documentId: id } }).run()
      }
    })
    recouperVirements(t, inserees)
    estimerPaiements(t) // coupes exactes d'abord, puis estimées d'après les réglages des dettes
    if (nouvelles) demanderClassement(t) // les nouveaux marchands sont demandés à Claude, une fois, en arrière-plan
    t.update(s.document)
      .set({ statut: 'publie', raison: nouvelles === 0 && connues > 0 ? 'Toutes ses opérations étaient déjà connues (le même relevé déposé deux fois ?)' : null })
      .where(eq(s.document.id, id))
      .run()
    // Les cas ouverts de ce document sont réglés par la publication.
    t.update(s.aVerifier).set({ resoluLe: maintenant(), resolution: 'publie', resoluPar: qui }).where(and(eq(s.aVerifier.documentId, id), isNull(s.aVerifier.resoluLe))).run()
    inscrire(t, {
      qui,
      action: 'publier',
      entite: 'document',
      entiteId: id,
      avant: null,
      apres: { nouvelles, connues, comptes: lu.comptes.map((c) => c.derniers4) },
      resume: `${d.nomOriginal} publié : ${nouvelles} opération(s)${connues ? `, ${connues} déjà connue(s)` : ''}${options.malgreEcart ? ', malgré un écart de solde' : ''}`,
    })
    return { publie: true, nouvelles, connues }
  })
}

type Nouvelle = OperationLue & { rang: number }

function enregistrerOperations(
  t: BD,
  p: { documentId: string; compteId: string; typeCompte: string; c: CompteLu; priorite: number; confiance: number; deposePar: string | null },
): { nouvelles: number; connues: number; ids: string[] } {
  // Rang dans le document : deux cafés identiques le même jour restent deux cafés.
  const vus = new Map<string, number>()
  const ops: Nouvelle[] = p.c.operations.map((o) => {
    const k = `${o.dateOperation}|${o.montantCents}`
    const rang = vus.get(k) ?? 0
    vus.set(k, rang + 1)
    return { ...o, rang }
  })
  // Doublons : seulement dans la période déjà couverte par une autre source du même compte.
  // Deux relevés de même rang dont les périodes se suivent sans se chevaucher n'ont aucune opération en commun :
  // deux passages de 4,50 $ au même café, l'un le 21 et l'autre le 23, de part et d'autre de la date du relevé, restent deux.
  const { debut, fin } = p.c.periode
  const existantes = t
    .select({ op: s.operation, du: s.document.periodeDebut, au: s.document.periodeFin })
    .from(s.operation)
    .innerJoin(s.document, eq(s.document.id, s.operation.documentId))
    .where(and(eq(s.operation.compteId, p.compteId), inArray(s.operation.statut, ['actif', 'ventile']), ne(s.operation.documentId, p.documentId), between(s.operation.dateOperation, ajouterJours(debut, -3), ajouterJours(fin, 3))))
    .all()
    .filter((x) => x.op.regleId !== REGLE_VENTILATION && x.op.regleId !== REGLE_ESTIMATION) // un paiement coupé se compare entier, pas par ses parts
    .filter((x) => x.op.prioriteSource !== p.priorite || !x.du || !x.au || !debut || (x.du <= fin && x.au >= debut))
    .map((x) => x.op)
  const paires = apparier(ops, existantes)
  let connues = 0
  let nouvelles = 0
  const ids: string[] = []
  ops.forEach((o, i) => {
    const ancienne = paires.get(i)
    if (ancienne && ancienne.prioriteSource >= p.priorite) {
      connues++
      return
    }
    const id = court(`${p.documentId}|${p.compteId}|${o.dateOperation}|${o.montantCents}|${o.rang}`)
    const classe = ancienne?.categorieId
      ? { categorieId: ancienne.categorieId, nature: ancienne.nature, marchandId: ancienne.marchandId }
      : classer(t, o, p.typeCompte)
    t.insert(s.operation)
      .values({
        id,
        compteId: p.compteId,
        documentId: p.documentId,
        rang: o.rang,
        dateOperation: o.dateOperation,
        dateInscription: o.dateInscription ?? null,
        montantCents: o.montantCents,
        deviseOrigine: o.deviseOrigine ?? null,
        montantOrigineCents: o.montantOrigineCents ?? null,
        descriptionMasquee: o.description,
        carte4: o.carte4 ?? null,
        prioriteSource: p.priorite,
        empreinte: court(`${p.compteId}|${o.dateOperation}|${o.montantCents}|${o.rang}`),
        confiance: p.confiance,
        deposePar: p.deposePar,
        note: ancienne?.note ?? null,
        bienId: ancienne?.bienId ?? null,
        ...classe,
      })
      .run()
    if (ancienne) {
      if (ancienne.statut === 'ventile') defairePaiement(t, ancienne.id) // la nouvelle source sera coupée à son tour
      // La meilleure source remplace l'autre et reprend vos corrections.
      t.update(s.operation).set({ statut: 'remplace', parentId: id }).where(eq(s.operation.id, ancienne.id)).run()
      connues++
    } else nouvelles++
    ids.push(id)
  })
  return { nouvelles, connues, ids }
}

/**
 * Appariement un pour un sur le montant au cent et la date (3 jours au plus, date d'achat ou d'inscription).
 * L'écart de dates le plus petit l'emporte ; la description ne sert qu'à départager.
 */
export function apparier(nouvelles: Nouvelle[], existantes: Op[]): Map<number, Op> {
  const candidats: { i: number; op: Op; ecart: number; proche: number }[] = []
  nouvelles.forEach((n, i) => {
    for (const e of existantes) {
      if (e.montantCents !== n.montantCents) continue
      const dn = [n.dateOperation, n.dateInscription].filter(Boolean) as string[]
      const de = [e.dateOperation, e.dateInscription].filter(Boolean) as string[]
      const ecart = Math.min(...dn.flatMap((a) => de.map((b) => Math.abs(ecartJours(a, b)))))
      if (ecart > 3) continue
      candidats.push({ i, op: e, ecart, proche: similarite(n.description, e.descriptionMasquee) })
    }
  })
  candidats.sort((a, b) => a.ecart - b.ecart || b.proche - a.proche)
  const res = new Map<number, Op>()
  const prises = new Set<string>()
  for (const c of candidats) {
    if (res.has(c.i) || prises.has(c.op.id)) continue
    res.set(c.i, c.op)
    prises.add(c.op.id)
  }
  return res
}

function similarite(a: string, b: string): number {
  const ma = new Set(cleMarchand(a).split(' '))
  const mb = cleMarchand(b).split(' ')
  return mb.filter((m) => m && ma.has(m)).length
}

/** Motifs connus, puis l'habitude du marchand. Sans catégorie : une sortie est une dépense, un crédit de carte un remboursement. */
function classer(t: BD, o: OperationLue, typeCompte: string): { categorieId: string | null; nature: s.Nature | null; marchandId: string | null; regleId?: string } {
  const m = motif(o.description, o.montantCents)
  if (m && m.transfert !== 'faible') return { categorieId: m.categorie, nature: m.nature, marchandId: null }
  if (m?.transfert === 'faible') return { categorieId: null, nature: null, marchandId: null } // tranché par l'appariement des virements
  const cle = cleMarchand(o.marchand ?? o.description)
  let marchandId: string | null = null
  let categorieId: string | null = null
  if (cle) {
    const m = marchandDe(t, cle)
    marchandId = m.id
    categorieId = m.categorieDefaut
  }
  const nature: s.Nature | null = categorieId
    ? (t.select({ n: s.categorie.nature }).from(s.categorie).where(eq(s.categorie.id, categorieId)).get()?.n ?? null)
    : o.montantCents < 0
      ? 'depense'
      : typeCompte === 'carte'
        ? 'remboursement'
        : null
  // Un crédit chez un marchand classé est un remboursement d'achat : il réduit sa catégorie.
  if (categorieId && o.montantCents > 0 && nature === 'depense') return { categorieId, nature: 'remboursement', marchandId, regleId: REGLE_MARCHAND }
  return { categorieId, nature, marchandId, ...(categorieId ? { regleId: REGLE_MARCHAND } : {}) }
}

/**
 * Virements entre vos comptes : montant égal et de signe opposé, 0 à 3 jours ouvrables d'écart, motif connu
 * d'au moins un côté. Les deux moitiés deviennent un transfert. Une moitié seule au motif sûr reste
 * « transfert présumé » (sans groupe) et se complète au dépôt suivant.
 */
export function recouperVirements(t: BD, ids: string[]) {
  for (const id of ids) {
    const op = t.select().from(s.operation).where(eq(s.operation.id, id)).get()
    if (!op || op.groupeTransfert || op.statut !== 'actif') continue
    const mo = motif(op.descriptionMasquee, op.montantCents)
    const candidats = t
      .select({ op: s.operation, type: s.compte.type })
      .from(s.operation)
      .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
      .where(
        and(
          ne(s.operation.compteId, op.compteId),
          eq(s.operation.montantCents, -op.montantCents),
          eq(s.operation.statut, 'actif'),
          isNull(s.operation.groupeTransfert),
          between(s.operation.dateOperation, ajouterJours(op.dateOperation, -5), ajouterJours(op.dateOperation, 5)),
        ),
      )
      .all()
      .filter((c) => ecartJoursOuvrables(c.op.dateOperation, op.dateOperation) <= 3)
      .filter((c) => mo?.transfert || motif(c.op.descriptionMasquee)?.transfert)
      .sort((a, b) => Math.abs(ecartJours(a.op.dateOperation, op.dateOperation)) - Math.abs(ecartJours(b.op.dateOperation, op.dateOperation)) || +!!motif(b.op.descriptionMasquee) - +!!motif(a.op.descriptionMasquee))
    const autre = candidats[0]
    if (!autre) continue
    const typeOp = t.select({ type: s.compte.type }).from(s.compte).where(eq(s.compte.id, op.compteId)).get()!.type
    const types = [typeOp, autre.type]
    const sortie = op.montantCents < 0 ? typeOp : autre.type
    const categorieId = types.includes('carte') ? 'paiement-carte' : sortie === 'marge' ? 'avance-marge' : types.some((x) => x === 'hypotheque' || x === 'pret') ? 'capital' : 'virement'
    const nature: s.Nature = categorieId === 'capital' ? 'capital' : 'transfert'
    const groupe = crypto.randomUUID()
    for (const x of [op.id, autre.op.id]) t.update(s.operation).set({ groupeTransfert: groupe, categorieId, nature, marchandId: null }).where(eq(s.operation.id, x)).run()
  }
}

// Retirer un document -------------------------------------------------------------------------------------------

/** Retire les opérations et les soldes d'un document publié ; l'original reste archivé. */
export function retirer(bd: BD, id: string, qui: string) {
  return bd.transaction((tx) => {
    const t = tx as unknown as BD
    const d = lire(t, id)
    const ops = t.select().from(s.operation).where(eq(s.operation.documentId, id)).all()
    for (const o of ops) {
      // Une ligne de capital qui part : le paiement qu'elle avait coupé redevient entier.
      if (o.groupeTransfert) defaireVentilation(t, o.groupeTransfert)
      if (o.groupeTransfert) t.update(s.operation).set({ groupeTransfert: null }).where(and(eq(s.operation.groupeTransfert, o.groupeTransfert), ne(s.operation.documentId, id), eq(s.operation.categorieId, 'capital'))).run()
      if (o.groupeTransfert)
        t.update(s.operation).set({ groupeTransfert: null, categorieId: null, nature: null }).where(and(eq(s.operation.groupeTransfert, o.groupeTransfert), ne(s.operation.documentId, id))).run()
      // Une opération remplacée par celle-ci redevient active.
      t.update(s.operation).set({ statut: 'actif', parentId: null }).where(eq(s.operation.parentId, o.id)).run()
    }
    for (const o of ops) t.delete(s.operationEtiquette).where(eq(s.operationEtiquette.operationId, o.id)).run()
    t.delete(s.operation).where(eq(s.operation.documentId, id)).run()
    t.delete(s.solde).where(eq(s.solde.documentId, id)).run()
    t.update(s.document).set({ statut: 'retire' }).where(eq(s.document.id, id)).run()
    t.update(s.aVerifier).set({ resoluLe: maintenant(), resolution: 'retire', resoluPar: qui }).where(and(eq(s.aVerifier.documentId, id), isNull(s.aVerifier.resoluLe))).run()
    inscrire(t, { qui, action: 'retirer', entite: 'document', entiteId: id, avant: { statut: d.statut }, apres: { statut: 'retire', operations: ops.length }, resume: `${d.nomOriginal} retiré : ${ops.length} opération(s) enlevée(s)` })
    return ops.length
  })
}

/** Remet un document dans la file : il sera relu avec les lecteurs d'aujourd'hui. */
export function relire(bd: BD, id: string, qui: string) {
  const d = lire(bd, id)
  if (d.statut === 'publie') retirer(bd, id, qui)
  bd.transaction((tx) => {
    tx.update(s.document).set({ statut: 'recu', raison: null }).where(eq(s.document.id, id)).run()
    tx.update(s.aVerifier).set({ resoluLe: maintenant(), resolution: 'relu', resoluPar: qui }).where(and(eq(s.aVerifier.documentId, id), isNull(s.aVerifier.resoluLe))).run()
    tx.insert(s.tache).values({ type: 'lire_document', documentId: id, creeLe: maintenant() }).run()
  })
}
