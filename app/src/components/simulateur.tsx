'use client'
// Le simulateur, refait autour de la réponse (revue du 6 déc., B1) : la question et sa réponse en une phrase, trois
// chiffres qui restent en haut au défilement, les scénarios en cartes, cinq grands leviers avec leur effet, « Tous
// les réglages » dans un panneau, un graphique à la fois, d'où vient le budget, les conseils, ce que la projection
// suppose. Une seule porte : `?question=retraite|rentes|chalet|renouvellement|etudes` met en haut les leviers et la
// phrase de cette question. Le moteur tourne dans le navigateur ; il n'est lu que par `lancer` et `lecture.ts`.
import Link from 'next/link'
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { calendrier, lancer, reglesDe, type Base, type Resultat } from '@/lib/simulateur/moteur'
import { FRV_AGE_LIBRE } from '@/lib/simulateur/frv'
import type { BaseConstruite } from '@/lib/simulateur/base'
import type { Leviers, Scenario } from '@/lib/simulateur/scenarios'
import { conseils as conseilsDuMoteur, effetsParLevier, fluxMesure, fourchetteBudget, pontBudget, prochainTerme, type Conseil, type Effet } from '@/lib/simulateur/lecture'
import { Comparatif, DouVient, Tete } from '@/components/ui'
import { Projection } from '@/components/projection'
import { fourchette, typo } from '@/lib/format'
import { changer, K, Levier, M, pct, quand, signe, tousLesReglages, type Ctl } from '@/components/simulateur-commun'
import {
  calculEtudes, comparerChalet, ETUDES_DEPART, PanneauChalet, PanneauEtudes, PanneauRenouvellement, PanneauRetraite, PanneauRetraits, phraseChalet, phraseEtudes,
  phraseRenouvellement, phraseRetraite, type Enfant, type ReglagesEtudes,
} from '@/components/questions'
import { estConseilRentes, QUESTIONS, type CleQuestion, type PretRenouvelable } from '@/components/questions-donnees'

type Cles = ReturnType<typeof lancer>['k']
/** « RRQ de Houssein », « Pension de vieillesse de Ferdaous » : le sujet d'un conseil de rentes (clés psv-h, rrq-d…). */
const nomRente = (cle: string, h: string, d: string) => `${cle.startsWith('psv') ? 'Pension de vieillesse' : 'RRQ'} de ${cle.endsWith('-d') ? d : h}`
const somme = (o: Record<string, number>) => Object.values(o).reduce((a, x) => a + x, 0)
const annee = (S: Resultat, t: number | null | undefined) => (t == null ? null : S.cal.yrOf(t))

/** Les leviers qui peuvent monter en haut de l'écran, par clé. « depVie » résume toutes les cibles de dépenses. */
/** Avertit seulement quand un CRI ne peut pas verser le taux choisi : une retraite avant 55 ans (règles du FRV). */
function avisFrv(base: Base, p: Leviers): string | false {
  const rg = reglesDe(base)
  if (!rg.frvQuebec) return false
  const plafond = rg.frvPlafondMoins55 ?? 6.25
  if (p.frv <= plafond) return false
  const cal = calendrier(base)
  const avant = [
    base.avoirs.criH && p.hAge < FRV_AGE_LIBRE ? base.h.nom : '',
    base.avoirs.criD && p.dDep - (cal.anNaissanceD ?? p.d65 - 65) < FRV_AGE_LIBRE ? base.d.nom : '',
  ].filter(Boolean)
  if (!avant.length) return false
  return `Avant ${FRV_AGE_LIBRE} ans, un CRI (en FRV) verse au plus ${pct(plafond, 2)} par an : pour ${avant.join(' et ')}, la projection retire ${pct(plafond, 2)} du CRI jusqu’à ${FRV_AGE_LIBRE} ans, puis ${pct(p.frv)}.`
}

