// Les 16 détecteurs d'« Aujourd'hui ». Chacun est une règle ou une statistique testable : il rend des candidats
// chiffrés, jamais un texte inventé. Les seuils par défaut sont ceux de la spec ; « m » les multiplie (× 1,5 à chaque
// « Ne plus me montrer ce genre de chose »). Rien ici ne contient un chiffre de la famille : tout vient de la base.
import { and, asc, desc, eq, inArray, isNull, lte, sql } from 'drizzle-orm'
import * as s from '../db/schema'
import { abonnements, STATUT_LIBELLE } from '../abonnements'
import { budgets, dettes, operationsEntre, reconciliation, revenusAttendus, type LigneBudget, type OpA } from '../analyses'
import { soldeAu } from '../ensemble'
import { dateCourte, montant } from '../format'
import { depensesParCategorieEtMois, estDepense } from '../ledger/definitions'
import { relevesManquants } from '../manques'
import { delai, finDeMois, joursEntre, moisDe, moisPlus, nomDuMois, plusJours } from './dates'
import { consommations, echeancesDocuments, facturesImpayees, prixSuivis, retoursSansRemboursement } from './sources-documents'
import { planDeRedressement } from './sources-plan'
import { memo, type Candidat, type Contexte, type Detecteur } from './types'

const pct = (x: number) => `${Math.round(x * 100)} %`
const virgule = (n: number) => String(n).replace('.', ',')
const mediane = (xs: number[]) => {
  if (!xs.length) return 0
  const v = [...xs].sort((a, b) => a - b)
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}
const lienTransactions = (f: Record<string, string>) => `/transactions?${new URLSearchParams(f).toString()}`

/** Les 12 mois complets avant aujourd'hui, et le mois en cours. */
function moisClos(aujourdhui: string) {
  const courant = moisDe(aujourdhui)
  return { dernier: moisPlus(courant, -1), courant }
}

/** Premier jour connu des données : avant lui, rien n'est « nouveau » ni « inhabituel ». */
function debutDonnees(c: Contexte): string | null {
  return memo(c, 'debut', () => c.bd.select({ d: sql<string | null>`min(${s.operation.dateOperation})` }).from(s.operation).where(eq(s.operation.statut, 'actif')).get()?.d ?? null)
}

/** Le marchand le plus important d'une catégorie un mois donné (« surtout Costco, 2 525 $ en 6 visites »). */
function principalMarchand(ops: OpA[], categorieId: string, m: string) {
  const par = new Map<string, { nom: string; cents: number; n: number }>()
  for (const o of ops) {
    if (o.categorieId !== categorieId || moisDe(o.dateOperation) !== m || !estDepense(o.nature) || !o.marchandNom) continue
    const x = par.get(o.marchandNom) ?? { nom: o.marchandNom, cents: 0, n: 0 }
    x.cents -= o.montantCents
    x.n++
    par.set(o.marchandNom, x)
  }
  return [...par.values()].sort((a, b) => b.cents - a.cents)[0] ?? null
}

// 1. Échéance ------------------------------------------------------------------------------------------------

const echeance: Detecteur = {
  id: 'echeance',
  nom: 'Échéance',
  seuil: '30 jours avant',
  impact: 'Montant dû, ou intérêts en jeu (renouvellement : 1 % du solde)',
  detecter: ({ bd, aujourdhui, m }) => {
    const horizon = Math.round(30 / m)
    const res: Candidat[] = []
    // Renouvellements de prêts et d'hypothèques : les prêts qui finissent leur terme le même jour vont ensemble.
    const lignes = bd
      .select({ c: s.compte, d: s.dette })
      .from(s.dette)
      .innerJoin(s.compte, eq(s.compte.id, s.dette.compteId))
      .where(and(eq(s.compte.actif, true), inArray(s.compte.type, ['hypotheque', 'pret']), sql`${s.dette.finTerme} is not null`))
      .orderBy(asc(s.compte.nom))
      .all()
    const parDate = new Map<string, { noms: string[]; ids: string[]; solde: number; taux: number[] }>()
    for (const { c, d } of lignes) {
      const fin = d.finTerme!
      if (joursEntre(aujourdhui, fin) > horizon) continue
      const so = soldeAu(bd, c.id, aujourdhui)
      const g = parDate.get(fin) ?? { noms: [], ids: [], solde: 0, taux: [] }
      g.noms.push(c.nom)
      g.ids.push(c.id)
      g.solde += so != null ? -so : 0
      if (d.taux != null) g.taux.push(d.taux)
      parDate.set(fin, g)
    }
    const datesRenouvellement: string[] = []
    for (const [fin, g] of parDate) {
      datesRenouvellement.push(fin)
      const unPour100 = Math.round(g.solde / 100)
      const noms = g.noms.length > 1 ? `${g.noms.slice(0, -1).join(', ')} et ${g.noms.at(-1)}` : g.noms[0]
      res.push({
        detecteur: 'echeance',
        cle: `renouvellement:${g.ids.sort().join('+')}:${fin}`,
        genre: 'echeance',
        titre: `Renouvellement : ${noms}, ${delai(aujourdhui, fin)}`,
        texte: `Le terme finit le ${dateCourte(fin)}${g.solde > 0 ? ` : ${montant(g.solde)} à renouveler` : ''}. Comparez au moins deux offres : un point de pourcentage d’écart vaut environ ${montant(unPour100)} d’intérêts par an.`,
        pourquoi: `C’est une date fixe et une grosse somme : chaque point de taux compte pendant tout le terme.${g.taux.length ? ` Taux actuel : ${g.taux.map(virgule).join(' et ')} %.` : ''}`,
        effetAnCents: unPour100,
        confiance: 1,
        date: fin,
        actions: [{ libelle: 'Préparer le renouvellement', href: '/patrimoine/renouvellement' }, { libelle: 'Voir les dettes', href: '/patrimoine/dettes' }],
        fermer: 'C’est fait',
        donnees: { date: dateCourte(fin), solde: montant(g.solde), unPointParAn: montant(unPour100) },
      })
    }
    // Rappels que vous avez ajoutés (cotisation, rendez-vous…). Un rappel de renouvellement déjà couvert par la date
    // de fin de terme d'un prêt (± 3 jours) n'est pas montré deux fois.
    const rappels = bd.select().from(s.rappel).where(isNull(s.rappel.faitLe)).orderBy(asc(s.rappel.date)).all()
    for (const r of rappels) {
      if (joursEntre(aujourdhui, r.date) > horizon) continue
      if (/renouvel/i.test(r.titre) && datesRenouvellement.some((d) => Math.abs(joursEntre(d, r.date)) <= 3)) continue
      res.push({
        detecteur: 'echeance',
        cle: `rappel:${r.id}`,
        genre: 'echeance',
        titre: `${r.titre}, ${delai(aujourdhui, r.date)}`,
        texte: `${r.note ? `${r.note} ` : ''}Date : ${dateCourte(r.date)}.${r.montantCents ? ` En jeu : ${montant(r.montantCents)}.` : ''}`,
        pourquoi: `Un rappel que vous avez ajouté${r.montantCents ? `, avec ${montant(r.montantCents)} en jeu` : ''}. Il reste affiché jusqu’à « C’est fait ».`,
        ...(r.montantCents ? { effetAnCents: r.montantCents } : { impactFixe: 0.5 }),
        confiance: 1,
        date: r.date,
        actions: r.lien ? [{ libelle: 'Ouvrir', href: r.lien }] : [],
        fermer: 'C’est fait',
        donnees: { date: dateCourte(r.date), ...(r.montantCents ? { montant: montant(r.montantCents) } : {}) },
      })
    }
    // Échéances lues dans les documents (lot 4) : versements de taxes, factures, polices, travaux.
    for (const e of echeancesDocuments(bd, aujourdhui)) {
      if (e.payeLe || joursEntre(aujourdhui, e.date) > horizon) continue
      res.push({
        detecteur: 'echeance',
        cle: `document:${e.cle}`,
        genre: 'echeance',
        titre: `${e.titre}, ${delai(aujourdhui, e.date)}`,
        texte: `À payer le ${dateCourte(e.date)}${e.montantCents ? ` : ${montant(e.montantCents)}` : ''}. Le paiement sera reconnu tout seul dans vos relevés.`,
        pourquoi: 'Une date lue sur le document ; l’élément disparaît quand le paiement est trouvé, ou avec « C’est fait ».',
        ...(e.montantCents ? { effetAnCents: e.montantCents } : { impactFixe: 0.5 }),
        confiance: 1,
        date: e.date,
        actions: [{ libelle: 'Voir le document', href: e.lien }],
        fermer: 'C’est fait',
      })
    }
    return res
  },
}

