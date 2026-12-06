// Les trois prochains mois : ce qui va entrer et sortir, semaine par semaine, et le solde de la marge qui en suit.
// La prévision part d'aujourd'hui. Entre le dernier solde connu de la marge et aujourd'hui, tout est estimé (et le dit).
// Chaque ligne dit sa source : série de revenus, abonnement, paiement de prêt, frais annuel d'un bien, facture, taxes ou
// assurance lues dans vos documents, intérêts de la marge, boni ou unités d'actions de vos hypothèses. Le reste des
// dépenses suit le rythme des 13 dernières semaines complètes (une moyenne : une grosse dépense irrégulière y pèse).
import { desc, eq, isNotNull } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'
import { fraisDuBien, operationsEntre, paiementsProposes, revenusAttendus } from './analyses'
import { abonnements, dernierJour } from './abonnements'
import { couverture } from './couverture'
import { COMPTES_DU_FLUX } from './ledger/definitions'
import { lireHypotheses } from './simulateur/base'
import { echeancesDocuments } from './aujourdhui/sources-documents'
import { montant } from './format'
import { factures as lireFactures, polices as lirePolices } from './documents/factures'

export type Source = 'revenu' | 'abonnement' | 'pret' | 'frais' | 'facture' | 'taxes' | 'assurance' | 'interets' | 'boni' | 'rythme'
/** `estime` : la date est avant aujourd'hui mais après le dernier solde connu de la marge ; rien ne dit encore si c'est passé. */
export type Prevu = { date: string; nom: string; cents: number; source: Source; note?: string; estime?: boolean }
/** Une semaine de 7 jours (la dernière peut être plus courte), du `debut` au `fin` inclus ; `marge` est le solde le soir du dernier jour. */
export type Semaine = { debut: string; fin: string; entrees: number; sorties: number; marge: number }
export type Estime = { du: string; au: string; jours: number; net: number }
export type Tresorerie = {
  /** Aujourd'hui : le premier jour de la première semaine. */
  depart: string
  fin: string
  /** Les relevés des comptes du flux couvrent tout jusqu'à cette date. */
  relevesJusquau: string
  prevus: Prevu[]
  semaines: Semaine[]
  /** Solde des marges ce matin (négatif = dû) : le dernier connu, plus l'estimation des jours qui ont suivi. */
  margeDepart: number
  /** Le dernier solde connu des marges et sa date. */
  margeConnue: number
  margeDepartDate: string | null
  /** Les jours entre le dernier solde connu et aujourd'hui, estimés ; null s'il n'y en a pas. */
  estime: Estime | null
  /** Dépenses de vie par semaine : moyenne des semaines complètes retenues. */
  rythme: number
  semainesRythme: number
  /** Taux annuel moyen des marges, et le jour où les intérêts sont prélevés (null : taux inconnu). */
  interets: { taux: number; jour: string; suppose: boolean } | null
  pointBas: Semaine | null
}