function catalogue(base: Base, initial: Leviers): Record<string, Ctl> {
  const cal = calendrier(base)
  const an0 = cal.anDebut
  const A: Record<string, number> = Object.fromEntries(base.depenses.map((d) => [d.id, d.base]))
  const B: Record<string, number> = Object.fromEntries(base.depenses.map((d) => [d.id, initial.cibles[d.id] ?? d.base]))
  const tA = somme(A)
  const tB = somme(B)
  const sansBudget = Math.abs(tB - tA) < 1
  const cibles = (s: number): Record<string, number> =>
    Object.fromEntries(base.depenses.map((d) => [d.id, Math.round(s <= 100 ? A[d.id] + ((B[d.id] - A[d.id]) * s) / 100 : B[d.id] * (1 - (s - 100) / 100))]))
  const position = (p: Leviers) => {
    const t = base.depenses.reduce((a, d) => a + (p.cibles[d.id] ?? A[d.id]), 0)
    if (!sansBudget) {
      const s = ((t - tA) / (tB - tA)) * 100
      if (s >= -0.5 && s <= 100.5) return Math.round(Math.max(0, Math.min(100, s)))
    }
    if (tB > 0 && t < tB) return Math.round(Math.min(120, 100 + (1 - t / tB) * 100))
    return t > Math.max(tA, tB) ? 0 : 100
  }
  const mot = (s: number) =>
    s === 0 ? 'comme aujourd’hui' : s === 100 ? (sansBudget ? 'comme aujourd’hui, sans budget' : 'vos budgets') : s > 100 ? `budgets −${s - 100} %` : sansBudget ? 'comme aujourd’hui, sans budget' : `${s} % vers vos budgets`
  const prix = initial.chaletPrix || 100_000
  const arrondi = (v: number) => Math.max(10_000, Math.round(v / 10_000) * 10_000)
  const maxPont = Math.max(20_000, Math.ceil((base.avoirs.regH + base.avoirs.regD) / 5 / 10_000) * 10_000)
  return {
    depVie: {
      cle: 'depVie',
      type: 'range',
      label: 'Dépenses de vie',
      min: 0,
      max: 120,
      pas: 5,
      f: (s) => `${K(somme(cibles(s)))}/an · ${mot(s)}`,
      note: sansBudget ? `${K(tA)} par an sur les 12 derniers mois ; aucun budget fixé.` : `De ${K(tA)} par an aujourd’hui à ${K(tB)} avec vos budgets, puis jusqu’à 20 % de moins.`,
      lire: position,
      ecrire: (p, v) => ({ ...p, cibles: { ...p.cibles, ...cibles(Number(v)) } }),
    },
    hAge: { cle: 'hAge', type: 'range', label: `Âge de la retraite de ${base.h.nom}`, min: 55, max: 65, pas: 1, f: (v) => `${v} ans (${cal.anNaissanceH + v})` },
    dDep: { cle: 'dDep', type: 'range', label: `Départ à la retraite de ${base.d.nom}`, min: an0 + 1, max: an0 + 16, pas: 1, f: (v) => String(v) },
    retDep: { cle: 'retDep', type: 'range', label: 'Dépenses une fois retraités', min: 50, max: 100, pas: 5, f: (v) => `${v} % d’aujourd’hui` },
    retDepActif: { cle: 'retDepActif', type: 'range', label: 'Dépenses des années actives de la retraite', min: 50, max: 130, pas: 5, f: (v) => `${v} % d’aujourd’hui`, lire: (p) => p.retDepActif ?? p.retDep, note: `Voyages, loisirs : jusqu’à ${initial.ageActifFin ?? 70} ans de ${base.h.nom}, puis baisse sur 10 ans jusqu’à ${initial.retDep} % (Tous les réglages).` },
    pont: { cle: 'pont', type: 'range', label: `Retrait d’appoint jusqu’à la RRQ de ${base.h.nom}`, min: 0, max: maxPont, pas: 1000, f: (v) => (v ? `${K(v)}/an` : 'aucun'), lire: (p) => p.pont ?? 0, note: `Retiré chaque année de la retraite à la RRQ, en dollars d’aujourd’hui ; ensuite ${pct(initial.frv)}/an. Dès 55 ans, un CRI (FRV) n’a plus de maximum au Québec.` },
    chalet: { cle: 'chaletVendu', type: 'seg', label: 'Le chalet', choix: [[false, 'On le garde'], [true, 'On le vend']] },
    venteAn: { cle: 'venteAn', type: 'range', label: 'Année de la vente (juillet)', min: an0 + 1, max: an0 + 14, pas: 1, f: (v) => String(v) },
    chaletPrix: { cle: 'chaletPrix', type: 'range', label: 'Prix de vente du chalet', min: arrondi(prix * 0.6), max: arrondi(prix * 1.4), pas: 10_000, f: K },
    venteDest: { cle: 'venteDest', type: 'seg', label: 'L’argent de la vente', choix: [['dettes', 'aux dettes'], ['placer', 'placé']] },
    tauxChalet: { cle: 'tauxChalet', type: 'range', label: 'Taux de l’hypothèque du chalet au renouvellement', min: 2, max: 8, pas: 0.05, f: (v) => pct(v, 2) },
    sansBoni: { cle: 'sansBoni', type: 'seg', label: 'Le boni', choix: [[false, 'Au budget'], [true, 'Tout aux dettes']], note: base.revenus.boni ? `Dernier boni : ${M(base.revenus.boni)} net.` : 'Aucun boni repéré dans les relevés.' },
    tauxApres: { cle: 'tauxApres', type: 'range', label: 'Taux après le terme', min: 2, max: 8, pas: 0.05, f: (v) => pct(v, 2), note: 'Pour les dettes qui ont une vraie fin de terme.' },
    hRrqAge: { cle: 'hRrqAge', type: 'range', label: `RRQ de ${base.h.nom} à`, min: 60, max: 72, pas: 1, f: (v) => `${v} ans` },
    dRrqAge: { cle: 'dRrqAge', type: 'range', label: `RRQ de ${base.d.nom} à`, min: 60, max: 72, pas: 1, f: (v) => `${v} ans` },
    hPsvAge: { cle: 'hPsvAge', type: 'range', label: `Pension de vieillesse de ${base.h.nom} à`, min: 65, max: 70, pas: 1, f: (v) => `${v} ans` },
    dPsvAge: { cle: 'dPsvAge', type: 'range', label: `Pension de vieillesse de ${base.d.nom} à`, min: 65, max: 70, pas: 1, f: (v) => `${v} ans` },
  }
}

