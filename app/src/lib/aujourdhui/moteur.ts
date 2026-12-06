// Le moteur d'« Aujourd'hui » : lance les 16 détecteurs, note chaque candidat, garde les 5 meilleurs au-dessus du
// seuil, et retient d'un jour à l'autre ce qui a été vu, fait ou écarté (table detection). Un détecteur qui échoue
// n'empêche jamais les autres de s'afficher.
import crypto from 'node:crypto'
import { and, eq, lt, notInArray } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { creer, modifier, type Qui } from '../journal'
import { aujourdhuiLocal } from './dates'
import { DETECTEURS } from './detecteurs'
import { calculEnMots, classer, MAX_ELEMENTS, montantChange, noter, SCORE_MIN, type Note } from './score'
import { IDS_DETECTEURS, type Candidat, type IdDetecteur } from './types'

export type Detection = typeof s.detection.$inferSelect
export type ReglageDetecteur = { detecteur: IdDetecteur; poids: number; multiplicateurSeuil: number; actif: boolean; note: string | null }

export type Element = {
  id: string
  c: Candidat
  note: Note
  /** Le texte à montrer : la phrase de Claude si elle correspond aux chiffres du jour, sinon le gabarit. */
  texte: string
  redigeParClaude: boolean
  calcul: string
  etat?: Detection
}

export type Jour = {
  aujourdhui: string
  affiches: Element[]
  horsDesCinq: Element[]
  sousLeSeuil: Element[]
  erreurs: { detecteur: IdDetecteur; message: string }[]
  reglages: Reglages
}

// Réglages d'affichage (table parametre) ----------------------------------------------------------------------

export type Reglages = { scoreMin: number; max: number; notifUrgence: number; redaction: boolean }
export const REGLAGES_DEFAUT: Reglages = { scoreMin: SCORE_MIN, max: MAX_ELEMENTS, notifUrgence: 1, redaction: true }

export function lireReglages(bd: BD): Reglages {
  const r = bd.select().from(s.parametre).where(eq(s.parametre.cle, 'aujourdhui.reglages')).get()
  return { ...REGLAGES_DEFAUT, ...((r?.valeur as Partial<Reglages> | undefined) ?? {}) }
}

export function enregistrerReglages(bd: BD, v: Partial<Reglages>, qui: Qui) {
  const avant = bd.select().from(s.parametre).where(eq(s.parametre.cle, 'aujourdhui.reglages')).get()
  const valeur = { ...lireReglages(bd), ...v }
  if (avant) modifier(bd, 'parametre', 'aujourdhui.reglages', { valeur }, qui, 'Réglages d’Aujourd’hui')
  else creer(bd, 'parametre', { cle: 'aujourdhui.reglages', valeur }, qui, 'Réglages d’Aujourd’hui')
}

export function reglagesDetecteurs(bd: BD): Map<IdDetecteur, ReglageDetecteur> {
  const lus = new Map(bd.select().from(s.reglageDetecteur).all().map((r) => [r.detecteur, r]))
  return new Map(
    IDS_DETECTEURS.map((id) => {
      const r = lus.get(id)
      return [id, { detecteur: id, poids: r?.poids ?? 1, multiplicateurSeuil: r?.multiplicateurSeuil ?? 1, actif: r?.actif ?? true, note: r?.note ?? null }]
    }),
  )
}

// Évaluation -------------------------------------------------------------------------------------------------

export const idDe = (c: Pick<Candidat, 'detecteur' | 'cle'>) => `${c.detecteur}:${c.cle}`
export const empreinte = (c: Pick<Candidat, 'titre' | 'texte'>) => crypto.createHash('sha256').update(`${c.titre}\n${c.texte}`).digest('hex').slice(0, 16)

export type Options = {
  /** L'état d'hier (affichages, statut) ; lu dans la base si absent. */
  etats?: Map<string, Detection>
  reglages?: Reglages
  detecteurs?: Map<IdDetecteur, ReglageDetecteur>
}

