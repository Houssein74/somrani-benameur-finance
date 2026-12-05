// Le rejeu des 12 mois : tous les relevés d'un dossier entrent dans une base neuve par le même chemin
// qu'un dépôt (lecture, masquage, contrôle, doublons, virements), puis on mesure ce qui tient.
// Critère bloquant : chaque relevé balance au cent. Le reste (trous, virements seuls, écarts avec les
// classeurs) forme des listes à trancher ensemble. Rien ici n'écrit dans la vraie base.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import type { ControleCompte } from '../ingestion/controle'
import type { Appeler } from '../ingestion/lecteurs/claude'
import { masquerTexte } from '../ingestion/masquage'
import { publier, recevoir, traiterDocument, trouverCompte, TYPE_COMPTE } from '../ingestion/pipeline'
import { REGLE_VENTILATION } from '../ingestion/ventilation'
import { ajouterJours, ecartJours } from '../ingestion/texte'
import type { ReleveLu } from '../ingestion/types'
import { COMPTES_DU_FLUX, estDepense, estRevenu } from '../ledger/definitions'
import { categorieClasseur, natureClasseur, type LigneClasseur } from './classeur'

export type OptionsRejeu = {
  releves: string
  classeur?: LigneClasseur[]
  appeler?: Appeler
  du: string // premier jour de la période étudiée, AAAA-MM-JJ
  au: string // dernier jour
  journal?: (m: string) => void
}

export type Verdict = 'balance' | 'ecart' | 'non_controle' | 'reference' | 'non_lu' | 'echec' | 'doublon'

export type DocRejeu = {
  fichier: string
  verdict: Verdict
  statut: string
  lecteur: string | null
  institution: string | null
  type: string | null
  dateReleve: string | null
  periode: string | null
  comptes: { derniers4: string; type: string; ouverture: number | null; operations: number; cloture: number | null; ecart: number | null; nb: number }[]
  raison: string | null
  resume: string | null
}

export type Maillon = { du: string; au: string; ouverture: number | null; cloture: number | null; fichier: string }
export type Rupture = { apres: string; avant: string; type: 'trou' | 'trou_sans_mouvement' | 'solde_different' | 'chevauchement'; detail: string }
export type CompteRejeu = {
  id: string
  nom: string
  type: string
  maillons: Maillon[]
  ruptures: Rupture[]
  debut: string | null
  fin: string | null
  soldeDebut: number | null
  soldeFin: number | null
  sommeOperations: number
  ecart: number | null // variation des soldes − somme des opérations publiées
  operations: number
}

export type OpListe = { date: string; compte: string; montant: number; description: string; categorie: string | null }
export type Mois = { mois: string; revenus: number; depenses: number; epargneCapital: number; transfertsSeuls: number; nonClasse: number; flux: number; operations: number }
export type Comparaison = {
  lignes: number
  appariees: number
  classeurSeul: (LigneClasseur & { pourquoi: string })[]
  boussoleSeul: OpListe[]
  natures: { date: string; description: string; montant: number; classeur: string; boussole: string; categorieClasseur: string }[]
  parMois: { mois: string; revenusClasseur: number; revenusBoussole: number; depensesClasseur: number; depensesBoussole: number }[]
  comptes: string[]
  paires: { ligne: LigneClasseur; opId: string }[]
}

export type ResultatRejeu = {
  du: string
  au: string
  fichiers: number
  documents: DocRejeu[]
  comptes: CompteRejeu[]
  virements: { groupes: number; seuls: OpListe[] }
  mois: Mois[]
  sansCategorie: { nombre: number; montant: number; exemples: OpListe[] }
  comparaison: Comparaison | null
  reprises: { operations: number; marchands: number }
  numerosVisibles: string[]
  empreinte: string
  operations: number
}

const IGNORES = /^(~\$|\.|desktop\.ini$|thumbs\.db$)/i
export function listerFichiers(d: string): string[] {
  return fs
    .readdirSync(d, { withFileTypes: true })
    .filter((e) => !IGNORES.test(e.name))
    .flatMap((e) => (e.isDirectory() ? listerFichiers(path.join(d, e.name)) : [path.join(d, e.name)]))
    .sort()
}

