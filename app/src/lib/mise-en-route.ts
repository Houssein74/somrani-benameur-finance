// La mise en route guidée (revue B4) : six étapes où l'app propose et la famille confirme. Chaque étape s'enregistre
// seule ; elle est faite quand elle a été confirmée une fois et que rien de ce qu'elle porte ne manque.
// Ici aussi : les libellés en clair de chaque hypothèse et leur valeur mise en forme, partagés par la mise en route,
// « Ce que la projection suppose » et l'aperçu du pré-remplissage (jamais de nom interne à l'écran).
import { eq } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'
import { creer, modifier, type Qui } from './journal'
import { dateCourte, MOIS_LONGS, montant, nomMoisAnnee } from './format'
import { HYPOTHESES_VIDES, ROLES, type BaseConstruite, type DetteSource, type Hypotheses, type Manque, type Role, type RoleDette } from './simulateur/base'
import { LIBELLES_HYPOTHESES } from './simulateur/hypotheses-io'

export const ETAPES = [
  { cle: 'vous-deux', titre: 'Vous deux', question: 'Vos prénoms, vos naissances et le moment où vous pensez prendre votre retraite.' },
  { cle: 'paies', titre: 'Vos paies', question: 'Ce que l’app a trouvé dans vos dépôts : à qui va chaque source, et les chiffres qu’elle en retient.' },
  { cle: 'rentes', titre: 'Vos rentes', question: 'Vos régimes de retraite et vos rentes publiques. Les règles connues sont déjà remplies.' },
  { cle: 'dettes', titre: 'Vos dettes', question: 'Le taux, le paiement et le terme de chaque dette.' },
  { cle: 'etudes', titre: 'Vos enfants et leurs études', question: 'Qui étudie, à partir de quand, pendant combien d’années, et ce que ça coûte.' },
  { cle: 'a-venir', titre: 'Ce qui s’en vient', question: 'Le boni, les dépôts exceptionnels attendus et un grand achat.' },
] as const
export type CleEtape = (typeof ETAPES)[number]['cle']
export const lienEtape = (cle: CleEtape) => `/reglages/mise-en-route/${cle}`
export const estEtape = (x: unknown): x is CleEtape => ETAPES.some((e) => e.cle === x)

const CLE = 'mise-en-route'
type Etat = { confirmees: Partial<Record<CleEtape, string>> }

export function lireMiseEnRoute(t: BD): Etat {
  const v = t.select().from(s.parametre).where(eq(s.parametre.cle, CLE)).get()?.valeur as Partial<Etat> | undefined
  return { confirmees: { ...(v?.confirmees ?? {}) } }
}

/** Note qu'une étape a été confirmée (au journal) ; une étape déjà confirmée ne change pas. */
export function confirmerEtape(t: BD, cle: CleEtape, qui: Qui, jour = new Date().toISOString().slice(0, 10)): boolean {
  const avant = lireMiseEnRoute(t)
  if (avant.confirmees[cle]) return false
  const valeur: Etat = { confirmees: { ...avant.confirmees, [cle]: jour } }
  const titre = ETAPES.find((e) => e.cle === cle)!.titre
  if (t.select().from(s.parametre).where(eq(s.parametre.cle, CLE)).get()) modifier(t, 'parametre', CLE, { valeur }, qui, `Mise en route : « ${titre} » confirmée`)
  else creer(t, 'parametre', { cle: CLE, valeur }, qui, `Mise en route : « ${titre} » confirmée`)
  return true
}

/** L'étape qui règle un manque de la base du simulateur ; null : il se règle ailleurs (relevés, Réglages › Comptes, Biens). */
export function etapeDuManque(champ: string): CleEtape | null {
  if (champ === 'naissance' || champ === 'naissance-d') return 'vous-deux'
  if (champ === 'roles' || champ.startsWith('couverture-')) return 'paies'
  if (champ === 'rentes') return 'rentes'
  if (champ.startsWith('taux-') || champ.startsWith('paiement-') || champ === 'terme-chalet') return 'dettes'
  if (champ === 'etudes-cout') return 'etudes'
  return null
}