/** Les cinq grands leviers de `effetsParLevier`, sous leur clé d'écran. */
const EFFET_DE: Record<string, string> = { depVie: 'cibles', hAge: 'hAge', chalet: 'chaletVendu', sansBoni: 'sansBoni', tauxApres: 'tauxApres' }
const DEFAUT = ['depVie', 'hAge', 'chalet', 'sansBoni', 'tauxApres']

/** L'effet d'un levier qui n'est pas parmi les cinq grands : même calcul que `effetsParLevier`, pour un levier. */
function effetLocal(base: Base, p: Leviers, ref: Leviers, c: Ctl, ici: Cles): Effet {
  const la = lancer(base, changer(p, c, (c.lire ? c.lire(ref) : (ref as unknown as Record<string, unknown>)[c.cle]))).k
  return { levier: c.cle, libelle: c.label, detteRetraite: ici.detteRetraite - la.detteRetraite, budgetAn1: ici.budgetAn1 - la.budgetAn1 }
}

function TexteEffet({ e, an }: { e?: Effet; an: number }) {
  if (!e) return null
  const d = e.detteRetraite
  const b = e.budgetAn1
  if (Math.abs(d) < 500 && Math.abs(b) < 5) return <span className="sim-nul">Aucun effet</span>
  const parts: string[] = []
  if (Math.abs(d) >= 500) parts.push(d < 0 ? `retire ${K(-d)} de dette à la retraite` : `ajoute ${K(d)} de dette à la retraite`)
  if (Math.abs(b) >= 5) parts.push(`${signe(b)} par mois en ${an}`)
  const bon = Math.abs(d) >= 500 ? d < 0 : b > 0
  return <span className={bon ? 'sim-bon' : 'sim-mauvais'}>{parts.join(' · ').replace(/^./, (x) => x.toUpperCase())}</span>
}

/** Un écart de la barre des résultats : un mot et un signe, la couleur seulement en plus. */
function Ecart({ d, f, mieux, seuil = 1, mots }: { d: number; f: (v: number) => string; mieux: (d: number) => boolean; seuil?: number; mots?: [string, string] }) {
  if (Math.abs(d) < seuil) return <span className="sim-ecart">pareil</span>
  // Audit UI (lot 2) : dans la barre, l'écart se dit en mots (« de mieux »), pas seulement par un signe et une couleur.
  if (mots) return <span className={`sim-ecart ${mieux(d) ? 'sim-bon' : 'sim-mauvais'}`}>{f(Math.abs(d))} {mieux(d) ? mots[0] : mots[1]}</span>
  return <span className={`sim-ecart ${mieux(d) ? 'sim-bon' : 'sim-mauvais'}`}>{signe(d, f)}</span>
}

function EcartAns({ a, b }: { a: number | null; b: number | null }) {
  if (a === b) return <span className="sim-ecart">pareil</span>
  if (a == null) return <span className="sim-ecart sim-mauvais">plus tard</span>
  if (b == null) return <span className="sim-ecart sim-bon">plus tôt</span>
  const n = b - a
  return <span className={`sim-ecart ${n > 0 ? 'sim-bon' : 'sim-mauvais'}`}>{Math.abs(n)} an{Math.abs(n) > 1 ? 's' : ''} plus {n > 0 ? 'tôt' : 'tard'}</span>
}

/** Un conseil : la question, l'option recommandée et pourquoi ; un toucher ouvre ses options chiffrées. */
function CarteConseil({ c, appliquer }: { c: Conseil; appliquer: (x: Partial<Leviers>) => void }) {
  const rec = c.options[c.recommandee]
  const mention = c.aSavoir.some((x) => /planificateur/i.test(x))
  return (
    <article className="sim-conseil">
      <h3 className="titre-carte">{typo(c.question)}</h3>
      {rec ? (
        <p className="corps">
          <b>Le simulateur penche pour : {rec.libelle}.</b> {c.pourquoi}
        </p>
      ) : /^peu de différence/i.test(c.pourquoi) ? (
        <p className="corps">{/confort/i.test(c.pourquoi) ? c.pourquoi : `${c.pourquoi} Choisissez selon votre confort.`}</p>
      ) : (
        <p className="corps">
          <b>Peu de différence : choisissez selon votre confort.</b> {c.pourquoi}
        </p>
      )}
      {rec && c.ageCharniere != null && <p className="note">Ce choix devient gagnant si vous vivez au-delà de {c.ageCharniere} ans.</p>}
      <DouVient titre="Voir les options chiffrées">
        <Comparatif
          colonnes={c.options.map((o, i) => (i === c.recommandee ? `${o.libelle} (recommandée)` : o.libelle))}
          lignes={[
            { libelle: 'Dette à la retraite', valeurs: c.options.map((o) => K(o.detteRetraite)) },
            { libelle: 'Revenu net par mois à la retraite', valeurs: c.options.map((o) => M(o.revenuRetraite)) },
            { libelle: 'Valeur nette à 85 ans', valeurs: c.options.map((o) => K(o.valeurNette85)) },
            { libelle: 'Valeur nette à 90 ans', valeurs: c.options.map((o) => K(o.valeurNette90)) },
            { libelle: 'Valeur nette à 95 ans', valeurs: c.options.map((o) => K(o.valeurNette95)) },
          ]}
        />
        <p className="note b-muted">En dollars d’aujourd’hui. Seule cette décision change ; tout le reste suit vos leviers.</p>
        <div className="sim-actions">
          {c.options.map((o) => (
            <button key={o.libelle} type="button" className="b-btn" onClick={() => appliquer(o.leviers)}>Essayer : {o.libelle}</button>
          ))}
        </div>
        {c.aSavoir.length > 0 && (
          <>
            <p className="libelle">À savoir</p>
            <ul className="note sim-liste">{c.aSavoir.map((x) => <li key={x}>{x}</li>)}</ul>
          </>
        )}
      </DouVient>
      {!mention && <p className="note b-muted">À valider avec un planificateur financier.</p>}
    </article>
  )
}