const NOM_INSTITUTION: Record<string, string> = { BN: 'Banque Nationale', RBC: 'RBC Banque Royale' }

/** Crée, pour le rejeu, chaque compte qu'un relevé nomme et que la base ne connaît pas encore. */
function creerComptes(bd: BD, lu: ReleveLu) {
  for (const c of lu.comptes) {
    if (trouverCompte(bd, lu.institution, c)) continue
    const type = TYPE_COMPTE[c.type]
    const base = [lu.institution || 'autre', type, c.derniers4 || c.libelle].join('-')
    const id = 'rejeu-' + base.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
    bd.insert(s.compte)
      .values({ id, institution: NOM_INSTITUTION[lu.institution] ?? (lu.institution || 'Autre'), nom: c.libelle || type, type, derniers4: c.derniers4 || null })
      .onConflictDoNothing()
      .run()
  }
}

export async function rejouer(bd: BD, o: OptionsRejeu): Promise<ResultatRejeu> {
  const dire = o.journal ?? (() => {})
  const fichiers = listerFichiers(o.releves)
  const docs = new Map<string, string>() // id du document → chemin relatif
  const doublons: DocRejeu[] = []

  // 1. Reçus et lus, un par un, comme au dépôt.
  for (const [i, f] of fichiers.entries()) {
    const rel = path.relative(o.releves, f).split(path.sep).join('/')
    // Reçu le jour où le fichier a été enregistré : une capture d'écran sans date prend ce jour-là, d'un rejeu à l'autre.
    const recuLe = fs.statSync(f).mtime.toISOString()
    const r = recevoir(bd, { octets: new Uint8Array(fs.readFileSync(f)), nom: path.basename(f), deposePar: 'houssein', recuLe })
    if (r.deja) {
      doublons.push({ ...vide(rel), verdict: 'doublon', raison: `Même fichier que ${docs.get(r.id) ?? r.nom}` })
      continue
    }
    docs.set(r.id, rel)
    dire(`[${i + 1}/${fichiers.length}] ${rel}`)
    try {
      await traiterDocument(bd, r.id, { appeler: o.appeler })
    } catch (e) {
      bd.update(s.document).set({ statut: 'echec', raison: `Erreur technique : ${(e as Error).message}` }).where(eq(s.document.id, r.id)).run()
    }
    // Lu ici même : sa tâche est faite, rien ne doit la reprendre plus tard.
    bd.update(s.tache).set({ etat: 'faite', fin: new Date().toISOString() }).where(and(eq(s.tache.documentId, r.id), eq(s.tache.etat, 'attente'))).run()
  }

  // 2. Les comptes : créés d'après les relevés eux-mêmes, puis chaque relevé retenu est publié, du plus ancien au plus récent.
  // Du plus ancien au plus récent ; à date égale, dans l'ordre des fichiers, pour que deux rejeux donnent le même résultat.
  const lus = bd
    .select()
    .from(s.document)
    .where(inArray(s.document.id, [...docs.keys()]))
    .all()
    .sort((a, b) => (a.dateReleve ?? '').localeCompare(b.dateReleve ?? '') || (a.periodeDebut ?? '').localeCompare(b.periodeDebut ?? '') || docs.get(a.id)!.localeCompare(docs.get(b.id)!))
  // Un relevé après l'autre : les soldes déjà publiés aident à reconnaître un compte sans numéro.
  for (const d of lus) {
    if (d.lu && d.statut !== 'reference') creerComptes(bd, d.lu as ReleveLu)
    if (d.statut === 'a_verifier' && d.raison === 'Compte inconnu') publier(bd, d.id, 'houssein')
  }

  // 3. Les mesures.
  const documents = [...bd.select().from(s.document).where(inArray(s.document.id, [...docs.keys()])).all().map((d) => versDoc(d, docs.get(d.id)!)), ...doublons].sort((a, b) =>
    a.fichier.localeCompare(b.fichier),
  )
  const comptes = mesurerComptes(bd)
  // 3a. D'abord avec les seules règles de Boussole ; puis vos choix du classeur sont repris là où elle n'avait rien décidé.
  // Le classeur compte un paiement d'hypothèque entier : on le compare entier, pas par ses parts capital et intérêts.
  const commeLeClasseur = () => operationsActives(bd).filter((x) => x.regle !== REGLE_VENTILATION && x.regle !== 'estimation')
  const avant = o.classeur?.length ? comparer(o.classeur, commeLeClasseur()) : null
  const reprises = avant ? reprendreCategories(bd, avant.paires) : { operations: 0, marchands: 0 }
  // 3b. La comparaison montrée est celle d'après : il n'y reste que les vrais désaccords.
  const comparaison = o.classeur?.length ? comparer(o.classeur, commeLeClasseur()) : null
  const ops = operationsActives(bd).filter((x) => x.statut === 'actif')
  const res: ResultatRejeu = {
    du: o.du,
    au: o.au,
    fichiers: fichiers.length,
    documents,
    comptes,
    virements: virements(bd, ops),
    mois: parMois(ops, o.du, o.au),
    sansCategorie: sansCategorie(ops, o.du, o.au),
    comparaison,
    reprises,
    numerosVisibles: numerosVisibles(bd),
    empreinte: empreinte(bd),
    operations: ops.length,
  }
  return res
}