// 2. Revenu attendu absent ------------------------------------------------------------------------------------

const revenuAbsent: Detecteur = {
  id: 'revenu_absent',
  nom: 'Revenu attendu absent',
  seuil: '3 jours ouvrables après la date prévue',
  impact: 'Montant attendu',
  detecter: (ctx) =>
    memo(ctx, 'attendus', () => revenusAttendus(ctx.bd, ctx.aujourdhui))
      .filter((a) => a.statut === 'en_retard')
      .map((a) => ({
        detecteur: 'revenu_absent' as const,
        cle: `revenu:${a.cle}:${a.prochain}`,
        genre: 'observation' as const,
        titre: `${a.nom} : pas encore reçu`,
        texte: `Attendu vers le ${dateCourte(a.prochain)} sur ${a.compte}, environ ${montant(a.montant)} (${a.frequence}). Le relevé va déjà jusqu’au ${dateCourte(a.couvertJusquau)}, sans ce dépôt.`,
        pourquoi: `Ce revenu revient ${a.frequence === 'mensuel' ? 'chaque mois' : a.frequence === 'annuel' ? 'chaque année' : 'aux deux semaines'} ; le dernier date du ${dateCourte(a.dernier)}.`,
        effetAnCents: a.montant,
        confiance: 0.9,
        depuis: a.prochain,
        montantCents: a.montant,
        actions: [{ libelle: 'Voir les revenus', href: '/analyses/revenus' }],
        fermer: 'C’est réglé',
        donnees: { revenu: a.nom, attenduLe: dateCourte(a.prochain), montant: montant(a.montant) },
      })),
}

// 3. Budget dépassé (mois clos) et 4. Rythme d'un budget --------------------------------------------------------

const budgetMoisClos: Detecteur = {
  id: 'budget_mois_clos',
  nom: 'Budget dépassé (mois clos)',
  seuil: 'plus de 150 % du budget (toujours montré), ou plus de 110 % et 100 $',
  impact: 'Dépassement, × 12 s’il se répète 2 mois sur 3',
  detecter: (ctx) => {
    const { bd, aujourdhui, m } = ctx
    const b = memo(ctx, 'budgets', () => budgets(bd, aujourdhui))
    if (!b) return []
    const fin = b.periode.fin
    const ops = operationsEntre(bd, `${moisPlus(fin, -2)}-01`, finDeMois(fin))
    const parCat = depensesParCategorieEtMois(ops)
    const res: Candidat[] = []
    for (const l of b.lignes.filter((x) => x.periode === 'mois')) {
      const depasse = l.depense - l.montant
      const toujours = l.depense > l.montant * 1.5 * m
      if (!toujours && !(l.depense > l.montant * 1.1 * m && depasse > 10_000 * m)) continue
      const trois = [fin, moisPlus(fin, -1), moisPlus(fin, -2)].map((x) => parCat.get(l.categorieId)?.get(x) ?? 0)
      const repete = trois.filter((x) => x > l.montant).length >= 2
      const top = principalMarchand(ops, l.categorieId, fin)
      res.push({
        detecteur: 'budget_mois_clos',
        cle: `budget:${l.categorieId}:${fin}`,
        genre: 'observation',
        titre: `${l.nom} de ${nomDuMois(fin)} : ${montant(l.depense)} pour ${montant(l.montant)} prévus`,
        texte: `${pct(l.depense / l.montant)} du budget, ${montant(depasse)} de trop${top ? `, surtout ${top.nom} (${montant(top.cents)} en ${top.n} fois)` : ''}.${repete ? ' C’est le deuxième mois sur trois au-dessus du budget.' : ''}`,
        pourquoi: toujours ? 'Le mois est clos et le budget est dépassé de plus de 50 % : c’est toujours montré.' : 'Le mois est clos et le budget est dépassé de plus de 10 % et de 100 $.',
        effetAnCents: repete ? depasse * 12 : depasse,
        confiance: 1,
        depuis: finDeMois(fin),
        plancher: toujours ? 0.3 : undefined,
        montantCents: depasse,
        actions: [
          { libelle: 'Voir le budget', href: '/analyses/budget' },
          { libelle: 'Voir les achats', href: lienTransactions({ categorie: l.categorieId, mois: fin }) },
        ],
        donnees: { categorie: l.nom, mois: nomDuMois(fin), depense: montant(l.depense), budget: montant(l.montant), depassement: montant(depasse) },
      })
    }
    return res
  },
}