function BlocConseils({ liste, appliquer, titre, max }: { liste: Conseil[]; appliquer: (x: Partial<Leviers>) => void; titre: string; max: number }) {
  // `conseils()` les rend déjà du plus grand effet au plus petit.
  const choisis = liste.slice(0, max)
  return (
    <section className="sim-bloc" aria-labelledby="sim-conseils-t">
      <h2 id="sim-conseils-t" className="titre-section sim-titre">{titre}</h2>
      {choisis.length ? (
        <div className="stack">{choisis.map((c) => <CarteConseil key={c.cle} c={c} appliquer={appliquer} />)}</div>
      ) : (
        <p className="corps b-muted">Aucune comparaison n’est prête pour l’instant : le simulateur n’a pas encore d’option chiffrée à vous proposer.</p>
      )}
    </section>
  )
}

/** Le budget de la première année entière, ligne par ligne : revenus, dépenses, dettes. */
function BudgetLigneParLigne({ base, S }: { base: Base; S: Resultat }) {
  const an = S.cal.yrOf(1)
  const Y = S.years.find((y) => y.an === an)
  if (!Y) return null
  const r = base.revenus as Record<string, number>
  const noms: Record<string, string> = { bn: `Paies de ${base.h.nom}`, mcgill: `Autre travail de ${base.h.nom}`, boni: 'Boni', hec: `Paies de ${base.d.nom}`, rsu: 'Unités d’actions', chalet: 'Location du chalet', loyer: 'Loyer du duplex', alloc: 'Allocations familiales', impot: 'Remboursements d’impôt', autres: 'Autres revenus' }
  const revenus = Object.keys(noms).filter((k) => (Y.inc[k] ?? 0) > 0.5 || (r[k] ?? 0) > 0.5)
  const nomDette: Record<string, string> = { teu: 'Hypothèques du duplex', fus: 'Marge fusionnée', marge: 'Intérêts de la marge', chalet: 'Hypothèque du chalet', ...Object.fromEntries(base.dettes.prets.map((x) => [x.id, x.nom])) }
  const dettes = Object.entries(Y.pay).filter(([, v]) => v > 0.5)
  const vie12 = base.depenses.reduce((x, d) => x + d.base, 0)
  const L = ({ nom, a, b, fort }: { nom: string; a: number | null; b: number; fort?: boolean }) => (
    <div className={fort ? 'is-total' : undefined}>
      <span>
        {nom}
        {a != null && <span className="note b-muted sim-rang-note">12 derniers mois : {K(a)}</span>}
      </span>
      <span className="b-num">{K(b)}</span>
    </div>
  )
  return (
    <>
      <p className="libelle sim-sous-titre">L’année {an}, ligne par ligne</p>
      <div className="b-rows">
        {revenus.map((k) => <L key={k} nom={noms[k]} a={k === 'rsu' ? null : r[k] ?? 0} b={Y.inc[k] ?? 0} />)}
        <L nom="Revenus" a={null} b={Y.revTravail + Y.revLoc + Y.revAutres} fort />
        <L nom="Dépenses de vie" a={-vie12} b={-Y.vie} />
        {Y.reee > 0.5 || base.reee > 0 ? <L nom="Épargne régulière" a={-base.reee} b={-Y.reee} /> : null}
        {dettes.map(([k, v]) => <L key={k} nom={nomDette[k] ?? k} a={null} b={-v} />)}
        <L nom={Y.ecart < 0 ? 'Déficit, payé par la marge' : 'Surplus'} a={null} b={Y.ecart} fort />
      </div>
      <p className="note b-muted">Les paies y sont prises au rythme des dernières paies ; les gros dépôts uniques ne sont pas répétés. Les paiements de dettes comptent le capital remboursé.</p>
    </>
  )
}

export type PropsSimulateur = {
  bc: BaseConstruite
  scenarios: Scenario[]
  initial: Leviers
  question: CleQuestion | null
  prets: PretRenouvelable[]
  enfants: Enfant[]
  reee: number
  enregistrer?: (f: FormData) => void
  retirer?: (f: FormData) => void
  messages?: ReactNode
}