export type EtatEtape = { cle: CleEtape; titre: string; question: string; lien: string; confirmeeLe: string | null; manques: Manque[]; fait: boolean }

/** Où en est la mise en route : chaque étape, et combien sont faites. Les manques « couverture » (une source qui commence
 *  en cours d'année) informent sans bloquer. */
export function etatMiseEnRoute(t: BD, b: BaseConstruite | null): { etapes: EtatEtape[]; faites: number; total: number } {
  const { confirmees } = lireMiseEnRoute(t)
  const etapes = ETAPES.map((e) => {
    const manques = (b?.manques ?? []).filter((m) => etapeDuManque(m.champ) === e.cle)
    const bloquants = manques.filter((m) => !m.champ.startsWith('couverture-'))
    const confirmeeLe = confirmees[e.cle] ?? null
    return { cle: e.cle, titre: e.titre, question: e.question, lien: lienEtape(e.cle), confirmeeLe, manques, fait: Boolean(confirmeeLe) && bloquants.length === 0 }
  })
  return { etapes, faites: etapes.filter((e) => e.fait).length, total: etapes.length }
}

// ——— Libellés en clair ———

/** Ce que chaque rôle de revenu veut dire, avec les prénoms. */
export function libelleRole(r: Role, h: Pick<Hypotheses, 'h' | 'd'>): string {
  const L: Record<Role, string> = {
    bn: `Le salaire de ${h.h.nom}`,
    mcgill: `Un autre travail de ${h.h.nom}`,
    hec: `Le salaire de ${h.d.nom}`,
    chalet: 'La location du chalet',
    loyer: 'Le loyer du duplex',
    alloc: 'Les allocations familiales',
    impot: 'Des remboursements d’impôt',
    autres: 'Un autre revenu',
    ignorer: 'Exceptionnel : ne pas compter',
  }
  return L[r] ?? ROLES[r]
}

export const LIBELLES_DETTE: Record<RoleDette, string> = {
  duplex: 'L’hypothèque de la maison (duplex)',
  chalet: 'L’hypothèque du chalet',
  marge: 'La marge de crédit',
  courtage: 'Un emprunt sur un compte de placement',
  pret: 'Un prêt (auto, rénovation…)',
  ignorer: 'Ne pas compter',
}

type Format = 'texte' | 'mois' | 'dollarsAn' | 'dollars' | 'pct' | 'ans' | 'annee' | 'nombre' | 'moisNom' | 'courbe' | 'rsu' | 'etudes' | 'achat' | 'roles' | 'rolesDettes' | 'motifs'
type Champ = { libelle: (h: Hypotheses) => string; etape: CleEtape | null; format: Format; source?: string }

const A10 = LIBELLES_HYPOTHESES as Record<string, { libelle: string; source: string; unite: string; defaut: number | null }>
// Les libellés du moteur nomment parfois la personne 2 : on y met le prénom enregistré.
const a10 = (cle: string, etape: CleEtape, format: Format = 'pct'): Champ => ({ libelle: (h) => A10[cle].libelle.replace(/de la personne 2/g, `de ${h.d.nom}`), etape, format, source: A10[cle].source })