/** Lance les détecteurs et classe leurs candidats pour une date, sans rien écrire. */
export function evaluer(bd: BD, aujourdhui: string, o: Options = {}): Jour {
  const reglages = o.reglages ?? lireReglages(bd)
  const regDet = o.detecteurs ?? reglagesDetecteurs(bd)
  const etats = o.etats ?? new Map(bd.select().from(s.detection).all().map((d) => [d.id, d]))
  const erreurs: Jour['erreurs'] = []
  const tous: Element[] = []
  const partage = new Map<string, unknown>()
  for (const d of DETECTEURS) {
    const r = regDet.get(d.id)!
    if (!r.actif) continue
    let cands: Candidat[]
    try {
      cands = d.detecter({ bd, aujourdhui, m: r.multiplicateurSeuil, memo: partage })
    } catch (e) {
      erreurs.push({ detecteur: d.id, message: e instanceof Error ? e.message : String(e) })
      console.error(`[aujourdhui] le détecteur ${d.id} a échoué :`, e)
      continue
    }
    const vus = new Set<string>()
    for (const c of cands) {
      const id = idDe(c)
      if (vus.has(id)) continue
      vus.add(id)
      const etat = etats.get(id)
      if (etat && (etat.statut === 'fait' || etat.statut === 'ignore')) continue
      const note = noter(c, etat, r.poids, aujourdhui)
      const texteClaude = etat?.texte && etat.empreinteTexte === empreinte(c) ? etat.texte : null
      tous.push({ id, c, note, texte: texteClaude ?? c.texte, redigeParClaude: !!texteClaude, calcul: calculEnMots(c, note, aujourdhui), etat })
    }
  }
  const { affiches, horsDesCinq, sousLeSeuil } = classer(tous, reglages.scoreMin, reglages.max)
  return { aujourdhui, affiches, horsDesCinq, sousLeSeuil, erreurs, reglages }
}

/** Retient le résultat du jour : nouveaux éléments, affichages, éléments qui ne sont plus trouvés. */
export function retenir(bd: BD, j: Jour, etats?: Map<string, Detection>) {
  const avant = etats ?? new Map(bd.select().from(s.detection).all().map((d) => [d.id, d]))
  const affiches = new Set(j.affiches.map((e) => e.id))
  const trouves = [...j.affiches, ...j.horsDesCinq, ...j.sousLeSeuil]
  bd.transaction((tx) => {
    for (const e of trouves) {
      const a = avant.get(e.id)
      const champs = {
        detecteur: e.c.detecteur,
        cle: e.c.cle,
        genre: e.c.genre,
        titre: e.c.titre,
        gabarit: e.c.texte,
        pourquoi: e.c.pourquoi,
        donnees: { ...(e.c.donnees ?? {}), actions: e.c.actions, fermer: e.c.fermer ?? null } as Record<string, unknown>,
        lien: e.c.actions[0]?.href ?? null,
        date: e.c.date ?? null,
        impactCents: Math.round(Math.abs(e.c.effetAnCents ?? 0)),
        urgence: e.note.urgence,
        confiance: e.note.confiance,
        nouveaute: e.note.nouveaute,
        score: e.note.score,
        trouveLe: j.aujourdhui,
      }
      // Un affichage par jour au plus ; un montant qui change de plus de 20 % remet le compteur à zéro.
      let vue: { vueLe?: string; nbAffichages?: number; montantVuCents?: number | null } = {}
      if (affiches.has(e.id) && a?.vueLe !== j.aujourdhui) {
        const repart = montantChange(a?.montantVuCents, e.c.montantCents)
        vue = { vueLe: j.aujourdhui, nbAffichages: (repart ? 0 : (a?.nbAffichages ?? 0)) + 1, montantVuCents: e.c.montantCents ?? null }
      }
      if (!a) {
        tx.insert(s.detection).values({ id: e.id, ...champs, statut: 'ouvert', premiereLe: j.aujourdhui, nbAffichages: 0, ...vue }).run()
      } else {
        tx.update(s.detection)
          .set({ ...champs, ...vue, statut: a.statut === 'resolu' ? 'ouvert' : a.statut })
          .where(eq(s.detection.id, e.id))
          .run()
      }
    }
    // Ce qui n'est plus trouvé est résolu (paiement apparié, relevé déposé…), sauf si son détecteur a échoué aujourd'hui.
    const enPanne = j.erreurs.map((x) => x.detecteur)
    tx.update(s.detection)
      .set({ statut: 'resolu' })
      .where(and(eq(s.detection.statut, 'ouvert'), lt(s.detection.trouveLe, j.aujourdhui), enPanne.length ? notInArray(s.detection.detecteur, enPanne) : undefined))
      .run()
  })
}

/** Aujourd'hui pour l'écran, le MCP et le planificateur : évalue et retient. */
export function aujourdhui(bd: BD, date = aujourdhuiLocal()): Jour {
  const etats = new Map(bd.select().from(s.detection).all().map((d) => [d.id, d]))
  const j = evaluer(bd, date, { etats })
  retenir(bd, j, etats)
  return j
}

// Gestes : c'est fait, ne plus montrer ce genre de chose -------------------------------------------------------

export function marquerFait(bd: BD, id: string, qui: Qui, date = aujourdhuiLocal()) {
  const d = bd.select().from(s.detection).where(eq(s.detection.id, id)).get()
  if (!d) throw new Error('Élément introuvable.')
  modifier(bd, 'detection', id, { statut: 'fait', faitLe: date, faitPar: qui }, qui, `C’est fait : ${d.titre}`)
  // Un rappel fait l'est aussi dans la liste des rappels.
  if (d.cle.startsWith('rappel:')) {
    const rid = d.cle.slice('rappel:'.length)
    if (bd.select().from(s.rappel).where(eq(s.rappel.id, rid)).get()) modifier(bd, 'rappel', rid, { faitLe: date }, qui, `Rappel fait : ${d.titre}`)
  }
}