const vide = (fichier: string): DocRejeu => ({ fichier, verdict: 'non_lu', statut: '', lecteur: null, institution: null, type: null, dateReleve: null, periode: null, comptes: [], raison: null, resume: null })

function versDoc(d: typeof s.document.$inferSelect, fichier: string): DocRejeu {
  const lu = d.lu as ReleveLu | null
  const cs = (d.controles ?? []) as ControleCompte[]
  const controles = cs.filter((c) => c.ecartCents != null)
  const verdict: Verdict =
    d.statut === 'echec'
      ? 'echec'
      : d.statut === 'non_lu' || !lu
        ? d.statut === 'a_verifier'
          ? 'echec'
          : 'non_lu'
        : d.statut === 'reference'
          ? 'reference'
          : controles.some((c) => c.ecartCents !== 0)
            ? 'ecart'
            : controles.length
              ? 'balance'
              : 'non_controle'
  return {
    fichier,
    verdict,
    statut: d.statut,
    lecteur: d.lecteur,
    institution: d.institution,
    type: d.typeDocument,
    dateReleve: d.dateReleve,
    periode: d.periodeDebut && d.periodeFin ? `${d.periodeDebut} → ${d.periodeFin}` : null,
    comptes: cs.map((c, i) => ({ derniers4: c.derniers4, type: lu?.comptes[i]?.type ?? '', ouverture: c.ouvertureCents, operations: c.sommeCents, cloture: c.clotureCents, ecart: c.ecartCents, nb: c.nbOperations })),
    raison: d.raison,
    resume: lu?.resume ?? null,
  }
}

type OpActive = { id: string; compteId: string; compte: string; typeCompte: string; date: string; montant: number; description: string; categorieId: string | null; categorie: string | null; nature: s.Nature | null; groupe: string | null; statut: string; regle: string | null }

function operationsActives(bd: BD): OpActive[] {
  return bd
    .select({
      id: s.operation.id,
      compteId: s.operation.compteId,
      compte: sql<string>`${s.compte.institution} || ' ' || ${s.compte.nom} || coalesce(' ··' || ${s.compte.derniers4}, '')`,
      typeCompte: s.compte.type,
      date: s.operation.dateOperation,
      montant: s.operation.montantCents,
      description: s.operation.descriptionMasquee,
      categorieId: s.operation.categorieId,
      categorie: s.categorie.nom,
      nature: s.operation.nature,
      groupe: s.operation.groupeTransfert,
      statut: s.operation.statut,
      regle: s.operation.regleId,
    })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .leftJoin(s.categorie, eq(s.categorie.id, s.operation.categorieId))
    .where(inArray(s.operation.statut, ['actif', 'ventile']))
    .orderBy(asc(s.operation.dateOperation), asc(s.operation.compteId), asc(s.operation.rang))
    .all()
}