/** Chaque hypothèse, par son chemin dans le JSON enregistré : libellé, étape où elle se modifie, mise en forme. */
export const CHAMPS: Record<string, Champ> = {
  'h.nom': { libelle: () => 'Prénom de la première personne', etape: 'vous-deux', format: 'texte' },
  'h.naissance': { libelle: (h) => `Naissance de ${h.h.nom}`, etape: 'vous-deux', format: 'mois' },
  'h.retraiteAge': { libelle: (h) => `Âge de retraite visé par ${h.h.nom}`, etape: 'vous-deux', format: 'ans' },
  'h.serviceA65': { libelle: (h) => `Années de participation de ${h.h.nom} à son régime, à 65 ans`, etape: 'rentes', format: 'nombre', source: 'Relevé annuel du régime de retraite de l’employeur.' },
  'h.membre': { libelle: () => 'Membre de l’app de la première personne', etape: null, format: 'texte' },
  'd.nom': { libelle: () => 'Prénom de la deuxième personne', etape: 'vous-deux', format: 'texte' },
  'd.naissance': { libelle: (h) => `Naissance de ${h.d.nom}`, etape: 'vous-deux', format: 'mois' },
  'd.membre': { libelle: () => 'Membre de l’app de la deuxième personne', etape: null, format: 'texte' },
  'rentes.dDep': { libelle: (h) => `Année où ${h.d.nom} prend sa retraite`, etape: 'vous-deux', format: 'annee' },
  'rentes.d65': { libelle: (h) => `Année des 65 ans de ${h.d.nom}`, etape: 'vous-deux', format: 'annee' },
  'rentes.bn65': { libelle: (h) => `Rente de ${h.h.nom} à 65 ans (régime de l’employeur)`, etape: 'rentes', format: 'dollarsAn', source: 'Relevé annuel du régime : « rente estimée à 65 ans ».' },
  'rentes.cotRegH': { libelle: (h) => `Cotisation REER retenue sur la paie de ${h.h.nom}`, etape: 'rentes', format: 'dollarsAn', source: 'Talon de paie ou relevé du régime d’actions : cotisation par paie × nombre de paies, plus la part de l’employeur.' },
  'rentes.autreH': { libelle: (h) => `Autre rente de ${h.h.nom} dès 65 ans (ancien employeur)`, etape: 'rentes', format: 'dollarsAn', source: 'Relevé de cet autre régime (par exemple le RRUM) : « rente payable à 65 ans ».' },
  'rentes.hRed': a10('rentes.hRed', 'rentes'),
  'rentes.rrqH': { libelle: (h) => `Rente du Québec (RRQ) de ${h.h.nom} à 65 ans`, etape: 'rentes', format: 'dollarsAn', source: 'Retraite Québec, Mon dossier : relevé de participation.' },
  'rentes.psvH': { libelle: (h) => `Pension de la Sécurité de la vieillesse de ${h.h.nom}`, etape: 'rentes', format: 'dollarsAn', source: 'Service Canada, Mon dossier.' },
  'rentes.dRrq': { libelle: (h) => `Rente du Québec (RRQ) de ${h.d.nom} à 65 ans`, etape: 'rentes', format: 'dollarsAn', source: 'Retraite Québec, Mon dossier : relevé de participation.' },
  'rentes.dPsv': { libelle: (h) => `Pension de la Sécurité de la vieillesse de ${h.d.nom}`, etape: 'rentes', format: 'dollarsAn', source: 'Service Canada, Mon dossier.' },
  'rentes.hecPre': { libelle: (h) => `Rente de ${h.d.nom} avant 65 ans, selon l’année de départ`, etape: 'rentes', format: 'courbe', source: 'Relevé de rente de son régime (RRUM).' },
  'rentes.hecPost': { libelle: (h) => `Rente de ${h.d.nom} dès 65 ans, selon l’année de départ`, etape: 'rentes', format: 'courbe', source: 'Relevé de rente de son régime (RRUM).' },
  'regimes.bnIndex': a10('regimes.bnIndex', 'rentes'),
  'regimes.bnReductionConjoint': a10('regimes.bnReductionConjoint', 'rentes'),
  'regimes.rrumAvant2025': a10('regimes.rrumAvant2025', 'rentes'),
  'regimes.rrumDepuis2025': a10('regimes.rrumDepuis2025', 'rentes'),
  'regimes.rrumPartAvant2025': a10('regimes.rrumPartAvant2025', 'rentes'),
  'fiscal.impotRetraite': a10('fiscal.impotRetraite', 'rentes'),
  'fiscal.gainPart': a10('fiscal.gainPart', 'a-venir'),
  'fiscal.gainTaux': a10('fiscal.gainTaux', 'a-venir'),
  'horizon.finAge': a10('horizon.finAge', 'a-venir', 'ans'),
  'horizon.esperanceVie': a10('horizon.esperanceVie', 'a-venir', 'ans'),
  roles: { libelle: () => 'À qui va chaque source de revenu', etape: 'paies', format: 'roles' },
  rolesParMotif: { libelle: () => 'Rôles reconnus d’après le texte du dépôt', etape: 'paies', format: 'motifs' },
  rolesDettes: { libelle: () => 'Ce que représente chaque dette', etape: 'dettes', format: 'rolesDettes' },
  courtageTaux: { libelle: () => 'Taux d’un emprunt sur un compte de placement sans taux connu', etape: 'dettes', format: 'pct' },
  etudes: { libelle: () => 'Études des enfants', etape: 'etudes', format: 'etudes' },
  allocFin: { libelle: () => 'Dernier mois des allocations familiales', etape: 'etudes', format: 'mois' },
  reeeFinAn: { libelle: () => 'Dernière année de cotisation au REEE', etape: 'etudes', format: 'annee' },
  moisBoni: { libelle: (h) => `Mois du boni de ${h.h.nom}`, etape: 'a-venir', format: 'moisNom' },
  rsu: { libelle: () => 'Dépôts exceptionnels attendus (unités d’actions, net)', etape: 'a-venir', format: 'rsu' },
  achat: { libelle: () => 'Grand achat prévu', etape: 'a-venir', format: 'achat' },
  chaletCout: { libelle: () => 'Coût fiscal du chalet (achat et rénovations), pour l’impôt à la vente', etape: 'a-venir', format: 'dollars' },
  anFin: { libelle: () => 'Les graphiques vont jusqu’en', etape: 'a-venir', format: 'annee' },
}