const rythmeBudget: Detecteur = {
  id: 'rythme_budget',
  nom: 'Rythme d’un budget',
  seuil: 'dès le 8 du mois : dépensé ÷ budget > part du mois × 1,15 et 100 $ de trop projetés ; enveloppe annuelle dépassée depuis son début, ou rythme à plus de 110 % après 60 jours',
  impact: 'Dépassement projeté × 12 (mensuel) ; dépassement de l’enveloppe ou de l’année projetée (annuel)',
  detecter: (ctx) => {
    const { bd, aujourdhui, m } = ctx
    const b = memo(ctx, 'budgets', () => budgets(bd, aujourdhui))
    if (!b) return []
    const res: Candidat[] = []
    for (const l of b.lignes) {
      if (l.periode === 'mois' && l.enCours) {
        const e = l.enCours
        if (Number(e.au.slice(8, 10)) < 8 || e.partDuMois <= 0) continue
        const projete = Math.round(e.depense / e.partDuMois)
        const trop = projete - l.montant
        if (!(e.depense / l.montant > e.partDuMois * 1.15 * m && trop > 10_000 * m)) continue
        res.push({
          detecteur: 'rythme_budget',
          cle: `rythme:${l.categorieId}:${e.mois}`,
          genre: 'observation',
          titre: `${l.nom} : ${pct(e.depense / l.montant)} du budget dépensé au ${Number(e.au.slice(8, 10))} ${nomDuMois(e.mois)}`,
          texte: `${montant(e.depense)} sur ${montant(l.montant)}. À ce rythme, le mois finirait vers ${montant(projete)}, soit ${montant(trop)} de trop.`,
          pourquoi: `Après ${pct(e.partDuMois)} du mois, plus de ${pct(e.partDuMois * 1.15)} du budget est déjà parti.`,
          effetAnCents: trop * 12,
          confiance: 0.85,
          montantCents: trop,
          actions: [{ libelle: 'Voir les achats', href: lienTransactions({ categorie: l.categorieId, mois: e.mois }) }],
          donnees: { categorie: l.nom, depense: montant(e.depense), budget: montant(l.montant), projete: montant(projete) },
        })
      } else if (l.periode === 'an') {
        const a = enveloppeAnnuelle(bd, l, aujourdhui)
        if (!a) continue // champs annuels pas encore là : on se tait plutôt que de juger sur des dépenses d'avant
        const depuisLe = dateCourte(a.debut)
        const trop = a.depense - a.enveloppe
        if (trop > 10_000 * m) {
          res.push({
            detecteur: 'rythme_budget',
            cle: `enveloppe:${l.categorieId}:${a.debut.slice(0, 4)}`,
            genre: 'observation',
            titre: `${l.nom} : ${montant(a.depense)} depuis le ${depuisLe}, pour ${montant(a.enveloppe)} prévus`,
            texte: `${montant(trop)} au-delà de l’enveloppe de la période${a.enveloppe !== l.montant ? ` (${montant(l.montant)} par an, au prorata depuis le ${depuisLe})` : ''}.`,
            pourquoi: 'Seules les dépenses faites depuis le début de l’enveloppe comptent : rien d’avant.',
            effetAnCents: trop,
            confiance: 1,
            montantCents: trop,
            actions: [{ libelle: 'Voir le budget', href: '/analyses/budget' }],
            donnees: { categorie: l.nom, depuis: depuisLe, depense: montant(a.depense), enveloppe: montant(a.enveloppe), depassement: montant(trop) },
          })
          continue
        }
        // Le rythme : seulement après 60 jours, et plus de 10 % au-delà de l'enveloppe annuelle.
        if (a.projete == null || a.jours < 60) continue
        const projeteTrop = a.projete - l.montant
        if (!(a.projete > l.montant * (1 + 0.1 * m) && projeteTrop > 10_000 * m)) continue
        res.push({
          detecteur: 'rythme_budget',
          cle: `enveloppe-rythme:${l.categorieId}:${a.debut.slice(0, 4)}`,
          genre: 'observation',
          titre: `${l.nom} : à ce rythme, ${montant(a.projete)} sur l’année pour ${montant(l.montant)}`,
          texte: `${montant(a.depense)} dépensés depuis le ${depuisLe}, en ${a.jours} jours. À ce rythme, l’année dépasserait l’enveloppe de ${montant(projeteTrop)}.`,
          pourquoi: 'Après 60 jours, le rythme des dépenses dépasse l’enveloppe annuelle de plus de 10 %.',
          effetAnCents: projeteTrop,
          confiance: 0.85,
          montantCents: projeteTrop,
          actions: [{ libelle: 'Voir le budget', href: '/analyses/budget' }],
          donnees: { categorie: l.nom, depuis: depuisLe, depense: montant(a.depense), projete: montant(a.projete), enveloppe: montant(l.montant) },
        })
      }
    }
    return res
  },
}

/** Les champs annuels que `budgets()` rend sur une ligne « an » (chantier C2 de la revue). */
type ChampsAnnuels = { depenseDepuis?: number; enveloppePeriode?: number; projeteAn?: number | null; debutPeriode?: string; depuis?: string }

/**
 * Une enveloppe annuelle, telle que `budgets()` la mesure : dépense et enveloppe de la période (de janvier à décembre,
 * à partir de la date du budget l'année où il est fixé), rythme annualisé. Seul endroit où le détecteur lit ces champs :
 * tant que `budgets()` ne les rend pas, rien (le détecteur se tait plutôt que de juger sur les 12 derniers mois).
 */
export function enveloppeAnnuelle(bd: Contexte['bd'], l: LigneBudget, aujourdhui: string): { debut: string; jours: number; depense: number; enveloppe: number; projete: number | null } | null {
  const x = l as LigneBudget & ChampsAnnuels
  if (typeof x.depenseDepuis !== 'number' || typeof x.enveloppePeriode !== 'number') return null
  const depuis = x.depuis ?? bd.select({ d: s.budget.depuis }).from(s.budget).where(eq(s.budget.categorieId, l.categorieId)).get()?.d ?? null
  const janvier = `${aujourdhui.slice(0, 4)}-01-01`
  const debut = x.debutPeriode ?? (depuis && depuis > janvier ? depuis : janvier)
  return { debut, jours: Math.max(0, joursEntre(debut, aujourdhui)), depense: x.depenseDepuis, enveloppe: x.enveloppePeriode, projete: typeof x.projeteAn === 'number' ? x.projeteAn : null }
}

// 5. Écart d'habitude -------------------------------------------------------------------------------------------

const ecartHabitude: Detecteur = {
  id: 'ecart_habitude',
  nom: 'Écart d’habitude',
  seuil: 'médiane + 3 écarts absolus médians des 12 mois, et + 150 $',
  impact: 'Écart × 12 s’il persiste 2 mois, sinon l’écart',
  detecter: (ctx) => {
    const { bd, aujourdhui, m } = ctx
    const b = memo(ctx, 'budgets', () => budgets(bd, aujourdhui))
    const debut = debutDonnees({ bd, aujourdhui, m })
    if (!b || !debut) return []
    const fin = b.periode.fin
    const avecBudget = new Set(b.lignes.map((l) => l.categorieId))
    const ops = operationsEntre(bd, `${moisPlus(fin, -13)}-01`, finDeMois(fin))
    const parCat = depensesParCategorieEtMois(ops)
    const cats = bd.select().from(s.categorie).where(and(eq(s.categorie.actif, true), eq(s.categorie.nature, 'depense'))).all()
    const res: Candidat[] = []
    const anormal = (cat: string, mois: string) => {
      const avant = Array.from({ length: 12 }, (_, i) => moisPlus(mois, -(i + 1))).filter((x) => x >= moisDe(debut))
      if (avant.length < 4) return null
      const vals = avant.map((x) => parCat.get(cat)?.get(x) ?? 0)
      const med = mediane(vals)
      const mad = mediane(vals.map((v) => Math.abs(v - med)))
      const v = parCat.get(cat)?.get(mois) ?? 0
      return v > med + 3 * mad && v - med > 15_000 * m ? { v, med, mad } : null
    }
    for (const c of cats) {
      if (avecBudget.has(c.id)) continue // les budgets ont leurs propres détecteurs
      const a = anormal(c.id, fin)
      if (!a) continue
      const ecart = Math.round(a.v - a.med)
      const persiste = !!anormal(c.id, moisPlus(fin, -1))
      const top = principalMarchand(ops, c.id, fin)
      res.push({
        detecteur: 'ecart_habitude',
        cle: `habitude:${c.id}:${fin}`,
        genre: 'observation',
        titre: `${c.nom} en ${nomDuMois(fin)} : ${montant(a.v)}, d’habitude ${montant(a.med)}`,
        texte: `${montant(ecart)} de plus que la médiane de vos mois${top ? ` ; le plus gros : ${top.nom} (${montant(top.cents)})` : ''}.${persiste ? ' C’est le deuxième mois de suite.' : ''}`,
        pourquoi: 'Bien au-delà de vos mois habituels (médiane plus trois écarts habituels), et de plus de 150 $.',
        effetAnCents: persiste ? ecart * 12 : ecart,
        confiance: 0.9,
        depuis: finDeMois(fin),
        montantCents: ecart,
        actions: [{ libelle: 'Voir les achats', href: lienTransactions({ categorie: c.id, mois: fin }) }],
        donnees: { categorie: c.nom, mois: nomDuMois(fin), depense: montant(a.v), mediane: montant(Math.round(a.med)) },
      })
    }
    return res
  },
}