const liste = (o: OpActive): OpListe => ({ date: o.date, compte: o.compte, montant: o.montant, description: o.description, categorie: o.categorie })

/** Compte par compte : la chaîne des relevés (chaque clôture doit être l'ouverture du suivant), puis la réconciliation. */
function mesurerComptes(bd: BD): CompteRejeu[] {
  const cs = bd.select().from(s.compte).orderBy(asc(s.compte.institution), asc(s.compte.type), asc(s.compte.nom)).all()
  const docs = bd.select().from(s.document).where(eq(s.document.statut, 'publie')).all()
  return cs.map((c) => {
    const maillons: Maillon[] = []
    for (const d of docs) {
      const lu = d.lu as ReleveLu
      lu.comptes.forEach((x) => {
        if (trouverCompte(bd, lu.institution, x) !== c.id) return
        maillons.push({ du: x.periode.debut, au: x.periode.fin, ouverture: x.soldeOuvertureCents, cloture: x.soldeClotureCents, fichier: d.nomOriginal })
      })
    }
    maillons.sort((a, b) => a.du.localeCompare(b.du) || a.au.localeCompare(b.au))
    const ruptures: Rupture[] = []
    for (let i = 1; i < maillons.length; i++) {
      const a = maillons[i - 1]
      const b = maillons[i]
      // Un document qui ne donne qu'un solde (placement trimestriel, relevé annuel, capture) n'est pas un maillon :
      // il n'y a rien à attendre entre deux d'entre eux.
      if (a.ouverture == null || b.ouverture == null) continue
      const memeSolde = a.cloture != null && b.ouverture != null && a.cloture === b.ouverture
      const lendemain = ajouterJours(a.au, 1)
      if (b.du < lendemain) ruptures.push({ apres: a.fichier, avant: b.fichier, type: 'chevauchement', detail: `${b.du} commence avant la fin du précédent (${a.au})` })
      else if (b.du > lendemain)
        ruptures.push({
          apres: a.fichier,
          avant: b.fichier,
          type: memeSolde ? 'trou_sans_mouvement' : 'trou',
          detail: `rien du ${lendemain} au ${ajouterJours(b.du, -1)}${memeSolde ? ' ; le solde n’a pas bougé (mois sans opérations ?)' : ''}`,
        })
      else if (a.cloture != null && b.ouverture != null && !memeSolde) ruptures.push({ apres: a.fichier, avant: b.fichier, type: 'solde_different', detail: `clôture ${a.cloture} ≠ ouverture ${b.ouverture}` })
    }
    const debut = maillons[0]?.du ?? null
    const fin = maillons.at(-1)?.au ?? null
    const soldeDebut = maillons[0]?.ouverture ?? null
    const soldeFin = maillons.at(-1)?.cloture ?? null
    const somme =
      debut && fin
        ? (bd
            .select({ t: sql<number>`coalesce(sum(${s.operation.montantCents}), 0)` })
            .from(s.operation)
            .innerJoin(s.document, eq(s.document.id, s.operation.documentId))
            .where(and(eq(s.operation.compteId, c.id), inArray(s.operation.statut, ['actif', 'remplace']), sql`${s.document.typeDocument} not in ('export', 'capture')`))
            .get()?.t ?? 0)
        : 0
    const n = bd.select({ n: sql<number>`count(*)` }).from(s.operation).where(and(eq(s.operation.compteId, c.id), eq(s.operation.statut, 'actif'))).get()?.n ?? 0
    return {
      id: c.id,
      nom: `${c.institution} ${c.nom}${c.derniers4 ? ` ··${c.derniers4}` : ''}`,
      type: c.type,
      maillons,
      ruptures,
      debut,
      fin,
      soldeDebut,
      soldeFin,
      sommeOperations: somme,
      ecart: soldeDebut != null && soldeFin != null ? soldeFin - soldeDebut - somme : null,
      operations: n,
    }
  })
}

