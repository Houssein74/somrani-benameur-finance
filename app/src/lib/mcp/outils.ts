// Les outils MCP de Boussole, en lecture seule : les mêmes fonctions et les mêmes règles comptables que les écrans.
// Aucun outil n'écrit dans la base (les outils d'écriture viendront plus tard, désactivés par défaut).
import type { BD } from '@/lib/db'
import { DEFINITIONS, VERSION_DEFINITIONS, flux, revenusDepenses } from '@/lib/ledger/definitions'
import { budgets, dettes, historiqueValeurNette, operationsEntre, reconciliation, revenusAttendus, valeurAu, type OpA } from '@/lib/analyses'
import { abonnements, resume } from '@/lib/abonnements'
import { soldes, TYPES_AVOIR } from '@/lib/ensemble'
import { echeancesDocuments, facturesImpayees } from '@/lib/aujourdhui/sources-documents'
import { evaluer } from '@/lib/aujourdhui/moteur'
import { aujourdhuiLocal, moisPlus } from '@/lib/aujourdhui/dates'
import { tresorerie } from '@/lib/tresorerie'
import { construireBase } from '@/lib/simulateur/base'
import { lancer, VERSION_MOTEUR } from '@/lib/simulateur/moteur'
import { leviersDuLien, preReglages, scenariosEnregistres } from '@/lib/simulateur/scenarios'
import { conseils as conseilsDe, fourchetteBudget, prochainTerme } from '@/lib/simulateur/lecture'

export type Contexte = { bd: BD; membre: string; aujourdhui?: string }
export type Resultat = { donnees: unknown; lignes?: number }
export type Outil = {
  name: string
  description: string
  inputSchema: { type: 'object'; properties: Record<string, unknown>; additionalProperties: false; required?: string[] }
  executer: (args: Record<string, unknown>, ctx: Contexte) => Resultat
}

export class ErreurArguments extends Error {}

const DATE = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'AAAA-MM-JJ' }
const jour = (ctx: Contexte) => ctx.aujourdhui ?? aujourdhuiLocal()

function texte(v: unknown, nom: string): string | undefined {
  if (v == null || v === '') return undefined
  if (typeof v !== 'string') throw new ErreurArguments(`« ${nom} » doit être un texte.`)
  return v.trim()
}
function date(v: unknown, nom: string): string | undefined {
  const t = texte(v, nom)
  if (t && (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(Date.parse(`${t}T12:00:00Z`)))) throw new ErreurArguments(`« ${nom} » doit être une date AAAA-MM-JJ.`)
  return t
}
function nombre(v: unknown, nom: string): number | undefined {
  if (v == null || v === '') return undefined
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) throw new ErreurArguments(`« ${nom} » doit être un nombre.`)
  return n
}
function un<T extends string>(v: unknown, nom: string, permis: readonly T[], defaut: T): T {
  const t = texte(v, nom)
  if (!t) return defaut
  if (!permis.includes(t as T)) throw new ErreurArguments(`« ${nom} » doit être ${permis.join(', ')}.`)
  return t as T
}

/** Période par défaut : les 12 derniers mois complets jusqu'à aujourd'hui. */
function periode(args: Record<string, unknown>, ctx: Contexte) {
  const au = date(args.au, 'au') ?? jour(ctx)
  const du = date(args.du, 'du') ?? `${moisPlus(au.slice(0, 7), -12)}-01`
  if (du > au) throw new ErreurArguments('« du » doit précéder « au ».')
  return { du, au }
}

const contient = (a: string | null | undefined, b: string) => !!a && a.toLowerCase().includes(b.toLowerCase())