const nb = (n: number) => n.toLocaleString('fr-CA', { maximumFractionDigits: 2 })
const dollars = (d: number) => montant(Math.round(d * 100))

/** Une valeur d'hypothèse mise en forme pour l'écran ; « — » quand elle est vide. */
export function valeurLisible(chemin: string, v: unknown, h: Hypotheses = HYPOTHESES_VIDES): string {
  const f = CHAMPS[chemin]?.format ?? 'texte'
  if (v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v as object).length)) return f === 'achat' ? 'aucun' : '—'
  switch (f) {
    case 'mois': return /^\d{4}-\d{2}$/.test(String(v)) ? nomMoisAnnee(String(v)) : String(v)
    case 'moisNom': return MOIS_LONGS[Number(v) - 1] ?? String(v)
    case 'dollarsAn': return Number(v) ? `${dollars(Number(v))} par an` : '—'
    case 'dollars': return dollars(Number(v))
    case 'pct': return `${nb(Number(v))} %`
    case 'ans': return `${nb(Number(v))} ans`
    case 'annee': return Number(v) ? String(v) : '—'
    case 'nombre': return nb(Number(v))
    case 'courbe': return (v as [number, number][]).map(([a, m]) => `départ en ${a} : ${dollars(m)} par an`).join(' ; ')
    case 'rsu': return (v as Hypotheses['rsu']).map((r) => `${nomMoisAnnee(r.mois)} : ${dollars(r.net)}`).join(' ; ')
    case 'etudes': return (v as Hypotheses['etudes']).map((e) => `${e.nom}, dès septembre ${e.debut}, ${e.annees} an${e.annees > 1 ? 's' : ''}${e.coutAn != null ? `, ${dollars(e.coutAn)} par an` : ', coût d’après vos relevés'}`).join(' ; ')
    case 'achat': { const a = v as NonNullable<Hypotheses['achat']>; return `${dollars(a.montant)} en ${a.an}` }
    case 'roles': return Object.values(v as Record<string, Role>).map((r) => libelleRole(r, h)).join(' ; ')
    case 'rolesDettes': return Object.values(v as Record<string, RoleDette>).map((r) => LIBELLES_DETTE[r] ?? r).join(' ; ')
    case 'motifs': return (v as Hypotheses['rolesParMotif']).map((m) => `« ${m.motif} » : ${libelleRole(m.role, h)}`).join(' ; ')
    default: return String(v)
  }
}