const CATEGORIES_TRANSFERT = ['virement', 'paiement-carte', 'avance-marge', 'capital']

function virements(bd: BD, ops: OpActive[]) {
  const groupes = new Set(ops.filter((o) => o.groupe).map((o) => o.groupe)).size
  const seuls = ops.filter((o) => !o.groupe && o.categorieId && CATEGORIES_TRANSFERT.includes(o.categorieId)).map(liste)
  return { groupes, seuls }
}

function parMois(ops: OpActive[], du: string, au: string): Mois[] {
  const res = new Map<string, Mois>()
  for (let m = du.slice(0, 7); m <= au.slice(0, 7); m = ajouterJours(`${m}-28`, 7).slice(0, 7))
    res.set(m, { mois: m, revenus: 0, depenses: 0, epargneCapital: 0, transfertsSeuls: 0, nonClasse: 0, flux: 0, operations: 0 })
  for (const o of ops) {
    const m = res.get(o.date.slice(0, 7))
    if (!m || !(COMPTES_DU_FLUX as readonly string[]).includes(o.typeCompte)) continue
    m.operations++
    m.flux += o.montant
    if (estRevenu(o.nature)) m.revenus += o.montant
    else if (estDepense(o.nature) || o.nature === 'remboursement') m.depenses -= o.montant
    else if (o.nature === 'epargne' || o.nature === 'capital') m.epargneCapital -= o.montant
    else if (o.nature === 'transfert' && !o.groupe) m.transfertsSeuls += o.montant
    else if (!o.nature) m.nonClasse += o.montant
  }
  return [...res.values()]
}

function sansCategorie(ops: OpActive[], du: string, au: string) {
  const x = ops.filter((o) => o.date >= du && o.date <= au && !o.categorieId && (COMPTES_DU_FLUX as readonly string[]).includes(o.typeCompte))
  return { nombre: x.length, montant: x.reduce((t, o) => t + o.montant, 0), exemples: [...x].sort((a, b) => Math.abs(b.montant) - Math.abs(a.montant)).slice(0, 40).map(liste) }
}

/**
 * Chaque ligne du classeur cherche son opération : même montant au cent, 3 jours d'écart au plus, un pour un.
 * Les opérations de Boussole ne sont comparées que sur les comptes que le classeur couvre et sur sa période.
 */