function filtrer(ops: OpA[], args: Record<string, unknown>): OpA[] {
  const compte = texte(args.compte, 'compte')
  const categorie = texte(args.categorie, 'categorie')
  const marchand = texte(args.marchand, 'marchand')
  const bien = texte(args.bien, 'bien')
  const nature = texte(args.nature, 'nature')
  const q = texte(args.texte, 'texte')
  const min = nombre(args.montant_min, 'montant_min')
  const max = nombre(args.montant_max, 'montant_max')
  return ops.filter(
    (o) =>
      (!compte || o.compteId === compte || contient(o.compteNom, compte)) &&
      (!categorie || o.categorieId === categorie || contient(o.categorieNom, categorie)) &&
      (!marchand || o.marchandId === marchand || contient(o.marchandNom, marchand)) &&
      (!bien || o.bien === bien) &&
      (!nature || (nature === 'aucune' ? !o.nature : o.nature === nature)) &&
      (!q || contient(o.description, q) || contient(o.marchandNom, q)) &&
      (min == null || Math.abs(o.montantCents) >= Math.round(min * 100)) &&
      (max == null || Math.abs(o.montantCents) <= Math.round(max * 100)),
  )
}

const FILTRES = {
  du: { ...DATE, description: 'Début (AAAA-MM-JJ). Par défaut : il y a 12 mois.' },
  au: { ...DATE, description: 'Fin (AAAA-MM-JJ). Par défaut : aujourd’hui.' },
  compte: { type: 'string', description: 'Identifiant ou partie du nom du compte.' },
  categorie: { type: 'string', description: 'Identifiant ou partie du nom de la catégorie.' },
  marchand: { type: 'string', description: 'Identifiant ou partie du nom du marchand.' },
  bien: { type: 'string', description: 'Bien : duplex ou chalet.' },
  nature: { type: 'string', enum: ['depense', 'revenu', 'transfert', 'remboursement', 'capital', 'interets', 'epargne', 'aucune'] },
  texte: { type: 'string', description: 'Texte cherché dans la description (masquée) ou le marchand.' },
  montant_min: { type: 'number', description: 'Montant absolu minimum, en dollars.' },
  montant_max: { type: 'number', description: 'Montant absolu maximum, en dollars.' },
}

const vide = { type: 'object', properties: {}, additionalProperties: false } as const