/** Le libellé d'un chemin ; un chemin inconnu garde un libellé générique, jamais son nom interne. */
export function libelleChamp(chemin: string, h: Hypotheses = HYPOTHESES_VIDES): string {
  return CHAMPS[chemin]?.libelle(h) ?? 'Autre réglage de la projection'
}

const lire = (h: unknown, chemin: string) => chemin.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), h)

/** Les différences lisibles entre deux jeux d'hypothèses, champ par champ (pour l'aperçu d'un lien). */
export function differences(avant: Hypotheses, apres: Hypotheses, exclure: string[] = []): { nom: string; avant: string; apres: string }[] {
  const res: { nom: string; avant: string; apres: string }[] = []
  for (const chemin of Object.keys(CHAMPS)) {
    if (CHAMPS[chemin].etape == null || exclure.includes(chemin)) continue
    const a = lire(avant, chemin)
    const b = lire(apres, chemin)
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue
    res.push({ nom: libelleChamp(chemin, apres), avant: valeurLisible(chemin, a, avant), apres: valeurLisible(chemin, b, apres) })
  }
  return res
}

// ——— Ce que la projection suppose ———

export type LigneSupposee = { cle: string; libelle: string; valeur: string; source: string; etape: CleEtape | null; aConfirmer?: boolean }

const DEFAUTS_VIDES = (chemin: string) => lire(HYPOTHESES_VIDES, chemin)