export function rouvrir(bd: BD, id: string, qui: Qui) {
  const d = bd.select().from(s.detection).where(eq(s.detection.id, id)).get()
  if (!d) throw new Error('Élément introuvable.')
  modifier(bd, 'detection', id, { statut: 'ouvert', faitLe: null, faitPar: null }, qui, `Rouvert : ${d.titre}`)
}

/** « Ne plus me montrer ce genre de chose » : l'élément est écarté, le poids du détecteur divisé par 2, son seuil × 1,5. */
export function ignorerGenre(bd: BD, id: string, qui: Qui, date = aujourdhuiLocal()) {
  const d = bd.select().from(s.detection).where(eq(s.detection.id, id)).get()
  if (!d) throw new Error('Élément introuvable.')
  modifier(bd, 'detection', id, { statut: 'ignore', faitLe: date, faitPar: qui }, qui, `Écarté : ${d.titre}`)
  const r = reglagesDetecteurs(bd).get(d.detecteur as IdDetecteur)
  if (!r) return
  regler(bd, r.detecteur, { poids: r.poids * 0.5, multiplicateurSeuil: r.multiplicateurSeuil * 1.5, note: `réduit le ${date}` }, qui)
}

export function regler(bd: BD, detecteur: IdDetecteur, v: Partial<Omit<ReglageDetecteur, 'detecteur'>>, qui: Qui) {
  const existe = bd.select().from(s.reglageDetecteur).where(eq(s.reglageDetecteur.detecteur, detecteur)).get()
  const resume = `Détecteur ${detecteur} : ${v.poids != null ? `poids ${v.poids.toFixed(2)}` : ''}${v.multiplicateurSeuil != null ? `, seuil × ${v.multiplicateurSeuil.toFixed(2)}` : ''}${v.actif != null ? (v.actif ? ', activé' : ', désactivé') : ''}`
  if (existe) modifier(bd, 'reglageDetecteur', detecteur, v, qui, resume)
  else creer(bd, 'reglageDetecteur', { detecteur, poids: 1, multiplicateurSeuil: 1, actif: true, ...v }, qui, resume)
}

/** Les éléments fermés (faits ou écartés), pour Insights. */
export function fermes(bd: BD, statut: 'fait' | 'ignore', limite = 100) {
  return bd.select().from(s.detection).where(eq(s.detection.statut, statut)).all().sort((a, b) => (b.faitLe ?? '').localeCompare(a.faitLe ?? '')).slice(0, limite)
}

// Ce qui est en jeu (constat A9 de la revue) ------------------------------------------------------------------

/**
 * Le sens d'un élément : « payer » (une somme due à une date : facture, rappel chiffré, échéance d'un document),
 * « regler » (une date ou une pièce à régler, sans somme à additionner : renouvellement, relevé manquant, revenu en
 * retard) ou « gagner » (une économie ou une somme à récupérer, en dollars sur 12 mois).
 */
export type Sens = 'payer' | 'regler' | 'gagner'

export function sensDe(c: Pick<Candidat, 'detecteur' | 'cle' | 'genre'>): Sens {
  if (c.detecteur === 'facture_impayee') return 'payer'
  if (c.detecteur === 'echeance') return c.cle.startsWith('rappel:') || c.cle.startsWith('document:') ? 'payer' : 'regler'
  if (c.genre === 'echeance' || c.detecteur === 'revenu_absent' || c.detecteur === 'releve_manquant') return 'regler'
  return 'gagner'
}

/** Tous les éléments ouverts du jour : les affichés, ceux hors des cinq et ceux sous le seuil. */
export const ouverts = (j: Pick<Jour, 'affiches' | 'horsDesCinq' | 'sousLeSeuil'>): Element[] => [...j.affiches, ...j.horsDesCinq, ...j.sousLeSeuil]

export type EnJeu = {
  /** Économies possibles et sommes à récupérer, en cents sur 12 mois. */
  aGagner: number
  /** Sommes dues (factures, rappels chiffrés), en cents : jamais additionnées à « à gagner ». */
  aPayer: number
  nbGagner: number
  nbPayer: number
}

/** Le seul calcul de l'argent « en jeu », pour l'accueil comme pour Insights, sur les mêmes éléments ouverts. */
export function enJeu(elements: Pick<Element, 'c'>[]): EnJeu {
  const r: EnJeu = { aGagner: 0, aPayer: 0, nbGagner: 0, nbPayer: 0 }
  for (const { c } of elements) {
    const cents = Math.abs(c.effetAnCents ?? 0)
    const sens = sensDe(c)
    if (sens === 'gagner' && cents) {
      r.aGagner += cents
      r.nbGagner++
    } else if (sens === 'payer' && cents) {
      r.aPayer += cents
      r.nbPayer++
    }
  }
  return r
}