export function Simulateur({ bc, scenarios, initial, question, prets, enfants, reee, enregistrer, retirer, messages }: PropsSimulateur) {
  const base = bc.base
  const cal = calendrier(base)
  const H = base.h.nom
  const D = base.d.nom
  const [p, setP] = useState<Leviers>(initial)
  const pd = useDeferredValue(p)
  const [pontOuvert, setPontOuvert] = useState(false)
  const [comparer, setComparer] = useState(false)
  const [choix, setChoix] = useState<string[]>(['actuel', 'rien'])
  const [etudes, setEtudes] = useState<ReglagesEtudes>(ETUDES_DEPART)
  const dialogue = useRef<HTMLDialogElement>(null)
  // La barre des résultats passe sur une ligne quand elle colle en haut (le repère juste avant elle sort de l'écran).
  const repere = useRef<HTMLDivElement>(null)
  const [colle, setColle] = useState(false)
  useEffect(() => {
    const el = repere.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const obs = new IntersectionObserver(([e]) => setColle(!e.isIntersecting && e.boundingClientRect.top < 0))
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  // La barre garde la même place dans la page quand elle rétrécit : rien ne saute sous le doigt.
  const barre = useRef<HTMLDivElement>(null)
  const hauteur = useRef<{ h: number; marge: number } | null>(null)
  useLayoutEffect(() => {
    const el = barre.current
    if (!el) return
    if (!colle) {
      el.style.marginBottom = ''
      hauteur.current = { h: el.offsetHeight, marge: parseFloat(getComputedStyle(el).marginBottom) || 0 }
    } else if (hauteur.current) {
      el.style.marginBottom = `${hauteur.current.marge + hauteur.current.h - el.offsetHeight}px`
    }
  }, [colle])

  const refSc = scenarios.find((s) => s.id === 'rien') ?? scenarios[0]
  const refNom = refSc.nom
  const { S, k } = useMemo(() => lancer(base, p), [base, p])
  const r = useMemo(() => lancer(base, refSc.p), [base, refSc])
  const cat = useMemo(() => catalogue(base, initial), [base, initial])
  const reglages = useMemo(() => tousLesReglages(base, initial), [base, initial])
  const def = question ? QUESTIONS[question] : null
  const avecChalet = base.dettes.chalet > 0 || initial.chaletPrix > 0
  const cles = (def?.leviers ?? DEFAUT).filter((c) => cat[c] && (avecChalet || !['chalet', 'chaletPrix', 'venteDest', 'tauxChalet'].includes(c))).slice(0, 5)

  // Lectures du moteur qui demandent plusieurs passes : sur la valeur différée, pour que les curseurs restent fluides.
  const effets = useMemo(() => {
    const ici = lancer(base, pd).k
    const grands = Object.fromEntries(effetsParLevier(base, pd, refSc.p).map((e) => [e.levier, e]))
    return Object.fromEntries(cles.map((c) => [c, EFFET_DE[c] ? grands[EFFET_DE[c]] : effetLocal(base, pd, refSc.p, cat[c], ici)]))
  }, [base, pd, refSc, cles.join(','), cat]) // eslint-disable-line react-hooks/exhaustive-deps
  const fr = useMemo(() => fourchetteBudget(base, pd), [base, pd])
  const pont = useMemo(() => pontBudget(bc, pd), [bc, pd])
  const tousConseils = useMemo(() => {
    try {
      return conseilsDuMoteur(base, pd)
    } catch {
      return []
    }
  }, [base, pd])
  const cartes = useMemo(() => scenarios.map((s) => ({ s, ...lancer(base, s.p) })), [base, scenarios])
  const chalet = useMemo(() => (question === 'chalet' ? comparerChalet(base, p) : null), [question, base, p])
  const terme = useMemo(() => prochainTerme(base), [base])
  const calEtudes = useMemo(() => calculEtudes(enfants, reee, cal.anDebut, etudes), [enfants, reee, cal.anDebut, etudes])

  const appliquer = (x: Partial<Leviers>) => setP((v) => ({ ...v, ...x }))
  const rentes = tousConseils.filter((c) => estConseilRentes(c.cle))

  // La phrase-réponse, selon la question.
  const phrase = (() => {
    switch (question) {
      case 'retraite':
        return phraseRetraite(k)
      case 'rentes': {
        const rec = rentes.filter((c) => c.recommandee >= 0).map((c) => `${nomRente(c.cle, H, D)} ${c.options[c.recommandee].libelle.replace(/^À/, 'à')}`)
        if (rec.length) return `Le simulateur penche pour : ${rec.join(' ; ')}`
        if (rentes.length) return 'Peu de différence entre les âges de début : choisissez selon votre confort'
        return `${M(k.revRetraite)} par mois à la retraite avec les âges de début choisis`
      }
      case 'chalet':
        return chalet ? phraseChalet(base, p, chalet) : ''
      case 'renouvellement':
        return phraseRenouvellement(terme)
      case 'etudes':
        return phraseEtudes(calEtudes)
      default:
        return k.detteRetraite <= 1 ? `Oui : sans dette à la retraite de ${H}, dès ${quand(S, k.libre)}` : `Non : ${K(k.detteRetraite)} de dettes resteraient à la retraite de ${H}`
    }
  })()

  // Avertissements : un budget plus haut que la dépense mesurée (sur le levier « Dépenses de vie ») ; des hypothèses optimistes.
  const plusHaut = base.depenses.filter((d) => (initial.cibles[d.id] ?? d.base) > d.base * 1.01 + 10)
  const avisVie = plusHaut.length ? `Budget plus haut que la dépense des 12 derniers mois : ${plusHaut.map((d) => `${d.label} (${K(initial.cibles[d.id])} contre ${K(d.base)})`).join(', ')}. Vos budgets dépensent alors plus qu’aujourd’hui.` : undefined
  const avertissements = [
    p.rend > 7 && `Un rendement de ${pct(p.rend)} par an pendant des décennies est optimiste ; 5 % est un choix prudent pour un portefeuille diversifié.`,
    avisFrv(base, p),
  ].filter(Boolean) as string[]

  const libre = annee(S, k.libre)
  const libreRef = annee(r.S, r.k.libre)
  const comparables = [{ id: 'actuel', nom: 'À l’écran', p, S, k }, ...cartes.map((c) => ({ id: c.s.id, nom: c.s.nom, p: c.s.p, S: c.S, k: c.k }))]
  const [ca, cb] = choix.map((id) => comparables.find((c) => c.id === id)).filter(Boolean) as typeof comparables
  const basculer = (id: string) => setChoix((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id].slice(-2)))
  const pareil = (a: Leviers, b: Leviers) => JSON.stringify(a) === JSON.stringify(b)

  return (
    <>
      <Tete sur={def?.titre ?? 'Serons-nous sans dette à la retraite ?'} titre={phrase} contexte={`Projection mois par mois jusqu’en ${base.anFin}, à partir de vos 12 derniers mois de relevés. Changez un levier : tout se recalcule.`} />
      {messages}

      {/* 2. Les trois chiffres, collés en haut au défilement ; une fois collés, ils passent sur une ligne (audit UI, lot 2). */}
      <div ref={repere} className="sim-repere" aria-hidden="true" />
      <div ref={barre} className={`sim-barre${colle ? ' is-colle' : ''}`} data-resultats role="region" aria-label="Ce que ça donne" aria-live="polite">
        <div className="sim-chiffre" data-chiffre="dette">
          <span className="sim-chiffre-l">Dette à la retraite</span>
          <b className="b-num">{K(k.detteRetraite)}</b>
          <Ecart d={k.detteRetraite - r.k.detteRetraite} f={K} mieux={(d) => d < 0} seuil={500} mots={['de moins', 'de plus']} />
        </div>
        <div className="sim-chiffre" data-chiffre="libre">
          <span className="sim-chiffre-l">Sans dette en</span>
          <b className="b-num">{libre ?? `après ${cal.yrOf(S.cal.T)}`}</b>
          <EcartAns a={libre} b={libreRef} />
        </div>
        <a className="sim-chiffre" data-chiffre="budget" href="#pont" onClick={() => setPontOuvert(true)}>
          <span className="sim-chiffre-l">Budget {k.anPlein}<span className="sim-pm">, par mois</span></span>
          <b className="b-num">{M(k.budgetAn1)}</b>
          {Math.round(fr.bas) !== Math.round(fr.haut) && <span className="sim-fourchette">{fourchette(Math.round(fr.bas * 100), Math.round(fr.haut * 100))} selon l’inflation et les taux</span>}
          <Ecart d={k.budgetAn1 - r.k.budgetAn1} f={M} mieux={(d) => d > 0} seuil={5} mots={['de mieux', 'de moins']} />
        </a>
        <p className="sim-barre-ref">Écarts : par rapport à « {refNom} »</p>
      </div>

      {bc.manques.length > 0 && (
        <p className="note sim-manques">
          {bc.manques.length} réponse{bc.manques.length > 1 ? 's' : ''} manque{bc.manques.length > 1 ? 'nt' : ''} pour une projection honnête. <Link href="/reglages/mise-en-route">Terminer la mise en route</Link>
        </p>
      )}

      <div className="sim-corps">
      {/* 3. Les scénarios en cartes. */}
      <section className="sim-bloc sim-col-g" aria-labelledby="sim-scenarios-t">
        <h2 id="sim-scenarios-t" className="titre-section sim-titre">Scénarios</h2>
        <div className="sim-cartes">
          {cartes.map(({ s, S: Sc, k: kc }) => {
            const actif = pareil(s.p, p)
            return (
              <div key={s.id} className={`sim-carte${actif ? ' is-actif' : ''}`}>
                <button type="button" className="sim-carte-btn" aria-pressed={actif} onClick={() => setP(structuredClone(s.p))}>
                  <span className="titre-carte">{s.nom}</span>
                  <span className="note b-muted">
                    {K(kc.detteRetraite)} à la retraite · sans dette {annee(Sc, kc.libre) ?? 'après la fin'}
                  </span>
                </button>
                {comparer && (
                  <label className="sim-carte-cmp note">
                    <input type="checkbox" checked={choix.includes(s.id)} onChange={() => basculer(s.id)} /> À comparer
                  </label>
                )}
                {s.enregistre && retirer && (
                  <form action={retirer} className="sim-carte-retirer">
                    <input type="hidden" name="id" value={s.id} />
                    {question && <input type="hidden" name="question" value={question} />}
                    <button className="b-btn b-btn--quiet" type="submit">Retirer</button>
                  </form>
                )}
              </div>
            )
          })}
        </div>
        <div className="sim-actions">
          <button type="button" className="b-btn" aria-pressed={comparer} onClick={() => setComparer((x) => !x)}>{comparer ? 'Fermer la comparaison' : 'Comparer deux scénarios'}</button>
        </div>
        {comparer && (
          <div className="sim-comparaison">
            <label className="sim-carte-cmp note">
              <input type="checkbox" checked={choix.includes('actuel')} onChange={() => basculer('actuel')} /> Comparer aussi ce qui est à l’écran
            </label>
            {ca && cb ? (
              <Comparatif
                colonnes={[ca.nom, cb.nom]}
                ecart={`Écart, ${ca.nom} moins ${cb.nom}`}
                lignes={[
                  { libelle: `Budget ${ca.k.anPlein}, par mois`, valeurs: [M(ca.k.budgetAn1), M(cb.k.budgetAn1)], ecart: <Ecart d={ca.k.budgetAn1 - cb.k.budgetAn1} f={M} mieux={(d) => d > 0} /> },
                  { libelle: `Dette à la retraite de ${H}`, valeurs: [K(ca.k.detteRetraite), K(cb.k.detteRetraite)], ecart: <Ecart d={ca.k.detteRetraite - cb.k.detteRetraite} f={K} mieux={(d) => d < 0} /> },
                  { libelle: '… en dollars d’aujourd’hui', valeurs: [K(ca.k.detteRetraiteAuj), K(cb.k.detteRetraiteAuj)], ecart: <Ecart d={ca.k.detteRetraiteAuj - cb.k.detteRetraiteAuj} f={K} mieux={(d) => d < 0} /> },
                  { libelle: 'Valeur nette à la retraite (dollars d’aujourd’hui)', valeurs: [K(ca.k.vnRetraite), K(cb.k.vnRetraite)], ecart: <Ecart d={ca.k.vnRetraite - cb.k.vnRetraite} f={K} mieux={(d) => d > 0} /> },
                  { libelle: 'Revenus nets de retraite, par mois', valeurs: [M(ca.k.revRetraite), M(cb.k.revRetraite)], ecart: <Ecart d={ca.k.revRetraite - cb.k.revRetraite} f={M} mieux={(d) => d > 0} /> },
                  { libelle: 'Intérêts payés d’ici la retraite', valeurs: [K(ca.k.interetsRetraite), K(cb.k.interetsRetraite)], ecart: <Ecart d={ca.k.interetsRetraite - cb.k.interetsRetraite} f={K} mieux={(d) => d < 0} /> },
                  { libelle: 'Sans dette', valeurs: [quand(ca.S, ca.k.libre), quand(cb.S, cb.k.libre)], ecart: <EcartAns a={annee(ca.S, ca.k.libre)} b={annee(cb.S, cb.k.libre)} /> },
                ]}
              />
            ) : (
              <p className="note">Cochez deux scénarios à comparer.</p>
            )}
          </div>
        )}
        {enregistrer && (
          <form action={enregistrer} className="sim-garder">
            <input type="hidden" name="leviers" value={JSON.stringify(p)} />
            {question && <input type="hidden" name="question" value={question} />}
            <label className="champ">
              <span>Garder ce qui est à l’écran comme scénario</span>
              <input className="inp" name="nom" required maxLength={60} placeholder="Nom du scénario" />
            </label>
            <button className="b-btn b-btn--pri" type="submit">Enregistrer</button>
          </form>
        )}
      </section>

      {/* 4. Cinq grands leviers, chacun avec son effet. 5. « Tous les réglages ». */}
      <section className="sim-bloc sim-col-g" aria-labelledby="sim-leviers-t">
        <h2 id="sim-leviers-t" className="titre-section sim-titre">Ce que vous pouvez changer</h2>
        <p className="note b-muted">Sous chaque levier, ce qu’il change par rapport à « {refNom} ».</p>
        {avertissements.map((t) => <p key={t} className="err-msg" role="note">{t}</p>)}
        <div className="b-card sim-leviers">
          {cles.map((c) => (
            <div key={c} className="sim-levier">
              <Levier c={cat[c]} p={p} depart={initial} onChange={(v) => setP((x) => changer(x, cat[c], v))} effet={<TexteEffet e={effets[c]} an={k.anPlein} />} avis={c === 'depVie' ? avisVie : undefined} />
              {c === 'chalet' && p.chaletVendu && <Levier c={cat.venteAn} p={p} depart={initial} onChange={(v) => setP((x) => changer(x, cat.venteAn, v))} />}
            </div>
          ))}
        </div>
        <div className="sim-actions">
          <button type="button" className="b-btn b-btn--sec" onClick={() => dialogue.current?.showModal()}>Tous les réglages</button>
          <button type="button" className="b-btn b-btn--quiet" onClick={() => setP(structuredClone(initial))}>Revenir aux valeurs de départ</button>
        </div>
      </section>
      <dialog ref={dialogue} className="sim-dialogue" aria-labelledby="sim-dialogue-t" onClick={(e) => e.target === e.currentTarget && dialogue.current?.close()}>
        <div className="sim-dialogue-corps">
          <header className="sim-dialogue-tete">
            <h2 id="sim-dialogue-t" className="titre-section">Tous les réglages</h2>
            <button type="button" className="b-btn b-btn--quiet" onClick={() => dialogue.current?.close()}>Fermer</button>
          </header>
          <p className="note b-muted">Chaque réglage change la projection tout de suite. Les trois chiffres du haut suivent.</p>
          {reglages.map(([g, ctls]) => (
            <details key={g} className="sim-groupe">
              <summary className="titre-carte">{g}</summary>
              {ctls.map((c) => <Levier key={c.cle} c={c} p={p} depart={initial} onChange={(v) => setP((x) => changer(x, c, v))} />)}
            </details>
          ))}
          <footer className="sim-actions">
            <button type="button" className="b-btn b-btn--quiet" onClick={() => setP(structuredClone(initial))}>Revenir aux valeurs de départ</button>
            <button type="button" className="b-btn b-btn--pri" onClick={() => dialogue.current?.close()}>Voir ce que ça donne</button>
          </footer>
        </div>
      </dialog>

      {/* Le panneau propre à la question. Pour les rentes : les conseils montent ici. */}
      <div className="sim-col-g sim-panneaux">
      {question === 'retraite' && <PanneauRetraite base={base} p={p} S={S} k={k} />}
      {question === 'retraite' && <PanneauRetraits base={base} p={p} appliquer={appliquer} />}
      {question === 'chalet' && chalet && <PanneauChalet p={p} c={chalet} />}
      {question === 'renouvellement' && <PanneauRenouvellement base={base} p={p} prets={prets} terme={terme} appliquer={appliquer} />}
      {question === 'etudes' && <PanneauEtudes enfants={enfants} reee={reee} an0={cal.anDebut} r={etudes} setR={setEtudes} e={calEtudes} />}
      {question === 'rentes' && <BlocConseils liste={rentes} appliquer={appliquer} titre="Quand commencer chaque rente" max={4} />}
      </div>

      {/* 6. Un graphique à la fois. */}
      <div className="sim-graph">
        <Projection base={base} p={p} S={S} refS={r.S} refNom={refNom} />
      </div>

      {/* 7. D'où vient le budget de la première année. */}
      <section id="pont" className="b-card sim-bloc" aria-labelledby="sim-pont-t">
        <h2 id="sim-pont-t" className="titre-section sim-titre">
          Budget {k.anPlein} : {Math.round(fr.bas) !== Math.round(fr.haut) ? fourchette(Math.round(fr.bas * 100), Math.round(fr.haut * 100)) : M(k.budgetAn1)} par mois
        </h2>
        <p className="note b-muted">{k.budgetAn1 < 0 ? 'Un déficit : il est payé par la marge.' : p.surplus === 'dettes' ? 'Un surplus : il va aux dettes.' : 'Un surplus : il est placé.'}</p>
        {fr.causes.length > 0 && (
          <ul className="note sim-liste">
            {fr.causes.map((c) => <li key={c.libelle}>{c.libelle} : {signe(c.effet)} par mois</li>)}
          </ul>
        )}
        <DouVient ouvert={pontOuvert}>
          <p className="note b-muted">Des 12 derniers mois mesurés à l’année {k.anPlein}, par an :</p>
          <div className="b-rows">
            <div className="is-total">
              <span>Ce qui est entré, moins ce qui est sorti, sur les 12 derniers mois</span>
              <span className="b-num">{signe(fluxMesure(bc), K)}</span>
            </div>
            {pont.map((l) => (
              <div key={l.cle}>
                <span>
                  {l.lien ? <Link href={l.lien}>{l.libelle}</Link> : l.libelle}
                  {l.detail && <span className="note b-muted sim-rang-note">{l.detail}</span>}
                </span>
                <span className="b-num">{signe(l.montant, K)}</span>
              </div>
            ))}
            <div className="is-total">
              <span>Budget {k.anPlein}, sur l’année ({M(k.budgetAn1)} par mois)</span>
              <span className="b-num">{signe(k.budgetAn1 * 12, K)}</span>
            </div>
          </div>
          <BudgetLigneParLigne base={base} S={S} />
        </DouVient>
      </section>

      {/* 8. Les conseils. */}
      {question !== 'rentes' && <BlocConseils liste={tousConseils} appliquer={appliquer} titre="Ce que le simulateur vous conseille" max={3} />}

      {/* 9. Ce que la projection suppose. */}
      <section className="sim-bloc sim-suppose">
        <p className="note">
          Ce que la projection suppose : inflation {pct(p.infl)} par an, rendement {pct(p.rend)}, hausse des salaires {pct(p.croiss)}, dépenses à la retraite {p.retDep} % d’aujourd’hui, impôt moyen à la retraite {p.impot} %. <Link href="/patrimoine/hypotheses">Voir et corriger ce que la projection suppose</Link>
        </p>
      </section>
      </div>
    </>
  )
}