/** Toutes les hypothèses en lecture, regroupées par étape, chacune avec sa valeur et sa source. */
export function lignesSupposees(b: BaseConstruite): { etape: (typeof ETAPES)[number]; lignes: LigneSupposee[] }[] {
  const h = b.hypotheses
  const lignes: LigneSupposee[] = []
  const vosReponses = 'Vos réponses (mise en route).'
  const ajouter = (chemin: string, o: Partial<LigneSupposee> = {}) => {
    const c = CHAMPS[chemin]
    const v = lire(h, chemin)
    const parDefaut = JSON.stringify(v ?? null) === JSON.stringify(DEFAUTS_VIDES(chemin) ?? null)
    lignes.push({ cle: chemin, libelle: c.libelle(h), valeur: valeurLisible(chemin, v, h), source: c.source && (parDefaut || A10[chemin]) ? c.source : parDefaut ? 'Valeur par défaut.' : vosReponses, etape: c.etape, ...o })
  }
  ajouter('h.naissance')
  lignes.push({ cle: 'h.retraiteAge', libelle: libelleChamp('h.retraiteAge', h), valeur: `${h.h.retraiteAge ?? 65} ans`, source: h.h.retraiteAge ? vosReponses : 'Par défaut, 65 ans ; le simulateur le fait varier.', etape: 'vous-deux' })
  ajouter('d.naissance')
  ajouter('rentes.dDep', h.rentes.dDep ? {} : { valeur: `dans 10 ans (${b.params.dDep})`, source: 'Par défaut ; à confirmer.' })
  // Ce que les relevés disent des revenus : chaque source et son rôle.
  for (const x of b.sources.filter((y) => y.total > 0)) {
    const r = x.rythme ?? x.regulier
    lignes.push({ cle: `source-${x.cle}`, libelle: `${x.nom} : ${libelleRole(x.role, h).toLowerCase()}`, valeur: `${montant(r)} par an${x.joursPaie && x.paieHabituelle && ['bn', 'hec', 'mcgill'].includes(x.role) ? `, ${x.joursPaie} paies de ${montant(x.paieHabituelle)}` : ''}`, source: x.choisi ? 'Vos relevés, 12 mois ; rôle confirmé par vous.' : 'Vos relevés, 12 mois ; rôle proposé par l’app.', etape: 'paies', aConfirmer: !x.choisi })
  }
  ajouter('h.serviceA65')
  ajouter('rentes.bn65')
  if (h.rentes.autreH) ajouter('rentes.autreH')
  if (h.rentes.cotRegH) ajouter('rentes.cotRegH')
  ajouter('rentes.hRed')
  ajouter('regimes.bnIndex')
  ajouter('regimes.bnReductionConjoint')
  ajouter('rentes.hecPre')
  ajouter('rentes.hecPost')
  ajouter('regimes.rrumAvant2025')
  ajouter('regimes.rrumDepuis2025')
  ajouter('regimes.rrumPartAvant2025', h.regimes.rrumPartAvant2025 == null ? { valeur: 'inconnue : 1,75 % d’indexation retenu', aConfirmer: true } : {})
  ajouter('rentes.rrqH')
  ajouter('rentes.psvH')
  ajouter('rentes.dRrq')
  ajouter('rentes.dPsv')
  lignes.push({ cle: 'ages-rentes', libelle: 'Âges de début de la RRQ et de la PSV', valeur: '65 ans', source: 'Par défaut ; la question « Quand commencer nos rentes ? » compare les âges.', etape: null })
  ajouter('fiscal.impotRetraite')
  for (const d of b.dettes.filter((x) => x.role !== 'ignorer')) lignes.push(ligneDette(d))
  if (b.dettes.some((d) => d.role === 'courtage')) ajouter('courtageTaux')
  for (const [i, e] of h.etudes.entries()) {
    const cout = b.base.etudes?.[i]?.coutAn ?? e.coutAn ?? 0
    lignes.push({ cle: `etude-${i}`, libelle: `Études de ${e.nom}`, valeur: `dès septembre ${e.debut}, ${e.annees} an${e.annees > 1 ? 's' : ''}, ${dollars(cout)} par an`, source: e.coutAn != null ? vosReponses : 'Coût d’après vos relevés (frais de scolarité des 12 derniers mois).', etape: 'etudes' })
  }
  if (!h.etudes.length) ajouter('etudes')
  ajouter('allocFin')
  ajouter('reeeFinAn')
  ajouter('moisBoni')
  ajouter('rsu')
  ajouter('achat')
  ajouter('chaletCout', h.chaletCout == null ? { valeur: dollars(b.params.chaletCout), source: 'Réglages › Comptes › Biens (coût fiscal), sinon la valeur du chalet.' } : {})
  ajouter('fiscal.gainPart')
  ajouter('fiscal.gainTaux')
  ajouter('horizon.finAge')
  ajouter('horizon.esperanceVie')
  ajouter('anFin')
  const groupes = ETAPES.map((etape) => ({ etape, lignes: lignes.filter((l) => l.etape === etape.cle || (l.etape == null && etape.cle === 'rentes')) }))
  return groupes.filter((g) => g.lignes.length)
}

function ligneDette(d: DetteSource): LigneSupposee {
  const terme = d.finTerme ? `fin du terme le ${dateCourte(d.finTerme)}` : d.typeTaux === 'variable' ? 'taux variable, sans terme' : d.type === 'hypotheque' || d.type === 'pret' ? 'terme inconnu' : ''
  const taux = d.taux != null ? `${nb(d.taux)} %` : 'taux inconnu'
  const paiement = d.paiement ? `${montant(d.paiement)} par mois` : ''
  return {
    cle: `dette-${d.compteId}`,
    libelle: `${d.nom} : ${LIBELLES_DETTE[d.role].charAt(0).toLowerCase()}${LIBELLES_DETTE[d.role].slice(1)}`,
    valeur: [taux, paiement, terme].filter(Boolean).join(', '),
    source: d.paiementVu ? 'Paiement vu sur vos relevés ; taux et terme : Réglages › Comptes.' : 'Réglages › Comptes.',
    etape: 'dettes',
    aConfirmer: d.taux == null,
  }
}