export const OUTILS: Outil[] = [
  {
    name: 'qui_suis_je',
    description: 'Dit quel membre de la famille Boussole reconnaît pour cette connexion.',
    inputSchema: vide,
    executer: (_a, ctx) => ({ donnees: { membre: ctx.membre, aujourdhui: jour(ctx), lectureSeule: true } }),
  },
  {
    name: 'definitions',
    description: 'Les règles comptables de Boussole (revenu, dépense, transfert, flux, résultat…), versionnées. À lire avant d’interpréter un total.',
    inputSchema: vide,
    executer: () => ({ donnees: { version: VERSION_DEFINITIONS, definitions: DEFINITIONS } }),
  },
  {
    name: 'chercher_operations',
    description: 'Opérations actives filtrées (période, compte, catégorie, marchand, bien, nature, texte, montant), 500 au plus, les plus récentes d’abord. Descriptions masquées (numéros de compte retirés). Montants en cents, négatif = sortie du compte.',
    inputSchema: { type: 'object', properties: { ...FILTRES, limite: { type: 'integer', minimum: 1, maximum: 500, description: 'Par défaut 200.' } }, additionalProperties: false },
    executer: (args, ctx) => {
      const { du, au } = periode(args, ctx)
      const limite = Math.min(500, Math.max(1, Math.round(nombre(args.limite, 'limite') ?? 200)))
      const ops = filtrer(operationsEntre(ctx.bd, du, au), args).sort((a, b) => b.dateOperation.localeCompare(a.dateOperation) || a.id.localeCompare(b.id))
      const rendues = ops.slice(0, limite).map((o) => ({
        date: o.dateOperation,
        montantCents: o.montantCents,
        compte: o.compteNom,
        nature: o.nature,
        categorie: o.categorieNom,
        marchand: o.marchandNom,
        bien: o.bien,
        description: o.description,
      }))
      return { donnees: { du, au, trouvees: ops.length, rendues: rendues.length, operations: rendues }, lignes: rendues.length }
    },
  },
  {
    name: 'totaux',
    description: 'Sommes groupées par mois, catégorie, marchand, bien ou compte, selon la convention : « resultat » (revenus, dépenses, résultat ; transferts et capital exclus) ou « flux » (mouvements des chèques, cartes et marge). Mêmes filtres que chercher_operations. Montants en cents.',
    inputSchema: {
      type: 'object',
      properties: {
        ...FILTRES,
        grouper: { type: 'string', enum: ['mois', 'categorie', 'marchand', 'bien', 'compte'], description: 'Par défaut : mois.' },
        convention: { type: 'string', enum: ['resultat', 'flux'], description: 'Par défaut : resultat.' },
      },
      additionalProperties: false,
    },
    executer: (args, ctx) => {
      const { du, au } = periode(args, ctx)
      const grouper = un(args.grouper, 'grouper', ['mois', 'categorie', 'marchand', 'bien', 'compte'] as const, 'mois')
      const convention = un(args.convention, 'convention', ['resultat', 'flux'] as const, 'resultat')
      const cle = (o: OpA) =>
        grouper === 'mois' ? o.dateOperation.slice(0, 7) : grouper === 'categorie' ? o.categorieNom : grouper === 'marchand' ? o.marchandNom : grouper === 'bien' ? o.bien : o.compteNom
      const groupes = new Map<string, OpA[]>()
      const ops = filtrer(operationsEntre(ctx.bd, du, au), args)
      for (const o of ops) {
        const k = cle(o) ?? '(aucun)'
        groupes.set(k, [...(groupes.get(k) ?? []), o])
      }
      const lignes = [...groupes].map(([groupe, g]) =>
        convention === 'flux' ? { groupe, fluxCents: flux(g), operations: g.length } : { groupe, ...enCents(revenusDepenses(g)), operations: g.length },
      )
      lignes.sort((a, b) => (grouper === 'mois' ? a.groupe.localeCompare(b.groupe) : poids(b) - poids(a)))
      const total = convention === 'flux' ? { fluxCents: flux(ops) } : enCents(revenusDepenses(ops))
      return { donnees: { du, au, convention, grouper, total, lignes }, lignes: lignes.length }
    },
  },
  {
    name: 'budgets',
    description: 'Les budgets et leur suivi, comme l’écran Analyses › Budget (montants en cents).',
    inputSchema: vide,
    executer: (_a, ctx) => ({ donnees: budgets(ctx.bd, jour(ctx)) }),
  },
  {
    name: 'abonnements',
    description: 'Les abonnements détectés, leur coût par mois et leur statut, comme l’écran Transactions › Abonnements (cents).',
    inputSchema: vide,
    executer: (_a, ctx) => {
      const liste = abonnements(ctx.bd)
      return { donnees: { resume: resume(liste), abonnements: liste }, lignes: liste.length }
    },
  },
  {
    name: 'factures',
    description: 'Échéances des documents (factures, taxes, polices, travaux) et factures impayées (cents).',
    inputSchema: vide,
    executer: (_a, ctx) => {
      const echeances = echeancesDocuments(ctx.bd, jour(ctx))
      const impayees = facturesImpayees(ctx.bd, jour(ctx))
      return { donnees: { echeances, impayees }, lignes: echeances.length + impayees.length }
    },
  },
  {
    name: 'revenus_attendus',
    description: 'Les revenus réguliers attendus (paies, loyer…) et ceux qui sont en retard, comme l’écran Analyses › Revenus (cents).',
    inputSchema: vide,
    executer: (_a, ctx) => ({ donnees: revenusAttendus(ctx.bd, jour(ctx)) }),
  },
  {
    name: 'valeur_nette',
    description: 'Le bilan à une date (comptes, placements, dettes, immobilier, valeur nette), ou sans date l’historique mensuel. Cents.',
    inputSchema: { type: 'object', properties: { date: { ...DATE, description: 'Date du bilan. Sans date : l’historique.' } }, additionalProperties: false },
    executer: (args, ctx) => {
      const d = date(args.date, 'date')
      return { donnees: d ? valeurAu(ctx.bd, d) : historiqueValeurNette(ctx.bd, jour(ctx)) }
    },
  },
  {
    name: 'dettes',
    description: 'Chaque dette (solde, taux, paiement, fin de terme), les intérêts, les marges et les recommandations de remboursement. Cents.',
    inputSchema: vide,
    executer: (_a, ctx) => ({ donnees: dettes(ctx.bd, jour(ctx)) }),
  },
  {
    name: 'placements',
    description: 'Le dernier solde connu de chaque compte d’avoir (chèques, CELI, REER, REEE, CRI, courtage, rente). Cents.',
    inputSchema: vide,
    executer: (_a, ctx) => {
      const l = soldes(ctx.bd).filter((x) => (TYPES_AVOIR as readonly string[]).includes(x.type))
      return { donnees: l.map(({ derniers4: _d, ...x }) => x), lignes: l.length }
    },
  },
  {
    name: 'reconciliation',
    description: 'La variation de la valeur nette expliquée par le résultat, les variations de valeur et l’écart inexpliqué. Cents.',
    inputSchema: vide,
    executer: (_a, ctx) => ({ donnees: reconciliation(ctx.bd, jour(ctx)) }),
  },
  {
    name: 'tresorerie_90j',
    description: 'La prévision de trésorerie des prochains jours (90 par défaut) : entrées et sorties prévues, semaine par semaine, et le point bas de la marge. Cents.',
    inputSchema: { type: 'object', properties: { jours: { type: 'integer', minimum: 7, maximum: 180, description: 'Par défaut 90.' } }, additionalProperties: false },
    executer: (args, ctx) => {
      const j = Math.min(180, Math.max(7, Math.round(nombre(args.jours, 'jours') ?? 90)))
      const t = tresorerie(ctx.bd, j, jour(ctx))
      return { donnees: t, lignes: t?.prevus.length ?? 0 }
    },
  },
  {
    name: 'simuler',
    description:
      'Le moteur du simulateur (dettes, retraite, chalet), sur un scénario de départ et des leviers changés pour cette question. Ne modifie rien et n’enregistre rien. ' +
      'Montants en DOLLARS (pas en cents), par an sauf « budgetAn1 » et « fourchetteBudget » (par mois). Sans argument : liste les scénarios et les leviers disponibles. ' +
      'Avec « conseils »: true, ajoute l’aide à la décision (âges de la PSV et du RRQ, retraite, chalet, surplus, boni) : options chiffrées en dollars d’aujourd’hui, option recommandée et pourquoi.',
    inputSchema: {
      type: 'object',
      properties: {
        scenario: { type: 'string', description: 'Identifiant ou nom : mesures (par défaut), rien, chalet-vendu, retraite-60, ou un scénario enregistré.' },
        leviers: { type: 'object', description: 'Leviers à changer, par exemple { "tauxTeu": 4.1, "varEcart": 1, "hPsvAge": 70, "chaletVendu": true, "venteAn": 2028, "sansBoni": true }.', additionalProperties: true },
        conseils: { type: 'boolean', description: 'Ajouter les conseils (aide à la décision) pour ces leviers.' },
      },
      additionalProperties: false,
    },
    executer: (args, ctx) => {
      const b = construireBase(ctx.bd, jour(ctx))
      if (!b) return { donnees: { message: 'Pas encore assez de relevés pour simuler.' } }
      const tous = [...preReglages(b), ...scenariosEnregistres(ctx.bd)]
      const nom = texte(args.scenario, 'scenario')
      if (!nom && args.leviers == null && args.conseils == null)
        return {
          donnees: {
            version: VERSION_MOTEUR,
            scenarios: tous.map((x) => ({ id: x.id, nom: x.nom })),
            leviers: Object.fromEntries(Object.entries(tous[0].p).filter(([k]) => k !== 'cibles' && k !== 'pretsParMarge')),
            manques: b.manques,
          },
        }
      const depart = nom ? tous.find((x) => x.id === nom || x.nom.toLowerCase() === nom.toLowerCase()) : tous[0]
      if (!depart) throw new ErreurArguments(`Scénario inconnu : ${nom}. Connus : ${tous.map((x) => x.id).join(', ')}.`)
      const l = args.leviers
      if (l != null && (typeof l !== 'object' || Array.isArray(l))) throw new ErreurArguments('« leviers » doit être un objet.')
      const changes = Object.fromEntries(Object.entries((l ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v)]))
      const inconnus = Object.keys(changes).filter((k) => !(k in depart.p) && k !== 'sansBoni')
      if (args.conseils != null && typeof args.conseils !== 'boolean') throw new ErreurArguments('« conseils » doit être true ou false.')
      if (inconnus.length) throw new ErreurArguments(`Leviers inconnus : ${inconnus.join(', ')}.`)
      const p = leviersDuLien(depart.p, changes)
      if ('sansBoni' in changes) p.sansBoni = changes.sansBoni === 'true' || changes.sansBoni === '1'
      const { S, k } = lancer(b.base, p)
      const r = (x: number) => Math.round(x)
      return {
        donnees: {
          scenario: depart.nom,
          leviersChanges: Object.fromEntries(Object.keys(changes).map((x) => [x, (p as unknown as Record<string, unknown>)[x]])),
          chiffresCles: k,
          fourchetteBudget: (() => {
            const f = fourchetteBudget(b.base, p)
            return { bas: r(f.bas), haut: r(f.haut), causes: f.causes.map((c) => ({ libelle: c.libelle, effet: r(c.effet) })) }
          })(),
          prochainTerme: prochainTerme(b.base),
          ...(args.conseils === true ? { conseils: conseilsDe(b.base, p) } : {}),
          annees: S.years.map((y) => ({ an: y.an, revenus: r(y.revenus), vie: r(y.vie), paiementsDettes: r(y.dette), interets: r(y.interets), ecart: r(y.ecart), totalDettes: r(y.totalDettes), valeurNette: r(y.valeurNette), evenements: y.ev })),
          manques: b.manques,
        },
        lignes: S.years.length,
      }
    },
  },
  {
    name: 'aujourd_hui',
    description: 'Les éléments d’Aujourd’hui (au plus 5), ceux juste en dessous, et pour chacun son « pourquoi » et son calcul. Ne marque rien comme vu.',
    inputSchema: vide,
    executer: (_a, ctx) => {
      const j = evaluer(ctx.bd, jour(ctx))
      const el = (e: (typeof j.affiches)[number]) => ({
        titre: e.c.titre,
        texte: e.texte,
        pourquoi: e.c.pourquoi,
        calcul: e.calcul,
        genre: e.c.genre,
        detecteur: e.c.detecteur,
        date: e.c.date ?? null,
        score: Math.round(e.note.score * 100) / 100,
        lien: e.c.actions[0]?.href ?? null,
      })
      return {
        donnees: { aujourdhui: j.aujourdhui, affiches: j.affiches.map(el), horsDesCinq: j.horsDesCinq.map(el), sousLeSeuil: j.sousLeSeuil.slice(0, 5).map(el), erreurs: j.erreurs },
        lignes: j.affiches.length,
      }
    },
  },
]

function enCents(r: { revenus: number; depenses: number; resultat: number }) {
  return { revenusCents: r.revenus, depensesCents: r.depenses, resultatCents: r.resultat }
}
function poids(l: { fluxCents?: number; revenusCents?: number; depensesCents?: number }) {
  return Math.abs(l.fluxCents ?? 0) + Math.abs(l.revenusCents ?? 0) + Math.abs(l.depensesCents ?? 0)
}

export const outil = (nom: string) => OUTILS.find((o) => o.name === nom)