const J = 86_400_000
const t0 = (d: string) => Date.parse(`${d}T12:00:00Z`)
const plusJours = (d: string, n: number) => new Date(t0(d) + n * J).toISOString().slice(0, 10)
const ecartJours = (de: string, a: string) => Math.round((t0(a) - t0(de)) / J)
const plusMois = (d: string, n: number) => {
  const [a, m, j] = d.split('-').map(Number)
  const x = new Date(Date.UTC(a, m - 1 + n, 1))
  const dernier = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate()
  return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(j, dernier)).padStart(2, '0')}`
}
const finDuMois = (d: string) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).toISOString().slice(0, 10)
const mediane = (xs: number[]) => {
  if (!xs.length) return 0
  const v = [...xs].sort((a, b) => a - b)
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2)
}
const normaliser = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const aujourdhuiIso = () => new Date().toISOString().slice(0, 10)

/** Nombre de semaines complètes retenues pour le rythme, et jusqu'où on remonte pour les trouver. */
export const SEMAINES_RYTHME = 13
const SEMAINES_MAX = 26

/** Un solde de marge en mots : ce qui est dû, ou ce qui est disponible si la dette passe sous zéro. */
export function soldeMarge(cents: number): string {
  const pluriel = Math.abs(cents) >= 200
  return cents < 0 ? `${montant(-cents)} ${pluriel ? 'dus' : 'dû'}` : `${montant(cents)} ${pluriel ? 'disponibles' : 'disponible'}`
}

/** Répète une date au pas donné jusqu'à la fin, à partir de la première échéance après le départ. */
function echeances(prochain: string, pas: (d: string) => string, depart: string, fin: string) {
  const res: string[] = []
  let d = prochain
  for (let i = 0; i < 400 && d <= fin; i++, d = pas(d)) if (d > depart) res.push(d)
  return res
}

/**
 * Jusqu'où vont les relevés : pour chaque compte du flux actif, à relevé attendu et utilisé dans les 4 derniers mois,
 * la dernière date connue (opération ou solde) ; on prend la plus ancienne, pour que chaque semaine retenue soit complète.
 */
export function relevesJusquau(t: BD, aujourdhui: string): string | null {
  const cs = t.select().from(s.compte).all().filter((c) => c.actif && c.releveAttendu && (COMPTES_DU_FLUX as readonly string[]).includes(c.type))
  const recents = new Set(operationsEntre(t, plusJours(aujourdhui, -120), aujourdhui).map((o) => o.compteId))
  const fins: string[] = []
  for (const c of cs) {
    if (!recents.has(c.id)) continue
    const o = t.select({ d: s.operation.dateOperation }).from(s.operation).where(eq(s.operation.compteId, c.id)).orderBy(desc(s.operation.dateOperation)).limit(1).get()?.d
    const so = t.select({ d: s.solde.date }).from(s.solde).where(eq(s.solde.compteId, c.id)).orderBy(desc(s.solde.date)).limit(1).get()?.d
    const f = [o, so].filter((x): x is string => !!x && x <= aujourdhui).sort().pop()
    if (f) fins.push(f)
  }
  return fins.sort()[0] ?? dernierJour(t)
}

export function tresorerie(t: BD, jours = 90, aujourdhui: string = aujourdhuiIso()): Tresorerie | null {
  const releves = relevesJusquau(t, aujourdhui)
  if (!releves) return null
  const depart = aujourdhui
  const fin = plusJours(depart, jours)

  // La marge : le solde connu le plus récent de chaque marge (négatif = dû), et son taux pondéré par ce qui est dû.
  const marges = t.select({ c: s.compte, d: s.dette }).from(s.compte).leftJoin(s.dette, eq(s.dette.compteId, s.compte.id)).where(eq(s.compte.type, 'marge')).all()
  let margeConnue = 0
  let margeDepartDate: string | null = null
  let poids = 0
  let tauxPondere = 0
  let tauxSansSolde: number | null = null
  for (const { c, d } of marges) {
    const so = t.select().from(s.solde).where(eq(s.solde.compteId, c.id)).orderBy(desc(s.solde.date)).limit(1).get()
    if (d?.taux != null) tauxSansSolde ??= d.taux
    if (!so) continue
    margeConnue += so.soldeCents
    if (!margeDepartDate || so.date > margeDepartDate) margeDepartDate = so.date
    if (d?.taux != null) {
      const w = Math.max(1, -so.soldeCents)
      poids += w
      tauxPondere += w * d.taux
    }
  }
  const taux = poids ? tauxPondere / poids : tauxSansSolde
  // Le point de départ du calcul : le dernier solde connu (au plus tard hier) ; sans solde, la fin des relevés.
  const veille = plusJours(depart, -1)
  const debutCalcul = [margeDepartDate ?? releves, veille].sort()[0]

  const prevus: Prevu[] = []
  const ajouter = (p: Prevu) => {
    if (p.date > debutCalcul && p.date <= fin) prevus.push(p.date < depart ? { ...p, estime: true } : p)
  }

  // Revenus qui reviennent (paies, loyer, location) ; une série interrompue n'est pas prévue.
  for (const r of revenusAttendus(t, depart)) {
    if (r.statut === 'interrompu') continue
    const pas = r.frequence === 'aux deux semaines' ? (d: string) => plusJours(d, 14) : r.frequence === 'mensuel' ? (d: string) => plusMois(d, 1) : (d: string) => plusMois(d, 12)
    for (const d of echeances(r.prochain, pas, debutCalcul, fin)) ajouter({ date: d, nom: r.nom, cents: r.montant, source: 'revenu', note: r.frequence })
  }
  // Abonnements encore actifs.
  const abos = abonnements(t).filter((a) => !a.arrete && a.statut !== 'annule' && a.prochain)
  const marchandsAbo = new Set(abos.map((a) => a.marchandId))
  for (const a of abos) for (const d of echeances(a.prochain, (x) => plusMois(x, a.frequence === 'mensuel' ? 1 : 12), debutCalcul, fin)) ajouter({ date: d, nom: a.nom, cents: -a.montantCents, source: 'abonnement' })
  // Paiements des prêts : au jour du dernier paiement reconnu par son texte, sinon le 1er du mois.
  const prets = t.select({ c: s.compte, d: s.dette }).from(s.dette).innerJoin(s.compte, eq(s.compte.id, s.dette.compteId)).where(isNotNull(s.dette.paiementCents)).all()
  const recents = operationsEntre(t, plusJours(debutCalcul, -70), depart)
  for (const { c, d } of prets) {
    if (!d.paiementCents || !c.actif) continue
    const motif = d.motifPaiement ? normaliser(d.motifPaiement) : null
    const dernier = motif ? recents.filter((o) => o.montantCents < 0 && normaliser(o.description).includes(motif)).map((o) => o.dateOperation).sort().at(-1) : undefined
    const pas = d.frequence === 'aux_deux_semaines' ? (x: string) => plusJours(x, 14) : d.frequence === 'hebdomadaire' ? (x: string) => plusJours(x, 7) : (x: string) => plusMois(x, 1)
    const premier = dernier ? pas(dernier) : `${plusMois(debutCalcul, 1).slice(0, 8)}01`
    for (const x of echeances(premier, pas, debutCalcul, fin)) ajouter({ date: x, nom: `Paiement : ${c.nom}`, cents: -d.paiementCents, source: 'pret', note: dernier ? undefined : 'jour supposé' })
  }

  // Ce que vos documents annoncent : taxes et renouvellements d'assurance non payés, factures reçues et à venir.
  // Les paiements passés de ce qui est prévu à part sortent du rythme, pour ne pas compter deux fois.
  const horsRythme = new Set<string>()
  const empreintes = new Set<string>() // « date|montant » : la reprise des relevés recrée les opérations
  const exclure = (id: string | null | undefined, date: string | null | undefined, cents: number | null | undefined) => {
    if (id) horsRythme.add(id)
    if (date && cents) empreintes.add(`${date}|${-Math.abs(cents)}`)
  }
  const docs: Prevu[] = []
  try {
    const aVenir = echeancesDocuments(t, depart)
    const polices = new Map(lirePolices(t, depart).map((p) => [p.id, p]))
    for (const e of aVenir) {
      if (e.payeLe || !e.montantCents) continue
      if (e.genre === 'taxes') docs.push({ date: e.date, nom: e.titre, cents: -e.montantCents, source: 'taxes', note: 'compte de taxes' })
      if (e.genre === 'police') {
        const p = polices.get(e.cle.slice('police:'.length))
        // Une prime prélevée chaque mois est déjà dans le rythme des dépenses.
        if (p?.frequencePaiement === 'mensuel' || (p && !p.frequencePaiement && p.prelevements.n >= 6)) continue
        // La police qui prend la suite, si vous l'avez déjà déposée, donne la nouvelle prime.
        const suite = p && [...polices.values()].find((q) => q.id !== p.id && q.type === p.type && q.bienId === p.bienId && (q.vehicule ?? '') === (p.vehicule ?? '') && q.debut === e.date && q.primeCents)
        docs.push({ date: e.date, nom: e.titre, cents: -(suite?.primeCents ?? e.montantCents), source: 'assurance', note: suite ? 'nouvelle prime' : 'prime au renouvellement' })
      }
    }
    for (const v of t.select().from(s.versementTaxes).all()) exclure(v.operationId, v.opDate, v.opMontantCents)
    // Factures : par compteur (même fournisseur, même lieu, même numéro). Une série régulière continue au même pas.
    const parCompteur = new Map<string, ReturnType<typeof lireFactures>>()
    for (const f of lireFactures(t)) {
      if (f.statut === 'creditee') continue
      const k = f.genre === 'travaux' ? `travaux|${f.id}` : `${f.fournisseurId}|${f.bienId ?? 'famille'}|${f.compte4 ?? ''}`
      parCompteur.set(k, [...(parCompteur.get(k) ?? []), f])
    }
    const marchandDe = new Map(operationsEntre(t, plusJours(depart, -400), depart).map((o) => [o.id, o.marchandId]))
    for (const fs of parCompteur.values()) {
      const v = [...fs].sort((a, b) => (a.echeance ?? a.date).localeCompare(b.echeance ?? b.date))
      // Un service déjà prévu comme abonnement (même marchand) n'est pas prévu une deuxième fois.
      if (v.some((f) => f.paiement && marchandsAbo.has(marchandDe.get(f.paiement.id) ?? ''))) continue
      const nom = (f: (typeof v)[number]) => `${f.fournisseur}${f.bien ? `, ${f.bien.toLowerCase()}` : ''}`
      // Une facture reçue et non payée ; si son échéance est déjà passée (60 jours au plus), elle reste à payer tout de suite.
      for (const f of v) {
        if (f.paiement || f.statut === 'payee') continue
        const due = f.echeance ?? f.date
        if (due <= debutCalcul && ecartJours(due, debutCalcul) <= 60) docs.push({ date: plusJours(debutCalcul, 1), nom: nom(f), cents: -f.montantCents, source: 'facture', note: `en retard depuis le ${Number(due.slice(8, 10))}/${Number(due.slice(5, 7))}` })
        else docs.push({ date: due, nom: nom(f), cents: -f.montantCents, source: 'facture', note: 'facture reçue' })
      }
      const dates = v.map((f) => f.echeance ?? f.date)
      const pas = mediane(dates.slice(1).map((d, i) => ecartJours(dates[i], d)))
      if (v[0].genre !== 'service' || v.length < 2 || pas < 20 || pas > 100) continue
      const der = dates[dates.length - 1]
      if (ecartJours(der, debutCalcul) > 2 * pas) continue // série arrêtée
      const habituel = Math.round(v.slice(-3).reduce((x, f) => x + f.montantCents, 0) / Math.min(3, v.length))
      const suivante = (d: string) => (pas >= 26 && pas <= 35 ? plusMois(d, 1) : pas >= 55 && pas <= 66 ? plusMois(d, 2) : plusJours(d, pas))
      for (let d = suivante(der), i = 0; d <= fin && i < 20; d = suivante(d), i++) docs.push({ date: d, nom: nom(v[v.length - 1]), cents: -habituel, source: 'facture', note: 'comme d’habitude' })
      for (const f of v) if (f.paiement) exclure(f.paiement.id, f.paiement.date, f.montantCents)
    }
  } catch {
    // Les documents ne sont qu'un complément : sans eux, la prévision reste celle des relevés.
  }

  // Frais annuels des biens (taxes, assurance…) : leurs paiements d'il y a un an reviennent, sauf si un document
  // annonce déjà le même genre de frais pour ce bien dans la période.
  const biens = t.select().from(s.bien).all()
  for (const b of biens)
    for (const f of fraisDuBien(t, b.id).filter((x) => x.periode === 'an')) {
      const genre: Source | null = /tax/.test(normaliser(f.nom)) ? 'taxes' : /assur/.test(normaliser(f.nom)) ? 'assurance' : null
      const couvert = genre && docs.some((d) => d.source === genre && normaliser(d.nom).includes(normaliser(b.nom)) && d.date > debutCalcul && d.date <= fin)
      for (const p of paiementsProposes(t, f.id, depart).filter((x) => x.etat !== 'propose')) {
        exclure(p.id, p.date, p.cents)
        if (!couvert) ajouter({ date: plusMois(p.date, 12), nom: `${f.nom} (${b.nom.toLowerCase()})`, cents: -p.cents, source: 'frais', note: 'payé il y a un an' })
      }
    }
  for (const d of docs) ajouter(d)

  // Boni et unités d'actions de vos hypothèses (montants nets).
  const h = lireHypotheses(t)
  for (const r of h.rsu) ajouter({ date: `${r.mois}-15`, nom: 'Unités d’actions (net)', cents: Math.round(r.net * 100), source: 'boni', note: 'ce que la projection suppose' })
  // Le boni : le plus gros dépôt de paie du mois du boni, s'il dépasse nettement une paie habituelle.
  const paies = operationsEntre(t, plusJours(depart, -400), depart).filter((o) => o.categorieId === 'paie' && o.montantCents > 0)
  const paieHabituelle = mediane(paies.map((o) => o.montantCents))
  const boni = paies.filter((o) => Number(o.dateOperation.slice(5, 7)) === h.moisBoni && o.montantCents > paieHabituelle * 1.5).sort((a, b) => b.montantCents - a.montantCents)[0]
  if (boni) ajouter({ date: plusMois(boni.dateOperation, 12), nom: 'Boni annuel (net, comme l’an dernier)', cents: boni.montantCents, source: 'boni', note: 'estimation' })

  // Le rythme des dépenses de vie : moyenne des 13 dernières semaines complètes (fin des relevés comprise), sans
  // les abonnements ni ce qui est prévu à part. Une semaine d'un mois où un relevé manque n'est pas complète.
  const debutHistoire = operationsEntre(t, plusJours(releves, -7 * SEMAINES_MAX - 7), releves).map((o) => o.dateOperation).sort()[0]
  const moisDuReleve = releves.slice(0, 7)
  const moisVus = Array.from({ length: 8 }, (_, i) => plusMois(`${moisDuReleve}-01`, -i).slice(0, 7))
  // Un mois sans aucun relevé ne compte que si les relevés sont suivis ailleurs (sinon, rien n'est déposé comme relevé).
  const couv = couverture(t, moisVus, plusJours(releves, 1))
  const suivis = couv.some((c) => c.etat !== 'vide')
  const incomplets = new Set(couv.filter((c) => c.mois !== moisDuReleve && (c.etat === 'incomplet' || (c.etat === 'vide' && suivis))).map((c) => c.mois))
  const retenues: { de: string; a: string }[] = []
  for (let k = 0; k < SEMAINES_MAX && retenues.length < SEMAINES_RYTHME; k++) {
    const a = plusJours(releves, -7 * k)
    const de = plusJours(a, -6)
    if (!debutHistoire || de < debutHistoire) break
    if (incomplets.has(de.slice(0, 7)) || incomplets.has(a.slice(0, 7))) continue
    retenues.push({ de, a })
  }
  let totalRythme = 0
  if (retenues.length) {
    const vie = operationsEntre(t, retenues[retenues.length - 1].de, releves).filter(
      (o) =>
        o.montantCents < 0 &&
        o.nature === 'depense' &&
        (COMPTES_DU_FLUX as readonly string[]).includes(o.typeCompte) &&
        !(o.marchandId && marchandsAbo.has(o.marchandId)) &&
        !horsRythme.has(o.id) &&
        !empreintes.has(`${o.dateOperation}|${o.montantCents}`),
    )
    for (const o of vie) if (retenues.some((w) => o.dateOperation >= w.de && o.dateOperation <= w.a)) totalRythme -= o.montantCents
  }
  const rythme = retenues.length ? Math.round(totalRythme / retenues.length) : 0

  // Les intérêts de la marge, à leur jour habituel (le dernier prélèvement reconnu), sinon le dernier jour du mois.
  const derniersInterets = operationsEntre(t, plusJours(depart, -120), depart).filter((o) => o.typeCompte === 'marge' && o.nature === 'interets' && o.montantCents < 0).map((o) => o.dateOperation).sort().at(-1)
  const jourInterets = derniersInterets ? Number(derniersInterets.slice(8, 10)) : 31
  const interetsLe = (mois: string) => (jourInterets >= 28 ? finDuMois(`${mois}-01`) : `${mois}-${String(jourInterets).padStart(2, '0')}`)
  const datesInterets = new Set<string>()
  if (taux != null) for (let m = debutCalcul.slice(0, 7); `${m}-01` <= fin; m = plusMois(`${m}-01`, 1).slice(0, 7)) datesInterets.add(interetsLe(m))

  // Jour par jour : le flux net s'ajoute à la marge (votre ligne absorbe le reste) ; les intérêts se calculent sur le
  // solde prévu du jour. Les dépenses de vie s'étalent : un septième du rythme par jour.
  prevus.sort((a, b) => a.date.localeCompare(b.date))
  const parJour = new Map<string, Prevu[]>()
  for (const p of prevus) parJour.set(p.date, [...(parJour.get(p.date) ?? []), p])
  const interetsPrevus: Prevu[] = []
  let solde = margeConnue
  let margeDepart = margeConnue
  let netEstime = 0
  const semaines: Semaine[] = []
  let w: Semaine | null = null
  let reste = 0 // fraction de cent du rythme reportée d'un jour à l'autre
  for (let d = plusJours(debutCalcul, 1); d <= fin; d = plusJours(d, 1)) {
    if (d === depart) margeDepart = solde
    if (d >= depart && (!w || ecartJours(w.debut, d) >= 7)) {
      if (w) semaines.push(w)
      w = { debut: d, fin: d, entrees: 0, sorties: 0, marge: solde }
    }
    const brut = rythme / 7 + reste
    const vieDuJour = Math.round(brut)
    reste = brut - vieDuJour
    let entrees = 0
    let sorties = vieDuJour
    for (const p of parJour.get(d) ?? []) if (p.cents > 0) entrees += p.cents
    else sorties -= p.cents
    solde += entrees - sorties
    if (datesInterets.has(d) && taux != null && solde < 0) {
      const cents = Math.round((-solde * taux) / 100 / 12)
      const p: Prevu = { date: d, nom: 'Intérêts de la marge', cents: -cents, source: 'interets', note: `${String(Math.round(taux * 100) / 100).replace('.', ',')} % par an sur le solde prévu${derniersInterets ? '' : ', jour supposé'}` }
      interetsPrevus.push(d < depart ? { ...p, estime: true } : p)
      solde -= cents
      sorties += cents
    }
    if (d < depart) netEstime += entrees - sorties
    if (w) {
      w.fin = d
      w.entrees += entrees
      w.sorties += sorties
      w.marge = solde
    }
  }
  if (w) semaines.push(w)
  const tous = [...prevus, ...interetsPrevus].sort((a, b) => a.date.localeCompare(b.date))
  const estime: Estime | null = debutCalcul < veille ? { du: plusJours(debutCalcul, 1), au: veille, jours: ecartJours(debutCalcul, veille), net: netEstime } : null
  const pointBas = semaines.reduce<Semaine | null>((x, s2) => (!x || s2.marge < x.marge ? s2 : x), null)
  return {
    depart,
    fin,
    relevesJusquau: releves,
    prevus: tous,
    semaines,
    margeDepart,
    margeConnue,
    margeDepartDate,
    estime,
    rythme,
    semainesRythme: retenues.length,
    interets: taux != null ? { taux, jour: jourInterets >= 28 ? 'le dernier jour du mois' : `le ${jourInterets} du mois`, suppose: !derniersInterets } : null,
    pointBas,
  }
}