// 6. Nouveau marchand -------------------------------------------------------------------------------------------

const nouveauMarchand: Detecteur = {
  id: 'nouveau_marchand',
  nom: 'Nouveau marchand',
  seuil: 'jamais vu, plus de 200 $ ou deuxième prélèvement du même montant',
  impact: 'Montant, ou montant × 12 s’il paraît récurrent',
  detecter: (ctx) => {
    const { bd, aujourdhui, m } = ctx
    const debut = debutDonnees(ctx)
    if (!debut) return []
    const depuis = plusJours(aujourdhui, -45)
    const premiers = bd
      .select({ id: s.marchand.id, nom: s.marchand.nom, premier: sql<string>`min(${s.operation.dateOperation})` })
      .from(s.operation)
      .innerJoin(s.marchand, eq(s.marchand.id, s.operation.marchandId))
      .where(and(eq(s.operation.statut, 'actif'), lte(s.operation.dateOperation, aujourdhui)))
      .groupBy(s.marchand.id)
      .having(sql`min(${s.operation.dateOperation}) >= ${depuis}`)
      .all()
    const res: Candidat[] = []
    for (const p of premiers) {
      // Au début des données, tout est nouveau : il faut 90 jours d'historique avant.
      if (joursEntre(debut, p.premier) < 90) continue
      const ops = bd
        .select({ d: s.operation.dateOperation, c: s.operation.montantCents, nature: s.operation.nature })
        .from(s.operation)
        .where(and(eq(s.operation.marchandId, p.id), eq(s.operation.statut, 'actif'), lte(s.operation.dateOperation, aujourdhui), isNull(s.operation.groupeTransfert)))
        .orderBy(asc(s.operation.dateOperation))
        .all()
        .filter((o) => o.c < 0 && (o.nature == null || estDepense(o.nature)))
      if (!ops.length) continue
      const max = Math.max(...ops.map((o) => -o.c))
      const recurrent = ops.length >= 2 && ops.some((o, i) => i > 0 && Math.abs(o.c - ops[i - 1].c) <= 100)
      if (!(max > 20_000 * m) && !recurrent) continue
      const effet = recurrent ? -ops.at(-1)!.c * 12 : max
      res.push({
        detecteur: 'nouveau_marchand',
        cle: `marchand:${p.id}`,
        genre: 'observation',
        titre: `Nouveau marchand : ${p.nom}`,
        texte: recurrent
          ? `Deux prélèvements de ${montant(-ops.at(-1)!.c, { decimales: true })}, le ${dateCourte(ops.at(-2)!.d)} et le ${dateCourte(ops.at(-1)!.d)} : ça ressemble à un abonnement.`
          : `${montant(max)} le ${dateCourte(ops.find((o) => -o.c === max)!.d)}, chez un marchand jamais vu avant.`,
        pourquoi: recurrent ? 'Un marchand jamais vu qui revient au même montant : un abonnement commence peut-être.' : 'Un marchand jamais vu, pour plus de 200 $.',
        effetAnCents: effet,
        confiance: 1,
        depuis: p.premier,
        montantCents: max,
        actions: [{ libelle: 'Voir les opérations', href: lienTransactions({ marchand: p.id }) }],
        donnees: { marchand: p.nom, montant: montant(max) },
      })
    }
    return res
  },
}

// 7. Hausse de prix ---------------------------------------------------------------------------------------------

const haussePrix: Detecteur = {
  id: 'hausse_prix',
  nom: 'Hausse de prix',
  seuil: '+5 % et +2 $ sur les 3 précédents ; +5 % sur l’an passé (assurance, taxes, évaluation)',
  impact: 'Hausse × fréquence annuelle',
  detecter: (ctx) => {
    const { bd, m } = ctx
    const res: Candidat[] = []
    for (const a of memo(ctx, 'abonnements', () => abonnements(bd))) {
      if (!a.hausse || a.statut !== 'actif' || a.arrete) continue
      const h = a.hausse.a - a.hausse.de
      if (h < 200 * m || h / a.hausse.de < 0.05 * m) continue
      const fois = a.frequence === 'mensuel' ? 12 : 1
      res.push({
        detecteur: 'hausse_prix',
        cle: `hausse:${a.marchandId}:${a.hausse.a}`,
        genre: 'observation',
        titre: `${a.nom} : ${montant(a.hausse.de, { decimales: true })} → ${montant(a.hausse.a, { decimales: true })}`,
        texte: `Le prix a monté de ${pct(h / a.hausse.de)} au dernier prélèvement (${dateCourte(a.dernier)}) : ${montant(h * fois)} de plus par an.`,
        pourquoi: 'Plus de 5 % et 2 $ au-dessus des trois prélèvements d’avant.',
        effetAnCents: h * fois,
        confiance: 1,
        depuis: a.dernier,
        montantCents: h,
        actions: [{ libelle: 'Voir les abonnements', href: '/transactions/abonnements' }],
        donnees: { service: a.nom, avant: montant(a.hausse.de, { decimales: true }), apres: montant(a.hausse.a, { decimales: true }) },
      })
    }
    for (const p of prixSuivis(bd)) {
      const pts = [...p.points].sort((x, y) => x.date.localeCompare(y.date))
      if (pts.length < 2) continue
      const der = pts.at(-1)!
      const annuel = p.genre === 'police' || p.genre === 'taxes' || p.genre === 'evaluation'
      const ref = annuel ? pts.at(-2)!.montantCents : mediane(pts.slice(-4, -1).map((x) => x.montantCents))
      const h = der.montantCents - ref
      if (ref <= 0 || h / ref < 0.05 * m || (!annuel && h < 200 * m)) continue
      const fois = annuel ? 1 : Math.max(1, Math.round(365 / Math.max(1, joursEntre(pts.at(-2)!.date, der.date))))
      res.push({
        detecteur: 'hausse_prix',
        cle: `hausse-doc:${p.cle}:${der.date}`,
        genre: 'observation',
        titre: `${p.nom} : ${montant(ref)} → ${montant(der.montantCents)}`,
        texte: p.genre === 'evaluation' ? `L’évaluation foncière monte de ${pct(h / ref)} ; les taxes suivent souvent.` : `Hausse de ${pct(h / ref)} : ${montant(h * fois)} de plus par an.`,
        pourquoi: annuel ? 'Plus de 5 % au-dessus de l’an passé.' : 'Plus de 5 % et 2 $ au-dessus des trois fois d’avant.',
        ...(p.genre === 'evaluation' ? { impactFixe: 0.3 } : { effetAnCents: h * fois }),
        confiance: 1,
        depuis: der.date,
        montantCents: h,
        actions: [{ libelle: 'Voir les factures', href: '/transactions/factures' }],
      })
    }
    return res
  },
}