export function comparer(classeur: LigneClasseur[], ops: OpActive[]): Comparaison {
  const dates = classeur.map((l) => l.date).sort()
  const [min, max] = [dates[0], dates.at(-1)!]
  const parMontant = new Map<number, number[]>()
  ops.forEach((o, j) => parMontant.set(o.montant, [...(parMontant.get(o.montant) ?? []), j]))
  const apparier = (memeCompte?: Map<string, string>) => {
    const candidats: { i: number; j: number; ecart: number }[] = []
    classeur.forEach((l, i) => {
      const voulu = memeCompte?.get(l.compte)
      for (const j of parMontant.get(l.montantCents) ?? []) {
        if (voulu && ops[j].compteId !== voulu) continue
        const e = Math.abs(ecartJours(l.date, ops[j].date))
        if (e <= 3) candidats.push({ i, j, ecart: e })
      }
    })
    candidats.sort((a, b) => a.ecart - b.ecart)
    const paire = new Map<number, number>()
    const prises = new Set<number>()
    for (const c of candidats) {
      if (paire.has(c.i) || prises.has(c.j)) continue
      paire.set(c.i, c.j)
      prises.add(c.j)
    }
    return { paire, prises }
  }
  // Un premier appariement au montant seul dit quel compte de Boussole est chaque compte du classeur (au vote) ;
  // le second n'apparie plus qu'avec ce compte : un achat de 42,95 $ ne se trompe plus de compte.
  const premier = apparier()
  const votes = new Map<string, Map<string, number>>()
  for (const [i, j] of premier.paire) {
    const v = votes.get(classeur[i].compte) ?? new Map<string, number>()
    v.set(ops[j].compteId, (v.get(ops[j].compteId) ?? 0) + 1)
    votes.set(classeur[i].compte, v)
  }
  const correspondance = new Map([...votes].map(([k, v]) => [k, [...v].sort((a, b) => b[1] - a[1])[0][0]]))
  const { paire, prises } = apparier(correspondance)
  const comptesCouverts = new Set([...paire.values()].map((j) => ops[j].compteId))
  const classeurSeul = classeur
    .filter((_, i) => !paire.has(i))
    .map((l) => ({ ...l, pourquoi: ops.some((o) => o.montant === l.montantCents && Math.abs(ecartJours(o.date, l.date)) <= 10) ? 'même montant à plus de 3 jours' : 'aucune opération de ce montant' }))
  const boussoleSeul = ops.filter((o, j) => !prises.has(j) && comptesCouverts.has(o.compteId) && o.date >= min && o.date <= max).map(liste)
  const natures: Comparaison['natures'] = []
  const mois = new Map<string, Comparaison['parMois'][number]>()
  const m = (d: string) => {
    const k = d.slice(0, 7)
    if (!mois.has(k)) mois.set(k, { mois: k, revenusClasseur: 0, revenusBoussole: 0, depensesClasseur: 0, depensesBoussole: 0 })
    return mois.get(k)!
  }
  classeur.forEach((l, i) => {
    const nc = natureClasseur(l.type)
    if (nc === 'revenu') m(l.date).revenusClasseur += l.montantCents
    if (nc === 'depense') m(l.date).depensesClasseur -= l.montantCents
    const j = paire.get(i)
    if (j == null) return
    const o = ops[j]
    const nb = o.nature === 'interets' || o.nature === 'remboursement' ? 'depense' : o.nature === 'capital' ? 'transfert' : o.nature
    if (nc && nb !== nc) natures.push({ date: l.date, description: o.description, montant: l.montantCents, classeur: l.type, boussole: o.categorie ?? o.nature ?? 'sans catégorie', categorieClasseur: l.categorie })
  })
  for (const o of ops) {
    if (!comptesCouverts.has(o.compteId) || o.date < min || o.date > max) continue
    if (estRevenu(o.nature)) m(o.date).revenusBoussole += o.montant
    else if (estDepense(o.nature) || o.nature === 'remboursement') m(o.date).depensesBoussole -= o.montant
  }
  return {
    lignes: classeur.length,
    appariees: paire.size,
    classeurSeul,
    boussoleSeul,
    natures,
    parMois: [...mois.values()].sort((a, b) => a.mois.localeCompare(b.mois)),
    comptes: [...new Set([...paire.values()].map((j) => ops[j].compte))].sort(),
    paires: [...paire].map(([i, j]) => ({ ligne: classeur[i], opId: ops[j].id })),
  }
}

/**
 * Les catégories du classeur, reprises sur les opérations que Boussole n'avait pas classées (jamais par-dessus un motif,
 * un virement apparié ou une coupe capital et intérêts). Un marchand dont toutes les lignes du classeur disent la même
 * catégorie, au moins deux fois et dans le même sens, la garde comme habitude : pour ses autres opérations de la même
 * période que le classeur ne liste pas, et pour les relevés suivants.
 */