// ——— Les dettes : ce que l'étape « Vos dettes » change dans Réglages › Comptes ———

export type ChangementDette = { compteId: string; nom: string; changements: Partial<{ taux: number; typeTaux: 'fixe' | 'variable'; finTerme: string | null; paiementCents: number; frequence: 'mensuel' }> }

const JOUR = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const nombre = (v: string) => {
  const n = Number(v.replace(/[\s  $%]/g, '').replace(',', '.'))
  return v.trim() === '' || !Number.isFinite(n) ? null : n
}

/** Les conditions des dettes du formulaire, comparées à celles enregistrées ; seules les vraies différences sortent. */
export function dettesDuFormulaire(f: FormData, dettes: DetteSource[]): ChangementDette[] {
  const g = (k: string) => (f.has(k) ? String(f.get(k) ?? '').trim() : null)
  const res: ChangementDette[] = []
  for (const d of dettes) {
    const ch: ChangementDette['changements'] = {}
    const taux = g(`taux:${d.compteId}`)
    if (taux != null && taux !== '') {
      const n = nombre(taux)
      if (n == null || n < 0 || n >= 30) throw new Error(`Le taux de « ${d.nom} » est illisible.`)
      if (n !== d.taux) ch.taux = n
    }
    const typeTaux = g(`typeTaux:${d.compteId}`)
    if (typeTaux === 'fixe' || typeTaux === 'variable') if (typeTaux !== d.typeTaux) ch.typeTaux = typeTaux
    const terme = g(`terme:${d.compteId}`)
    if (terme === 'sans') {
      if (d.finTerme) ch.finTerme = null
      if ((ch.typeTaux ?? d.typeTaux) !== 'variable') ch.typeTaux = 'variable'
    } else if (terme === 'date') {
      const fin = g(`finTerme:${d.compteId}`) ?? ''
      if (!JOUR.test(fin)) throw new Error(`La fin du terme de « ${d.nom} » est incomplète : choisissez le jour, le mois et l’année.`)
      if (fin !== d.finTerme) ch.finTerme = fin
    }
    const paiement = g(`paiement:${d.compteId}`)
    if (paiement != null && paiement !== '') {
      const n = nombre(paiement)
      if (n == null || n <= 0 || n >= 100_000) throw new Error(`Le paiement de « ${d.nom} » est illisible.`)
      const cents = Math.round(n * 100)
      // Un paiement aux deux semaines s'affiche ramené au mois : à un cent près, rien n'a changé.
      if (Math.abs(cents - d.paiement) > 1) {
        ch.paiementCents = cents
        ch.frequence = 'mensuel'
      }
    }
    if (Object.keys(ch).length) res.push({ compteId: d.compteId, nom: d.nom, changements: ch })
  }
  return res
}

/** Pose les conditions changées sur chaque dette, au journal. */
export function appliquerChangementsDettes(t: BD, changements: ChangementDette[], qui: Qui): number {
  for (const c of changements) {
    const existe = t.select().from(s.dette).where(eq(s.dette.compteId, c.compteId)).get()
    if (existe) modifier(t, 'dette', c.compteId, c.changements, qui, `Mise en route : conditions de « ${c.nom} »`)
    else creer(t, 'dette', { compteId: c.compteId, ...c.changements }, qui, `Mise en route : conditions de « ${c.nom} »`)
  }
  return changements.length
}