// 8. Frais ou intérêts inhabituels ------------------------------------------------------------------------------

/** Le « type » d'un frais : sa description sans chiffres. */
const typeDeFrais = (d: string) => d.toUpperCase().replace(/[0-9#*/.,$-]+/g, ' ').replace(/\s+/g, ' ').trim()

const fraisInhabituels: Detecteur = {
  id: 'frais_inhabituels',
  nom: 'Frais ou intérêts inhabituels',
  seuil: 'nouveau type de frais, ou total du mois > médiane × 1,5 + 25 $',
  impact: 'Montant × 12',
  detecter: (ctx) => {
    const { bd, aujourdhui, m } = ctx
    const debut = debutDonnees(ctx)
    if (!debut) return []
    const { dernier } = moisClos(aujourdhui)
    const ops = operationsEntre(bd, `${moisPlus(dernier, -12)}-01`, aujourdhui).filter(
      (o) => o.montantCents < 0 && (o.categorieId === 'frais' || (o.nature === 'interets' && o.typeCompte === 'carte')),
    )
    const res: Candidat[] = []
    // Nouveau type : jamais vu dans les 12 mois d'avant (avec au moins 90 jours d'historique).
    const recents = ops.filter((o) => o.dateOperation >= plusJours(aujourdhui, -45))
    const anciens = new Set(ops.filter((o) => o.dateOperation < plusJours(aujourdhui, -45)).map((o) => typeDeFrais(o.description)))
    const vus = new Set<string>()
    for (const o of recents) {
      const t = typeDeFrais(o.description)
      if (anciens.has(t) || vus.has(t) || joursEntre(debut, o.dateOperation) < 90) continue
      vus.add(t)
      const interetsCarte = o.nature === 'interets' && o.typeCompte === 'carte'
      res.push({
        detecteur: 'frais_inhabituels',
        cle: `frais-nouveau:${t}`,
        genre: 'observation',
        titre: interetsCarte ? `Intérêts sur ${o.compteNom} : ${montant(-o.montantCents, { decimales: true })}` : `Nouveau frais : ${o.description}`,
        texte: interetsCarte
          ? `Le ${dateCourte(o.dateOperation)}. Une carte payée en entier chaque mois n’a pas d’intérêts : vérifiez le dernier paiement.`
          : `${montant(-o.montantCents, { decimales: true })} le ${dateCourte(o.dateOperation)} sur ${o.compteNom} ; ce frais n’apparaissait pas avant.`,
        pourquoi: 'Un type de frais jamais vu dans vos 12 derniers mois.',
        effetAnCents: -o.montantCents * 12,
        confiance: 1,
        depuis: o.dateOperation,
        montantCents: -o.montantCents,
        actions: [{ libelle: 'Voir l’opération', href: lienTransactions({ q: o.description.slice(0, 30), mois: moisDe(o.dateOperation) }) }],
        donnees: { frais: o.description, montant: montant(-o.montantCents, { decimales: true }) },
      })
    }
    // Total du mois clos au-delà de l'habitude.
    const parMois = new Map<string, number>()
    for (const o of ops) parMois.set(moisDe(o.dateOperation), (parMois.get(moisDe(o.dateOperation)) ?? 0) - o.montantCents)
    const avant = Array.from({ length: 12 }, (_, i) => moisPlus(dernier, -(i + 1))).filter((x) => x >= moisDe(debut))
    if (avant.length >= 4) {
      const med = mediane(avant.map((x) => parMois.get(x) ?? 0))
      const v = parMois.get(dernier) ?? 0
      if (v > med * 1.5 * m + 2_500 * m) {
        const ecart = Math.round(v - med)
        res.push({
          detecteur: 'frais_inhabituels',
          cle: `frais-mois:${dernier}`,
          genre: 'observation',
          titre: `Frais de ${nomDuMois(dernier)} : ${montant(v)}, d’habitude ${montant(Math.round(med))}`,
          texte: `${montant(ecart)} de frais et d’intérêts de carte de plus qu’un mois habituel.`,
          pourquoi: 'Le total du mois dépasse une fois et demie la médiane, plus 25 $.',
          effetAnCents: ecart * 12,
          confiance: 1,
          depuis: finDeMois(dernier),
          montantCents: ecart,
          actions: [{ libelle: 'Voir les frais', href: lienTransactions({ categorie: 'frais', mois: dernier }) }],
        })
      }
    }
    return res
  },
}

// 9. Trajectoire de la marge ------------------------------------------------------------------------------------

const trajectoireMarge: Detecteur = {
  id: 'trajectoire_marge',
  nom: 'Trajectoire de la marge',
  seuil: 'pente sur 90 jours > +1 000 $/mois, ou nouveau sommet',
  impact: 'Pente × 12 × taux de la marge (intérêts ajoutés)',
  detecter: ({ bd, aujourdhui, m }) => {
    const res: Candidat[] = []
    const marges = bd.select({ c: s.compte, d: s.dette }).from(s.compte).leftJoin(s.dette, eq(s.dette.compteId, s.compte.id)).where(and(eq(s.compte.type, 'marge'), eq(s.compte.actif, true))).all()
    for (const { c, d } of marges) {
      const der = bd.select().from(s.solde).where(and(eq(s.solde.compteId, c.id), lte(s.solde.date, aujourdhui))).orderBy(desc(s.solde.date)).limit(1).get()
      if (!der) continue
      const fin = der.date
      const avant = soldeAu(bd, c.id, plusJours(fin, -90))
      if (avant == null) continue
      const dette = -der.soldeCents
      const pente = Math.round((dette - -avant) / 3) // par mois
      const ancienMax = bd
        .select({ m: sql<number | null>`max(-${s.solde.soldeCents})` })
        .from(s.solde)
        .where(and(eq(s.solde.compteId, c.id), sql`${s.solde.date} < ${plusJours(fin, -31)}`))
        .get()?.m
      const sommet = ancienMax != null && dette > ancienMax && pente > 0
      if (!(pente > 100_000 * m) && !sommet) continue
      const taux = d?.taux ?? null
      const effet = taux != null ? Math.round((Math.max(pente, 0) * 12 * taux) / 100) : 0
      const an = soldeAu(bd, c.id, plusJours(fin, -365))
      const sur12 = an != null ? dette - -an : null
      res.push({
        detecteur: 'trajectoire_marge',
        cle: `marge:${c.id}`,
        genre: 'observation',
        titre: sommet ? `${c.nom} atteint un sommet : ${montant(dette)}` : `${c.nom} monte de ${montant(pente)} par mois`,
        texte: `${sur12 != null ? `${montant(sur12, { signe: true })} en 12 mois. ` : ''}Sur 90 jours, elle monte d’environ ${montant(pente)} par mois${taux != null ? ` ; à ${virgule(taux)} %, chaque année de ce rythme ajoute environ ${montant(effet)} d’intérêts` : ''}.`,
        pourquoi: 'La marge est le réservoir de vos dépenses : quand elle monte, c’est que plus d’argent sort qu’il n’en entre.',
        ...(taux != null ? { effetAnCents: effet } : { impactFixe: 0.3 }),
        confiance: 1,
        depuis: fin,
        montantCents: pente,
        actions: [
          { libelle: 'Voir le flux', href: '/analyses/flux' },
          { libelle: 'Voir les dettes', href: '/patrimoine/dettes' },
        ],
        donnees: { marge: c.nom, solde: montant(dette), parMois: montant(pente), ...(sur12 != null ? { sur12Mois: montant(sur12) } : {}) },
      })
    }
    return res
  },
}

// 10. Facture impayée, 11. Consommation anormale, 13. Retour sans remboursement (documents du lot 4) ----------

const factureImpayee: Detecteur = {
  id: 'facture_impayee',
  nom: 'Facture impayée',
  seuil: 'échéance passée de 3 jours sans paiement',
  impact: 'Montant + frais de retard connus',
  detecter: ({ bd, aujourdhui }) =>
    facturesImpayees(bd, aujourdhui).map((f) => ({
      detecteur: 'facture_impayee' as const,
      cle: `impayee:${f.cle}`,
      genre: 'echeance' as const,
      titre: `${f.titre} : pas de paiement trouvé`,
      texte: `${montant(f.montantCents, { decimales: true })}, à payer le ${dateCourte(f.echeance)}. Aucun paiement à ce fournisseur dans vos relevés depuis.`,
      pourquoi: 'L’échéance est passée de plus de 3 jours et aucun paiement ne correspond.',
      effetAnCents: f.montantCents + (f.fraisRetardCents ?? 0),
      confiance: 1,
      date: f.echeance,
      actions: [{ libelle: 'Voir la facture', href: f.lien }],
      fermer: 'C’est payé',
    })),
}

const consommation: Detecteur = {
  id: 'consommation',
  nom: 'Consommation anormale',
  seuil: '+20 % par rapport à la même période l’an passé (ou à la moyenne)',
  impact: 'Coût de l’excédent × périodes par an',
  detecter: ({ bd, m }) => {
    const res: Candidat[] = []
    const parCompteur = new Map<string, ReturnType<typeof consommations>>()
    for (const x of consommations(bd)) parCompteur.set(x.compteur, [...(parCompteur.get(x.compteur) ?? []), x])
    for (const [compteur, liste] of parCompteur) {
      const v = [...liste].sort((a, b) => a.fin.localeCompare(b.fin))
      const der = v.at(-1)!
      const jours = Math.max(1, joursEntre(der.debut, der.fin))
      const parJour = der.quantite / jours
      const anPasse = v.find((x) => Math.abs(joursEntre(x.fin, plusJours(der.fin, -365))) <= 20)
      const refs = anPasse ? [anPasse] : v.slice(0, -1)
      if (!refs.length) continue
      const ref = refs.reduce((t, x) => t + x.quantite / Math.max(1, joursEntre(x.debut, x.fin)), 0) / refs.length
      if (ref <= 0 || parJour / ref - 1 < 0.2 * m) continue
      const excedent = (parJour - ref) * jours
      const cout = Math.round((der.montantCents * excedent) / der.quantite)
      res.push({
        detecteur: 'consommation',
        cle: `conso:${der.cle}`,
        genre: 'observation',
        titre: `${compteur} : ${pct(parJour / ref - 1)} de plus ${anPasse ? 'que l’an passé' : 'que d’habitude'}`,
        texte: `${Math.round(der.quantite)} ${der.unite} du ${dateCourte(der.debut)} au ${dateCourte(der.fin)} ; l’excédent coûte environ ${montant(cout)}.`,
        pourquoi: anPasse ? 'Comparé à la même période l’an passé, par jour.' : 'Comparé à la moyenne des factures d’avant, par jour.',
        effetAnCents: cout * Math.max(1, Math.round(365 / jours)),
        confiance: 1,
        depuis: der.fin,
        montantCents: cout,
        actions: [{ libelle: 'Voir les factures', href: '/transactions/factures' }],
      })
    }
    return res
  },
}

const retourAmazon: Detecteur = {
  id: 'retour_amazon',
  nom: 'Retour sans remboursement',
  seuil: '21 jours après le retour',
  impact: 'Prix de l’article, taxes comprises',
  detecter: ({ bd, aujourdhui }) =>
    retoursSansRemboursement(bd, aujourdhui).map((r) => ({
      detecteur: 'retour_amazon' as const,
      cle: `retour:${r.cle}`,
      genre: 'observation' as const,
      titre: `Retour sans remboursement : ${r.article}`,
      texte: `Retourné le ${dateCourte(r.dateRetour)} ; ${montant(r.montantCents, { decimales: true })} pas encore remboursés.`,
      pourquoi: 'Aucun remboursement trouvé 21 jours après le retour.',
      effetAnCents: r.montantCents,
      confiance: 1,
      depuis: plusJours(r.dateRetour, 21),
      montantCents: r.montantCents,
      actions: [],
      fermer: 'C’est remboursé',
    })),
}

// 12. Relevé manquant (et réconciliation au-delà de 0,5 %) -----------------------------------------------------

const releveManquant: Detecteur = {
  id: 'releve_manquant',
  nom: 'Relevé manquant',
  seuil: '10 jours après la fin du cycle ; chiffres qui ne se vérifient pas (même seuil que l’écran Vérification des chiffres)',
  impact: 'Fixe 0,5, traité comme une échéance',
  detecter: ({ bd, aujourdhui, m }) => {
    const res: Candidat[] = []
    for (const x of relevesManquants(bd, aujourdhui)) {
      if (x.type === 'aucun') continue
      const date = x.type === 'attendu' ? plusJours(x.attenduLe!, Math.round(10 * m)) : plusJours(x.au!, 1)
      if (date > aujourdhui) continue
      res.push({
        detecteur: 'releve_manquant',
        cle: `releve:${x.compteId}:${x.du ?? x.attenduLe}`,
        genre: 'echeance',
        titre: x.type === 'attendu' ? `Relevé manquant : ${x.compte}` : `Trou dans les relevés : ${x.compte}`,
        texte:
          x.type === 'attendu'
            ? `Le relevé qui commence le ${dateCourte(x.du!)} était attendu vers le ${dateCourte(x.attenduLe!)}. Sans lui, le mois reste incomplet et la vérification des chiffres attend.`
            : `Il manque la période du ${dateCourte(x.du!)} au ${dateCourte(x.au!)}.`,
        pourquoi: 'Sans ce relevé, les analyses du mois sont incomplètes.',
        impactFixe: 0.5,
        confiance: 1,
        date: x.type === 'attendu' ? x.attenduLe! : x.au!,
        actions: [{ libelle: 'Déposer', href: '/deposer' }],
        fermer: 'Pas de relevé pour cette période',
      })
    }
    const r = reconciliation(bd, aujourdhui)
    const v = verificationDe(r)
    if (r && v) {
      // La vérification de l'écran Réconciliation (C2) : même seuil, même verdict que l'écran.
      const ecart = Math.abs(v.flux.ecart) >= Math.abs(v.vn.ecart) ? v.flux.ecart : v.vn.ecart
      if (v.tient === false && Math.abs(ecart) > v.seuil * m) {
        res.push({
          detecteur: 'releve_manquant',
          cle: `reconciliation:${r.periode.fin}`,
          genre: 'observation',
          titre: `Vérification des chiffres : ${montant(ecart, { signe: true })} inexpliqués sur 12 mois`,
          texte: `Au-delà du seuil de ${montant(v.seuil)}. Le plus souvent : un relevé manquant, un virement vers un prêt ou un placement pas encore classé, ou une évaluation à saisir.`,
          pourquoi: 'Les chiffres mesurés ne se rejoignent pas : il manque probablement une pièce.',
          impactFixe: 0.5,
          confiance: 1,
          depuis: finDeMois(r.periode.fin),
          montantCents: ecart,
          actions: [{ libelle: 'Voir la vérification', href: '/analyses/reconciliation' }],
        })
      }
    } else if (r && Math.abs(r.vn.apres.nette) > 0) {
      const p = Math.abs(r.vn.ecart) / Math.abs(r.vn.apres.nette)
      if (p > 0.005 * m) {
        res.push({
          detecteur: 'releve_manquant',
          cle: `reconciliation:${r.periode.fin}`,
          genre: 'observation',
          titre: `Vérification des chiffres : ${montant(r.vn.ecart, { signe: true })} inexpliqués sur 12 mois`,
          texte: `${(p * 100).toFixed(1).replace('.', ',')} % de la valeur nette, au-delà du seuil de 0,5 %. Le plus souvent : un relevé manquant, un virement vers un prêt ou un placement pas encore classé, ou une évaluation à saisir.`,
          pourquoi: 'Le flux mesuré et la variation des soldes ne se rejoignent pas : il manque probablement une pièce.',
          impactFixe: 0.5,
          confiance: 1,
          depuis: finDeMois(r.periode.fin),
          montantCents: r.vn.ecart,
          actions: [{ libelle: 'Voir la vérification', href: '/analyses/reconciliation' }],
        })
      }
    }
    return res
  },
}

/** La vérification de `reconciliation()` (C2 de la revue), si elle existe ; sinon l'ancien seuil de 0,5 % s'applique. */
type Verification = { seuil: number; flux: { ecart: number; tient: boolean | null }; vn: { ecart: number; tient: boolean | null }; tient: boolean | null }
function verificationDe(r: ReturnType<typeof reconciliation>): Verification | null {
  const v = (r as (typeof r & { verification?: Verification }) | null)?.verification
  return v && typeof v.seuil === 'number' ? v : null
}

// 14. Abonnement qui revient ------------------------------------------------------------------------------------

const abonnementRevient: Detecteur = {
  id: 'abonnement_revient',
  nom: 'Abonnement qui revient',
  seuil: 'dès 1 $',
  impact: 'Montant × 12',
  detecter: (ctx) =>
    memo(ctx, 'abonnements', () => abonnements(ctx.bd))
      .filter((a) => a.revient)
      .map((a) => ({
        detecteur: 'abonnement_revient' as const,
        cle: `revient:${a.marchandId}:${a.revient!.date}`,
        genre: 'observation' as const,
        titre: `${a.nom} prélevé de nouveau`,
        texte: `Marqué « ${STATUT_LIBELLE[a.statut]} » le ${dateCourte(a.depuis!)}, il a été prélevé de ${montant(a.revient!.cents, { decimales: true })} le ${dateCourte(a.revient!.date)}.${a.statut === 'a_bloquer' ? ' Demandez à la banque de bloquer ce marchand.' : ''}`,
        pourquoi: 'Un service que vous aviez décidé d’arrêter coûte encore.',
        effetAnCents: a.revient!.cents * (a.frequence === 'mensuel' ? 12 : 1),
        confiance: 1,
        depuis: a.revient!.date,
        montantCents: a.revient!.cents,
        actions: [{ libelle: 'Voir les abonnements', href: '/transactions/abonnements' }],
        donnees: { service: a.nom, montant: montant(a.revient!.cents, { decimales: true }) },
      })),
}

// 15. Plan de redressement --------------------------------------------------------------------------------------

const plan: Detecteur = {
  id: 'plan',
  nom: 'Notre plan',
  seuil: 'retard cumulé de plus de 1 000 $ sur deux mois clos de suite',
  impact: 'Écart cumulé',
  detecter: ({ bd, aujourdhui }) => {
    const p = planDeRedressement(bd, aujourdhui)
    if (!p) return []
    const sous = p.reelCents < p.cibleCents
    const retard = -p.cumulEcartCents > p.cibleMensuelleCents
    if (!sous && !retard) return []
    return [
      {
        detecteur: 'plan',
        cle: `plan:${p.moisClos}`,
        genre: 'observation',
        titre: sous ? `Notre plan : ${nomDuMois(p.moisClos)} sous la cible` : 'Notre plan : en retard sur la cible',
        texte: `Flux de ${nomDuMois(p.moisClos)} : ${montant(p.reelCents, { signe: true })} pour une cible de ${montant(p.cibleCents, { signe: true })}${p.cumulEcartCents < 0 ? ` ; ${montant(-p.cumulEcartCents)} de retard cumulé depuis le début du plan` : ` ; le plan reste en avance de ${montant(p.cumulEcartCents)}`}.`,
        pourquoi: 'Le plan suit la projection du simulateur ; un mois sous la cible repousse la date sans dette.',
        effetAnCents: Math.abs(p.cumulEcartCents),
        confiance: 1,
        depuis: finDeMois(p.moisClos),
        montantCents: p.cumulEcartCents,
        actions: [{ libelle: 'Voir le plan', href: '/analyses/plan' }],
      },
    ]
  },
}

// 16. Recommandation (règles écrites seulement) ---------------------------------------------------------------

/** Familles de services qui font la même chose : deux de la même famille, c'est un doublon possible. */
export const FAMILLES_SERVICES: { nom: string; motif: RegExp; ia?: boolean }[] = [
  { nom: 'assistants d’IA', motif: /\b(claude|anthropic|openai|chatgpt|cursor|perplexity|gemini|copilot|mistral|elevenlabs|midjourney)\b/i, ia: true },
  { nom: 'vidéo en continu', motif: /\b(netflix|disney|crave|prime video|apple tv|paramount|max\.com|hbo)\b/i },
  { nom: 'musique en continu', motif: /\b(spotify|apple music|youtube premium|youtube music|deezer|tidal)\b/i },
  { nom: 'stockage en ligne', motif: /\b(icloud|google one|google storage|dropbox|onedrive)\b/i },
]

const recommandation: Detecteur = {
  id: 'recommandation',
  nom: 'Recommandation',
  seuil: 'règles écrites : dette chère et source moins chère, revenu exceptionnel à venir, doublon de services, revenus du chalet près de 30 000 $',
  impact: 'Économie calculée',
  detecter: (ctx) => {
    const { bd, aujourdhui } = ctx
    const res: Candidat[] = []
    const d = dettes(bd, aujourdhui)
    // a. Dette à plus de 8 % alors qu'une marge à moins de 5 % est disponible (règle de l'écran Dettes).
    for (const r of d.recommandations) {
      if (!r.economieAn || r.economieAn <= 0) continue
      res.push({
        detecteur: 'recommandation',
        cle: `taux:${r.titre}`,
        genre: 'recommandation',
        titre: r.titre,
        texte: `${r.detail} Économie : environ ${montant(r.economieAn)} par an.`,
        pourquoi: 'Règle écrite : une dette à plus de 8 % alors qu’une source à moins de 5 % est disponible.',
        effetAnCents: r.economieAn,
        confiance: 1,
        montantCents: r.economieAn,
        actions: [{ libelle: 'Voir les dettes', href: '/patrimoine/dettes' }],
        donnees: { economieParAn: montant(r.economieAn) },
      })
    }
    // b. Revenu exceptionnel à venir : un gros dépôt reçu à la même période l'an passé (boni, unités d'actions).
    const marge = d.dettes.filter((x) => x.type === 'marge' && x.taux != null).sort((a, b) => b.solde - a.solde)[0]
    const anPasse = operationsEntre(bd, plusJours(aujourdhui, -365), plusJours(aujourdhui, -365 + 60)).filter(
      (o) => o.nature === 'revenu' && o.montantCents >= 500_000 && (o.typeCompte === 'cheques' || o.typeCompte === 'marge'),
    )
    const series = new Set(memo(ctx, 'attendus', () => revenusAttendus(bd, aujourdhui)).filter((a) => a.frequence !== 'annuel').map((a) => a.nom))
    for (const o of anPasse) {
      const nom = o.marchandNom ?? o.description
      if (series.has(nom) && o.montantCents < 1_000_000) continue // une paie ordinaire, pas un revenu exceptionnel
      const prevu = plusJours(o.dateOperation, 365)
      const effet = marge ? Math.round((o.montantCents * marge.taux!) / 100) : 0
      res.push({
        detecteur: 'recommandation',
        cle: `exceptionnel:${o.id}`,
        genre: 'recommandation',
        titre: `Vers le ${dateCourte(prevu)} : ${nom}, environ ${montant(o.montantCents)} l’an passé`,
        texte: `Si ce revenu revient, le verser sur ${marge ? marge.nom : 'la dette la plus chère'} ${marge ? `(${virgule(marge.taux!)} %) économise environ ${montant(effet)} d’intérêts par an` : 'réduit les intérêts'}, à condition de vivre sans lui : le budget doit tenir sur le salaire seul.`,
        pourquoi: `Règle écrite : un revenu exceptionnel à venir. Le ${dateCourte(o.dateOperation)}, ${montant(o.montantCents)} sont arrivés sur ${o.compteNom}.`,
        ...(marge ? { effetAnCents: effet } : { impactFixe: 0.3 }),
        confiance: 0.7,
        montantCents: o.montantCents,
        actions: [{ libelle: 'Voir les revenus', href: '/analyses/revenus' }],
        donnees: { revenu: nom, montantAnPasse: montant(o.montantCents), ...(marge ? { interetsEvites: montant(effet) } : {}) },
      })
    }
    // c. Doublons de services : deux services de la même famille encore payés.
    const actifs = memo(ctx, 'abonnements', () => abonnements(bd)).filter((a) => a.genre === 'abonnement' && a.statut === 'actif' && a.payeCes3Mois && a.parMoisCents > 0)
    for (const f of FAMILLES_SERVICES) {
      const g = actifs.filter((a) => f.motif.test(a.nom)).sort((a, b) => b.parMoisCents - a.parMoisCents)
      if (g.length < 2) continue
      const economie = g.slice(1).reduce((t, a) => t + a.parMoisCents, 0) * 12
      res.push({
        detecteur: 'recommandation',
        cle: `doublon:${f.nom}:${g.map((a) => a.marchandId).sort().join('+')}`,
        genre: 'recommandation',
        titre: `Doublon possible : ${g.map((a) => a.nom).join(' et ')}`,
        texte: `${g.length} ${f.nom} payés, ${montant(g.reduce((t, a) => t + a.parMoisCents, 0))} par mois. N’en garder qu’un économiserait environ ${montant(economie)} par an.${f.ia ? ' Usage personnel : ce n’est pas une dépense déductible.' : ''}`,
        pourquoi: 'Règle écrite : deux services qui font la même chose.',
        effetAnCents: economie,
        confiance: 1,
        montantCents: economie,
        actions: [{ libelle: 'Voir les abonnements', href: '/transactions/abonnements' }],
        donnees: { services: g.map((a) => a.nom).join(', '), economieParAn: montant(economie) },
      })
    }
    // d. Revenus du chalet près du seuil de 30 000 $ sur quatre trimestres (TPS et TVQ).
    const chalet = operationsEntre(bd, plusJours(aujourdhui, -365), aujourdhui).filter((o) => o.categorieId === 'location-chalet' && o.montantCents > 0)
    const total = chalet.reduce((t, o) => t + o.montantCents, 0)
    if (total >= 2_700_000) {
      res.push({
        detecteur: 'recommandation',
        cle: `chalet-taxes:${total >= 3_000_000 ? 'depasse' : 'proche'}`,
        genre: 'recommandation',
        titre: `Revenus du chalet : ${montant(total)} sur 12 mois, ${total >= 3_000_000 ? 'au-delà' : 'près'} du seuil de 30 000 $`,
        texte: 'Au-delà de 30 000 $ sur quatre trimestres, la location directe doit percevoir la TPS et la TVQ ; la taxe sur l’hébergement de 3,5 % et le numéro CITQ s’appliquent aussi. À confirmer avec votre fiscaliste.',
        pourquoi: 'Règle écrite : alerte quand les revenus du chalet sur 12 mois approchent 30 000 $.',
        impactFixe: 0.6,
        confiance: 1,
        montantCents: total,
        actions: [{ libelle: 'Voir le chalet', href: '/analyses/immeubles?bien=chalet' }],
      })
    }
    return res
  },
}

export const DETECTEURS: Detecteur[] = [
  echeance,
  revenuAbsent,
  budgetMoisClos,
  rythmeBudget,
  ecartHabitude,
  nouveauMarchand,
  haussePrix,
  fraisInhabituels,
  trajectoireMarge,
  factureImpayee,
  consommation,
  releveManquant,
  retourAmazon,
  abonnementRevient,
  plan,
  recommandation,
]