function reprendreCategories(bd: BD, paires: Comparaison['paires']) {
  let operations = 0
  const parMarchand = new Map<string, { cats: Set<string>; n: number }>()
  for (const { ligne, opId } of paires) {
    const cat = categorieClasseur(ligne.type, ligne.categorie)
    if (!cat) continue
    const op = bd.select().from(s.operation).where(eq(s.operation.id, opId)).get()
    if (!op || op.statut !== 'actif' || op.categorieId || op.groupeTransfert) continue
    const nature = bd.select({ n: s.categorie.nature }).from(s.categorie).where(eq(s.categorie.id, cat)).get()?.n ?? null
    bd.update(s.operation).set({ categorieId: cat, nature, regleId: 'classeur' }).where(eq(s.operation.id, opId)).run()
    operations++
    if (!op.marchandId) continue
    const m = parMarchand.get(op.marchandId) ?? { cats: new Set<string>(), n: 0 }
    m.cats.add(`${cat}|${Math.sign(op.montantCents)}`)
    m.n++
    parMarchand.set(op.marchandId, m)
  }
  let marchands = 0
  for (const [id, { cats, n }] of parMarchand) {
    if (cats.size !== 1 || n < 2) continue
    const [cat, signe] = [...cats][0].split('|')
    const r = bd.update(s.marchand).set({ categorieDefaut: cat, classePar: 'classeur' }).where(and(eq(s.marchand.id, id), isNull(s.marchand.categorieDefaut))).run()
    if (!r.changes) continue
    marchands++
    // L'habitude vaut aussi pour les autres opérations de ce marchand, du même sens, que le classeur ne liste pas.
    const nature = bd.select({ n: s.categorie.nature }).from(s.categorie).where(eq(s.categorie.id, cat)).get()?.n ?? null
    operations += bd
      .update(s.operation)
      .set({ categorieId: cat, nature, regleId: 'classeur' })
      .where(
        and(
          eq(s.operation.marchandId, id),
          eq(s.operation.statut, 'actif'),
          isNull(s.operation.categorieId),
          isNull(s.operation.groupeTransfert),
          Number(signe) > 0 ? sql`${s.operation.montantCents} > 0` : sql`${s.operation.montantCents} < 0`,
        ),
      )
      .run().changes
  }
  return { operations, marchands }
}

/** Recherche de numéros complets restés dans la base après masquage : il ne doit y en avoir aucun. */
function numerosVisibles(bd: BD): string[] {
  const textes: string[] = []
  for (const o of bd.select({ t: s.operation.descriptionMasquee }).from(s.operation).all()) textes.push(o.t)
  for (const c of bd.select({ t: s.compte.nom }).from(s.compte).all()) textes.push(c.t)
  for (const d of bd.select({ lu: s.document.lu }).from(s.document).all()) {
    const lu = d.lu as ReleveLu | null
    if (!lu) continue
    // Les textes seulement : les montants en cents ont souvent 7 chiffres sans être des numéros.
    for (const c of lu.comptes) textes.push(c.libelle, ...c.operations.map((o) => o.description))
    textes.push(lu.resume ?? '', ...(lu.faits ?? []).flatMap((f) => [f.libelle, f.valeur]))
  }
  return textes.filter((t) => t && masquerTexte(t) !== t).map((t) => masquerTexte(t).slice(0, 80))
}

/** Empreinte des résultats : deux rejeux des mêmes fichiers doivent donner la même. */
function empreinte(bd: BD): string {
  const ops = bd
    .select({ c: s.operation.compteId, d: s.operation.dateOperation, m: s.operation.montantCents, cat: s.operation.categorieId, n: s.operation.nature, g: sql<number>`${s.operation.groupeTransfert} is not null` })
    .from(s.operation)
    .where(eq(s.operation.statut, 'actif'))
    .all()
    .map((x) => JSON.stringify(x))
    .sort()
  const soldes = bd.select().from(s.solde).all().map((x) => `${x.compteId}|${x.date}|${x.soldeCents}`).sort()
  const statuts = bd.select({ n: s.document.sha256, s: s.document.statut }).from(s.document).all().map((x) => `${x.n}|${x.s}`).sort()
  return crypto.createHash('sha256').update([...ops, ...soldes, ...statuts].join('\n')).digest('hex').slice(0, 16)
}

/** Les cas ouverts restants, pour information (le rejeu ne les tranche pas). */
export const casOuverts = (bd: BD) => bd.select().from(s.aVerifier).where(isNull(s.aVerifier.resoluLe)).all()
