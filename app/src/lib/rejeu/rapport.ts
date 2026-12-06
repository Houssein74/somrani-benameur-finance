// Le rapport du rejeu : une page HTML autonome, lisible hors de l'app, qui reste sur l'ordinateur de la famille.
import type { DocRejeu, ResultatRejeu, Verdict } from './rejeu'

export type Extras = { genereLe: string; claude: { appels: number; depuisCache: number; coutMicro: number } | null; empreintePrecedente: string | null; classeurs: string | null }

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const $ = (c: number | null | undefined) => {
  if (c == null) return '—'
  const [e, d] = (Math.abs(c) / 100).toFixed(2).split('.')
  return `${c < 0 ? '−' : ''}${e.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${d} $`
}
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
const nomMois = (m: string) => `${MOIS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`

const VERDICT: Record<Verdict, [string, string]> = {
  balance: ['Balance au cent', 'ok'],
  ecart: ['Ne balance pas', 'ko'],
  non_controle: ['Non contrôlable', 'neutre'],
  reference: ['Gardé (référence)', 'neutre'],
  non_lu: ['Non lu', 'att'],
  echec: ['Lecture impossible', 'ko'],
  doublon: ['Fichier en double', 'neutre'],
}

const table = (entetes: string[], lignes: string[][], classes: string[] = []) =>
  `<div class="tbl"><table><thead><tr>${entetes.map((e, i) => `<th class="${classes[i] ?? ''}">${esc(e)}</th>`).join('')}</tr></thead><tbody>${lignes
    .map((l) => `<tr>${l.map((c, i) => `<td class="${classes[i] ?? ''}">${c}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`

const details = (titre: string, contenu: string, ouvert = false) => `<details${ouvert ? ' open' : ''}><summary>${titre}</summary>${contenu}</details>`

function ligneDoc(d: DocRejeu) {
  const [txt, cls] = VERDICT[d.verdict]
  const comptes = d.comptes
    .map((c) => `··${esc(c.derniers4 || '?')} ${esc(c.type)} : ${$(c.ouverture)} + ${$(c.operations)} = ${$(c.cloture)}${c.ecart ? ` <b class="ko">écart ${$(c.ecart)}</b>` : ''}`)
    .join('<br>')
  return [esc(d.fichier), `<span class="pastille ${cls}">${txt}</span>`, esc(d.lecteur ?? ''), esc(d.periode ?? d.dateReleve ?? ''), comptes || esc(d.resume ?? ''), esc(d.raison ?? '')]
}

export function rapportHtml(r: ResultatRejeu, x: Extras): string {
  const n = (v: Verdict) => r.documents.filter((d) => d.verdict === v).length
  const controles = n('balance') + n('ecart')
  const bloquants = r.documents.filter((d) => d.verdict === 'ecart' || d.verdict === 'echec')
  const ok = bloquants.length === 0 && r.numerosVisibles.length === 0
  const ruptures = r.comptes.flatMap((c) => c.ruptures.map((p) => ({ c, p })))
  const graves = ruptures.filter((x) => x.p.type !== 'trou_sans_mouvement')
  const idem = x.empreintePrecedente == null ? 'Premier rejeu : rien à comparer.' : x.empreintePrecedente === r.empreinte ? 'Identique au rejeu précédent.' : 'Différent du rejeu précédent (fichiers ajoutés ou lecteurs changés ?).'

  const tuiles = [
    ['Relevés qui balancent au cent', `${n('balance')} / ${controles}`, n('ecart') ? 'ko' : 'ok'],
    ['Lectures impossibles', String(n('echec')), n('echec') ? 'ko' : 'ok'],
    ['Gardés sans opérations', String(n('reference') + n('non_controle')), ''],
    ['Non lus', String(n('non_lu')), n('non_lu') ? 'att' : ''],
    ['Opérations publiées', String(r.operations), ''],
    ['Ruptures dans les chaînes de soldes', String(graves.length), graves.length ? 'att' : 'ok'],
    ['Virements appariés', String(r.virements.groupes), ''],
    ['Lecture par Claude, ce rejeu', x.claude ? `${(x.claude.coutMicro / 1e6).toFixed(2).replace('.', ',')} $ US` : 'sans clé', ''],
  ]

  const comptes = table(
    ['Compte', 'Type', 'Relevés', 'Couvert', 'Solde au début', 'Solde à la fin', 'Opérations', 'Écart inexpliqué'],
    r.comptes.map((c) => [
      esc(c.nom),
      esc(c.type),
      String(c.maillons.length),
      c.debut ? `<span class="nw">${c.debut} → ${c.fin}</span>` : '—',
      $(c.soldeDebut),
      $(c.soldeFin),
      $(c.sommeOperations),
      c.ecart == null ? '—' : c.ecart === 0 ? '<span class="ok">0</span>' : `<b class="ko">${$(c.ecart)}</b>`,
    ]),
    ['', '', 'n', '', 'n', 'n', 'n', 'n'],
  )

  const mois = table(
    ['Mois', 'Revenus', 'Dépenses', 'Épargne et capital', 'Virements sans partenaire', 'Non classé', 'Flux de trésorerie', 'Opérations'],
    r.mois.map((m) => [nomMois(m.mois), $(m.revenus), $(m.depenses), $(m.epargneCapital), $(m.transfertsSeuls), $(m.nonClasse), $(m.flux), String(m.operations)]),
    ['', 'n', 'n', 'n', 'n', 'n', 'n', 'n'],
  )
  const tot = (k: 'revenus' | 'depenses' | 'flux') => r.mois.reduce((t, m) => t + m[k], 0)

  const ops = (l: { date: string; compte: string; montant: number; description: string; categorie: string | null }[]) =>
    table(['Date', 'Compte', 'Montant', 'Description', 'Catégorie'], l.map((o) => [o.date, esc(o.compte), $(o.montant), esc(o.description), esc(o.categorie ?? '—')]), ['', '', 'n', '', ''])

  const cmp = r.comparaison
  const comparaison = !cmp
    ? `<p class="muted">${x.classeurs ? 'Aucune liste de transactions trouvée dans les classeurs.' : 'Pas de classeur fourni.'}</p>`
    : `<p>${cmp.appariees} des ${cmp.lignes} lignes du classeur ont trouvé leur opération dans Boussole (même montant au cent, 3 jours d’écart au plus). Comptes comparés : ${esc(cmp.comptes.join(', '))}. Comme dans le classeur, un paiement d’hypothèque y compte entier. Ni l’un ni l’autre n’a raison d’office : chaque ligne se tranche ensemble.</p>
${table(
  ['Mois', 'Revenus classeur', 'Revenus Boussole', 'Écart', 'Dépenses classeur', 'Dépenses Boussole', 'Écart'],
  cmp.parMois.map((m) => [nomMois(m.mois), $(m.revenusClasseur), $(m.revenusBoussole), $(m.revenusBoussole - m.revenusClasseur), $(m.depensesClasseur), $(m.depensesBoussole), $(m.depensesBoussole - m.depensesClasseur)]),
  ['', 'n', 'n', 'n', 'n', 'n', 'n'],
)}
${details(`Dans le classeur, pas dans Boussole (${cmp.classeurSeul.length})`, table(['Date', 'Compte (classeur)', 'Montant', 'Description', 'Type', 'Pourquoi'], cmp.classeurSeul.map((l) => [l.date, esc(l.compte), $(l.montantCents), esc(l.description), esc(l.type), esc(l.pourquoi)]), ['', '', 'n', '', '', '']))}
${details(`Dans Boussole, pas dans le classeur (${cmp.boussoleSeul.length})`, ops(cmp.boussoleSeul))}
${details(`Classées autrement (${cmp.natures.length})`, table(['Date', 'Description', 'Montant', 'Classeur', 'Boussole'], cmp.natures.map((l) => [l.date, esc(l.description), $(l.montant), `${esc(l.classeur)} · ${esc(l.categorieClasseur)}`, esc(l.boussole)]), ['', '', 'n', '', '']))}`

  return `<!doctype html>
<html lang="fr-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rejeu des 12 mois</title>
<style>
/* Couleurs du système de design Boussole (tokens.css), recopiées : ce fichier s'ouvre seul, hors de l'app. */
:root { color-scheme: light dark; --fond: #f4f6f5; --surface: #ffffff; --encre: #0d1410; --encre-2: #55615a; --ligne: #dde4e0; --ok: #00786c; --ko: #c0283d; --att: #8a5a00; --neutre: #55615a; --accent: #0d1410; }
@media (prefers-color-scheme: dark) { :root { --fond: #0b100d; --surface: #141b17; --encre: #e9f1ec; --encre-2: #a3b4aa; --ligne: #28342e; --ok: #2fbfa5; --ko: #ff8a9a; --att: #f2b84b; --neutre: #a3b4aa; --accent: #e9f1ec; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--fond); color: var(--encre); font: 14px/1.5 "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 1200px; margin: 0 auto; padding: 24px 16px 64px; }
h1, h2 { font-family: "Bricolage Grotesque", "IBM Plex Sans", system-ui, sans-serif; letter-spacing: -0.01em; } h1 { font-size: 24px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 32px 0 8px; }
p { margin: 0 0 10px; max-width: 80ch; } .muted { color: var(--encre-2); }
.bandeau { border-radius: 12px; padding: 14px 16px; margin: 16px 0; font-weight: 600; background: var(--surface); border: 2px solid var(--ok); }
.bandeau.ko { border-color: var(--ko); }
.tuiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
.tuile { background: var(--surface); border: 1px solid var(--ligne); border-radius: 10px; padding: 10px 12px; }
.tuile .l { color: var(--encre-2); font-size: 12.5px; } .tuile .v { font-size: 22px; font-weight: 650; }
.ok { color: var(--ok); } .ko { color: var(--ko); } .att { color: var(--att); }
.tbl { overflow-x: auto; background: var(--surface); border: 1px solid var(--ligne); border-radius: 10px; margin: 8px 0; }
table { border-collapse: collapse; width: 100%; font-size: 13px; }
th, td { padding: 6px 10px; border-bottom: 1px solid var(--ligne); text-align: left; vertical-align: top; }
th { color: var(--encre-2); font-weight: 600; font-size: 12px; white-space: nowrap; }
td.n, th.n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
tr:last-child td { border-bottom: 0; }
.pastille { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 12px; white-space: nowrap; border: 1px solid currentColor; }
.pastille.neutre { color: var(--neutre); }
details { margin: 8px 0; } summary { cursor: pointer; color: var(--accent); font-weight: 600; padding: 4px 0; }
ul { margin: 6px 0 10px; padding-left: 20px; }
.nw { white-space: nowrap; }
</style>
</head>
<body><main>
<h1>Rejeu des 12 mois</h1>
<p class="muted">Du ${esc(r.du)} au ${esc(r.au)} · ${r.fichiers} fichiers relus dans une base neuve · ${esc(x.genereLe)}. Ce rapport contient vos montants : il reste sur cet ordinateur.</p>
<div class="bandeau ${ok ? '' : 'ko'}">${
    ok
      ? `Critère bloquant tenu : les ${controles} relevés contrôlables balancent au cent, aucun numéro complet dans la base.`
      : `Critère bloquant pas encore tenu : ${n('ecart')} relevé(s) ne balancent pas, ${n('echec')} lecture(s) impossible(s)${r.numerosVisibles.length ? `, ${r.numerosVisibles.length} numéro(s) complet(s) restés visibles` : ''}. Chaque cas est listé ci-dessous.`
  }</div>
<div class="tuiles">${tuiles.map(([l, v, c]) => `<div class="tuile"><div class="l">${esc(l)}</div><div class="v ${c}">${esc(v)}</div></div>`).join('')}</div>

<h2>1. Ce qui bloque</h2>
${bloquants.length ? table(['Fichier', 'Verdict', 'Lecteur', 'Période', 'Contrôle', 'Raison'], bloquants.map(ligneDoc)) : '<p class="ok">Rien : chaque relevé contrôlable balance au cent.</p>'}

<h2>2. Les comptes et leurs chaînes de soldes</h2>
<p class="muted">Chaque relevé doit commencer où le précédent finit, au même solde. « Écart inexpliqué » = solde à la fin − solde au début − opérations publiées : 0 quand la chaîne est complète.</p>
${comptes}
${
  ruptures.length
    ? details(
        `Ruptures (${graves.length} à regarder, ${ruptures.length - graves.length} mois sans opérations)`,
        table(['Compte', 'Type', 'Entre', 'Et', 'Détail'], ruptures.map(({ c, p }) => [esc(c.nom), p.type === 'trou_sans_mouvement' ? '<span class="muted">mois sans opérations</span>' : `<b class="att">${p.type === 'trou' ? 'relevé manquant ?' : p.type === 'solde_different' ? 'soldes différents' : 'chevauchement'}</b>`, esc(p.apres), esc(p.avant), esc(p.detail)])),
        graves.length > 0,
      )
    : '<p class="ok">Aucune rupture.</p>'
}

<h2>3. Mois par mois (chèques, cartes et marge)</h2>
<p class="muted">Sur la période : revenus ${$(tot('revenus'))}, dépenses ${$(tot('depenses'))}, flux de trésorerie ${$(tot('flux'))}. Un paiement de prêt est coupé en capital (épargne et capital) et intérêts (dépense) quand le relevé du prêt donne sa ligne de capital ; sinon il compte encore comme une dépense entière, jusqu’à ce que le taux du prêt soit connu.</p>
${mois}

<h2>4. Virements entre vos comptes</h2>
<p>${r.virements.groupes} virements appariés (les deux moitiés trouvées). ${r.virements.seuls.length} mouvements ressemblent à un virement mais leur autre moitié manque : souvent un compte dont vous n’avez pas de relevé (prêt, hypothèque du chalet, placement).</p>
${r.virements.seuls.length ? details(`Virements sans partenaire (${r.virements.seuls.length})`, ops(r.virements.seuls)) : ''}

<h2>5. Sans catégorie</h2>
${r.reprises.operations ? `<p>${r.reprises.operations} opérations ont pris la catégorie que vous leur aviez donnée dans le classeur (jamais par-dessus une règle de Boussole) ; ${r.reprises.marchands} marchands en gardent l’habitude pour les relevés suivants.</p>` : ''}
<p>${r.sansCategorie.nombre} opérations des comptes courants n’ont pas encore de catégorie (total ${$(r.sansCategorie.montant)}). Elles se classent dans Transactions ; les 40 plus grosses :</p>
${r.sansCategorie.exemples.length ? details('Voir les 40 plus grosses', ops(r.sansCategorie.exemples)) : ''}

<h2>6. Comparaison avec les classeurs</h2>
${comparaison}

<h2>7. Tous les fichiers</h2>
${details(`Les ${r.documents.length} fichiers`, table(['Fichier', 'Verdict', 'Lecteur', 'Période', 'Contrôle ou résumé', 'Raison'], r.documents.map(ligneDoc)))}

<h2>8. Contrôles</h2>
<ul>
<li>Numéros complets restés dans la base : ${r.numerosVisibles.length ? `<b class="ko">${r.numerosVisibles.length}</b>` : '<span class="ok">aucun</span>'}.</li>
<li>Empreinte des résultats : ${esc(r.empreinte)}. ${esc(idem)}</li>
<li>Claude : ${x.claude ? `${x.claude.appels} lecture(s) envoyée(s) pendant ce rejeu, ${x.claude.depuisCache} reprise(s) du cache (gratuites).` : 'pas de clé : les documents qu’aucun lecteur ne reconnaît restent non lus.'}</li>
</ul>
</main></body></html>`
}

/** Le résumé affiché dans le terminal à la fin du rejeu. */
export function resumeTexte(r: ResultatRejeu): string {
  const n = (v: Verdict) => r.documents.filter((d) => d.verdict === v).length
  const graves = r.comptes.flatMap((c) => c.ruptures).filter((p) => p.type !== 'trou_sans_mouvement').length
  return [
    `${r.fichiers} fichiers : ${n('balance')} balancent au cent, ${n('ecart')} ne balancent pas, ${n('echec')} lecture(s) impossible(s), ${n('reference') + n('non_controle')} gardés sans contrôle, ${n('non_lu')} non lu(s), ${n('doublon')} en double.`,
    `${r.operations} opérations publiées, ${r.virements.groupes} virements appariés, ${graves} rupture(s) de chaîne à regarder.`,
    r.comparaison ? `Classeur : ${r.comparaison.appariees} des ${r.comparaison.lignes} lignes retrouvées ; ${r.reprises.operations} opérations classées d’après lui, ${r.reprises.marchands} habitudes de marchand apprises.` : '',
    `Numéros complets visibles : ${r.numerosVisibles.length}.`,
  ]
    .filter(Boolean)
    .join('\n')
}
