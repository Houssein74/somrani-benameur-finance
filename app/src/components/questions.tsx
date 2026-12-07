'use client'
// Les questions du simulateur (une seule porte : /patrimoine/simulateur?question=…) : leurs mots, leur phrase-réponse
// et le panneau propre à chacune (sources de revenus à la retraite, garder ou vendre le chalet, offres de
// renouvellement, études). Plus le petit écran CELI, resté à part.
import Link from 'next/link'
import { useMemo, useState, type ReactNode } from 'react'
import { calendrier, lancer, nper, pmt, reglesDe, type Base, type Resultat } from '@/lib/simulateur/moteur'
import { regleFrvEnMots } from '@/lib/simulateur/frv'
import { comparerRetraits, pontSansCreux } from '@/lib/simulateur/strategie'
import type { Leviers } from '@/lib/simulateur/scenarios'
import { Comparatif } from '@/components/ui'
import { dateCourte } from '@/lib/format'
import { K, Kpi, Levier, M, MOIS, pct, quand, signe, type Ctl } from '@/components/simulateur-commun'
import type { PretRenouvelable } from '@/components/questions-donnees'

const Rang = ({ g, d, note, fort }: { g: ReactNode; d: ReactNode; note?: ReactNode; fort?: boolean }) => (
  <div className={fort ? 'is-total' : undefined}>
    <span>
      {g}
      {note && <span className="note b-muted sim-rang-note">{note}</span>}
    </span>
    <span className="b-num">{d}</span>
  </div>
)

function Panneau({ titre, children }: { titre?: ReactNode; children: ReactNode }) {
  return (
    <section className="b-card sim-bloc">
      {titre && <h2 className="titre-section sim-titre">{titre}</h2>}
      {children}
    </section>
  )
}

const ecart = (a: number, b: number, f: (n: number) => string, mieux: (d: number) => boolean) => {
  const d = b - a
  if (Math.abs(d) < 1) return '—'
  return <span className={mieux(d) ? 'sim-bon' : 'sim-mauvais'}>{signe(d, f)}</span>
}

// Retraite ------------------------------------------------------------------------------------------------

export function phraseRetraite(k: ReturnType<typeof lancer>['k']) {
  const e = k.revRetraite - k.depRetraite
  return e >= 0 ? `Oui : ${M(e)} de marge par mois en ${k.anRetraite}` : `Non : il manquerait ${M(-e)} par mois en ${k.anRetraite}`
}

export function PanneauRetraite({ base, p, S, k }: { base: Base; p: Leviers; S: Resultat; k: ReturnType<typeof lancer>['k'] }) {
  const cal = calendrier(base)
  const Y = S.years.find((y) => y.an === k.anRetraite) ?? S.years[S.years.length - 1]
  const f = Math.pow(1 + p.infl / 100, cal.tOf(k.anRetraite, 7) / 12)
  const H = base.h.nom
  const D = base.d.nom
  const src = Y.src
  const lignes: [string, number, string][] = [
    [`Rente d’employeur de ${H}`, src.bn, 'selon ce que la projection suppose'],
    [`Autre rente de ${H} (ancien employeur)`, src.autreH, 'dès 65 ans'],
    [`RRQ de ${H}`, src.rrqH, `à ${p.hRrqAge} ans, indexée à l’inflation`],
    [`Pension de vieillesse de ${H}`, src.psvH, 'indexée à l’inflation'],
    [`Rente d’employeur de ${D}`, src.hec, 'selon son relevé'],
    [`RRQ de ${D}`, src.rrqD, `à ${p.dRrqAge} ans, indexée à l’inflation`],
    [`Pension de vieillesse de ${D}`, src.psvD, 'indexée à l’inflation'],
    ['Retraits des REER et CRI', src.frv, `${pct(p.frv)} par an, dans les règles du FRV`],
    ['Pension de vieillesse récupérée', -src.claw, 'au-delà du seuil de revenu'],
  ]
  const total = lignes.reduce((a, l) => a + l[1], 0)
  const r10 = (v: number) => M(Math.round(v / f / 10) * 10)
  return (
    <Panneau titre={`Première année où vous êtes tous deux retraités : ${k.anRetraite}`}>
      <p className="note b-muted">Par an, avant impôt, en dollars d’aujourd’hui (inflation {pct(p.infl)}).</p>
      <div className="b-rows">
        {lignes.filter(([, v]) => Math.abs(v) >= 1).map(([g, v, n]) => <Rang key={g} g={g} d={r10(v)} note={n} />)}
        <Rang g="Total avant impôt" d={r10(total)} fort />
        <Rang g="Net par mois, avec loyers et autres revenus" d={M(k.revRetraite)} note={p.impotMode === 'tranches' ? 'impôt calculé par tranches (estimation 2026)' : `impôt moyen ${p.impot} %`} fort />
        <Rang g="Dépenses et dettes par mois" d={M(k.depRetraite)} note={`dont ${M(k.depVieRetraite)} de dépenses de vie (${p.retDep} % d’aujourd’hui)`} />
      </div>
      {k.revRetraite < k.depRetraite && <p className="note">Ce qui manque chaque mois est pris dans les placements, puis sur la marge.</p>}
      <p className="note b-muted">{regleFrvEnMots(reglesDe(base).frvPlafondMoins55 ?? 6.25)}</p>
      {(() => {
        // Combien de temps les REER et CRI durent au rythme choisi.
        const debut = S.years.find((y) => y.an >= k.anRetraite)
        const vide = debut && debut.enreg > 1000 ? S.years.find((y) => y.an > k.anRetraite && y.enreg < 1000) : undefined
        if (!debut || debut.enreg <= 1000) return null
        return (
          <p className="note">
            {vide
              ? `Au rythme choisi, vos REER et CRI seraient vides en ${vide.an} (${H} aurait ${vide.ageH} ans).`
              : `Au rythme choisi, il resterait des REER et CRI jusqu’en ${S.years[S.years.length - 1].an}.`}
          </p>
        )
      })()}
    </Panneau>
  )
}

// Retirer plus au début ? ----------------------------------------------------------------------------------

export function PanneauRetraits({ base, p, appliquer }: { base: Base; p: Leviers; appliquer?: (x: Partial<Leviers>) => void }) {
  const lisse = useMemo(() => pontSansCreux(base, p), [base, p])
  const c = useMemo(() => comparerRetraits(base, p, lisse?.montant), [base, p, lisse])
  const [a, b] = c.options
  const H = base.h.nom
  const d = (x: number) => (Math.abs(x) < 50 ? 'presque pareil' : `${x > 0 ? '+' : '−'}${K(Math.abs(x))}`)
  const dm = (x: number) => (Math.abs(x) < 50 ? 'presque pareil' : `${x > 0 ? '+' : '−'}${M(Math.abs(x))}`)
  return (
    <Panneau titre="Un retrait d’appoint jusqu’à la RRQ, pour des années actives sans creux ?">
      <p className="note b-muted">
        Entre la retraite et la RRQ, les rentes publiques ne sont pas encore là : le graphique des surplus fait un creux. Le retrait d’appoint prend assez des REER et CRI
        pendant ces années pour le combler ; ensuite, le retrait revient à {pct(p.frv)} par an. Impôt calculé par tranches (2026), de la retraite aux 90 ans de {H}, en dollars d’aujourd’hui.
      </p>
      {lisse && (
        <div className="b-rows">
          <Rang
            g="L’appoint sans creux"
            d={`${K(lisse.montant)}/an`}
            note={lisse.atteint
              ? `retiré des REER et CRI de la retraite à la RRQ de ${H} (${p.hRrqAge} ans) : chaque année d’ici là est au moins aussi haute que la première après. Ce surplus peut payer les voyages : montez « Dépenses des années actives ».`
              : `même en retirant ce montant, les années avant la RRQ restent plus basses : les REER et CRI ne suffisent pas à combler tout l’écart.`}
            fort
          />
          {appliquer && (p.pont ?? 0) !== lisse.montant && (
            <button type="button" className="b-btn" onClick={() => appliquer({ pont: lisse.montant })}>Essayer : un appoint de {K(lisse.montant)} par an</button>
          )}
        </div>
      )}
      {!lisse && !(p.pont ?? 0) && <p className="note">Aucun creux à combler avec ces réglages : la RRQ commence dès la retraite, ou les années avant elle sont déjà aussi hautes.</p>}
      <div className="b-rows">
        {c.options.map((o) => (
          <Rang key={o.libelle} g={o.libelle} d={`${M(o.netDebut)}/mois`} note={`net à ${p.hAge + 1} ans ; ${M(o.net70)}/mois à 70 ans ; impôt ${K(o.impot)} ; valeur nette à 90 ans ${K(o.vn90)}${o.vide ? ` ; REER et CRI vides en ${o.vide}` : ''}`} />
        ))}
        {b && <Rang g="Ce que l’appoint change" d={`${dm(b.netDebut - a.netDebut)}/mois`} note={`avant la RRQ ; impôt ${d(b.impot - a.impot)} ; valeur nette à 90 ans ${d(b.vn90 - a.vn90)}`} fort />}
      </div>
      <p className="note">L’impôt monte un peu quand un gros retrait vous met dans une tranche plus haute ; il baisse ensuite. Le retrait d’appoint et les dépenses des années actives se règlent en haut de l’écran.</p>
    </Panneau>
  )
}

// Garder ou vendre le chalet -------------------------------------------------------------------------------

export function comparerChalet(base: Base, p: Leviers) {
  return { garde: lancer(base, { ...p, chaletVendu: false }), vend: lancer(base, { ...p, chaletVendu: true }) }
}

export function phraseChalet(base: Base, p: Leviers, c: ReturnType<typeof comparerChalet>) {
  const d = c.vend.k.vnRetraite - c.garde.k.vnRetraite
  if (!base.dettes.chalet && !p.chaletPrix) return 'Aucun chalet connu dans vos comptes'
  if (Math.abs(d) < 1000) return `Le vendre en ${p.venteAn} change peu votre valeur nette à la retraite`
  return d > 0 ? `Le vendre en ${p.venteAn} ajouterait ${K(d)} à votre valeur nette à la retraite` : `Le garder laisse ${K(-d)} de plus à votre valeur nette à la retraite`
}

export function PanneauChalet({ p, c }: { p: Leviers; c: ReturnType<typeof comparerChalet> }) {
  const a = c.garde.k
  const b = c.vend.k
  const v = c.vend.S.vente
  return (
    <Panneau titre={`On le garde, ou on le vend en ${p.venteAn}`}>
      <Comparatif
        colonnes={['On le garde', `On le vend en ${p.venteAn}`]}
        lignes={[
          { libelle: `Budget ${a.anPlein}, par mois`, valeurs: [M(a.budgetAn1), M(b.budgetAn1)], ecart: ecart(a.budgetAn1, b.budgetAn1, M, (d) => d > 0) },
          { libelle: 'Dette à la retraite', valeurs: [K(a.detteRetraite), K(b.detteRetraite)], ecart: ecart(a.detteRetraite, b.detteRetraite, K, (d) => d < 0) },
          { libelle: 'Valeur nette à la retraite (dollars d’aujourd’hui)', valeurs: [K(a.vnRetraite), K(b.vnRetraite)], ecart: ecart(a.vnRetraite, b.vnRetraite, K, (d) => d > 0) },
          { libelle: 'Revenus nets de retraite, par mois', valeurs: [M(a.revRetraite), M(b.revRetraite)], ecart: ecart(a.revRetraite, b.revRetraite, M, (d) => d > 0) },
          { libelle: 'Intérêts payés d’ici la retraite', valeurs: [K(a.interetsRetraite), K(b.interetsRetraite)], ecart: ecart(a.interetsRetraite, b.interetsRetraite, K, (d) => d < 0) },
          { libelle: 'Sans dette', valeurs: [quand(c.garde.S, a.libre), quand(c.vend.S, b.libre)] },
        ]}
      />
      {v && (
        <>
          <h3 className="titre-carte sim-sous-titre">La vente, en juillet {v.an}</h3>
          <div className="b-rows">
            <Rang g="Prix de vente" d={M(v.prix)} />
            <Rang g="Frais de vente" d={M(-v.frais)} />
            <Rang g="Hypothèque remboursée" d={M(-v.hyp)} />
            {v.penal > 0.5 && <Rang g="Pénalité" d={M(-v.penal)} note="avant la fin du terme" />}
            <Rang g="Impôt sur le gain" d={M(-v.impot)} />
            <Rang g={p.venteDest === 'dettes' ? 'Reste, envoyé sur les dettes' : 'Reste, placé'} d={M(v.net)} fort />
          </div>
        </>
      )}
      <p className="note b-muted">
        Vendre retire aussi les frais du chalet ({M(p.chaletFrais)} par an, de la liste <Link href="/analyses/immeubles?bien=chalet#frais">Frais du chalet</Link>) et ses revenus ({M(p.chaletRev)} par an). Une location à court terme peut demander TPS/TVQ, taxe sur l’hébergement et enregistrement CITQ : à vérifier avec votre fiscaliste.
      </p>
    </Panneau>
  )
}

// Renouvellement -----------------------------------------------------------------------------------------

const nomMois = (mois: string) => `${MOIS[Number(mois.slice(5, 7)) - 1]} ${mois.slice(0, 4)}`

export function phraseRenouvellement(terme: { nom: string; mois: string } | null) {
  return terme ? `Prochain renouvellement : ${terme.nom}, en ${nomMois(terme.mois)}` : 'Aucun renouvellement à venir'
}

type Offre = { nom: string; taux: number; duree: number; type: 'fixe' | 'variable' }

/** Les leviers du moteur qu'une offre change, selon le prêt. Un prêt personnel n'a pas de levier de taux. */
function leviersOffre(cle: string, o: Offre): Partial<Leviers> | null {
  if (cle === 'duplex') return { tauxTeu: o.taux, renDuree: o.duree, renType: o.type }
  if (cle === 'chalet') return { tauxChalet: o.taux }
  return null
}

export function PanneauRenouvellement({ base, p, prets, terme, appliquer }: { base: Base; p: Leviers; prets: PretRenouvelable[]; terme: { nom: string; mois: string } | null; appliquer: (x: Partial<Leviers>) => void }) {
  const depart = prets.find((x) => terme && x.nom === terme.nom) ?? prets.find((x) => x.fin) ?? prets[0]
  const [cle, setCle] = useState(depart?.cle ?? '')
  const pret = prets.find((x) => x.cle === cle) ?? depart
  const an0 = calendrier(base).anDebut
  const offresDe = (taux: number): Offre[] => ([[1, 'fixe'], [3, 'fixe'], [5, 'fixe'], [5, 'variable']] as const).map(([d, t]) => ({ nom: `${d} an${d > 1 ? 's' : ''}, ${t}`, taux: Math.round(taux * 100) / 100, duree: d, type: t }))
  const [offres, setOffres] = useState<Offre[]>(() => offresDe(pret?.taux ?? 5))
  const [recues, setRecues] = useState(false)
  const [vente, setVente] = useState<number | ''>('')
  const lignes = useMemo(() => {
    if (!pret) return []
    const B = pret.solde
    const restant = pret.paiement > (B * pret.taux) / 1200 ? Math.round(nper(B, pret.taux, pret.paiement)) : 300
    return offres.map((o) => {
      const i = o.taux / 1200
      const paiement = pmt(B, o.taux, restant)
      let b = B
      let ints = 0
      for (let m = 0; m < o.duree * 12; m++) {
        const x = b * i
        ints += x
        b = b + x - paiement
      }
      const lev = leviersOffre(pret.cle, o)
      const dette = lev ? lancer(base, { ...p, ...lev }).k.detteRetraite : null
      // Rembourser avant la fin du terme : au moins 3 mois d'intérêts ; à taux fixe, le différentiel de taux peut dépasser.
      const avant = vente !== '' && vente < an0 + o.duree
      let solde = B
      if (avant) for (let m = 0; m < Math.max(0, (Number(vente) - an0) * 12); m++) solde = solde + solde * i - paiement
      return { o, lev, paiement, interetsAn: ints / o.duree, soldeFin: b, dette, penalite: avant ? solde * i * 3 : 0 }
    })
  }, [pret, offres, base, p, vente, an0])
  const changerOffre = (n: number, taux: number) => {
    setRecues(true)
    setOffres((l) => l.map((o, j) => (j === n ? { ...o, taux } : o)))
  }
  const choisir = (c: string) => {
    setCle(c)
    setRecues(false)
    setOffres(offresDe(prets.find((x) => x.cle === c)?.taux ?? 5))
  }
  if (!pret)
    return (
      <Panneau titre="Aucun prêt à renouveler">
        <p className="corps">Aucune hypothèque ni aucun prêt n’est connu. Donnez un rôle à vos dettes dans <Link href="/patrimoine/hypotheses">ce que la projection suppose</Link>.</p>
      </Panneau>
    )
  return (
    <Panneau titre={terme ? `${terme.nom} : fin du terme en ${nomMois(terme.mois)}` : 'Aucun renouvellement à venir'}>
      {!terme && <p className="note b-muted">Aucune de vos dettes n’a de fin de terme connue : une dette à taux variable sans terme suit le taux de la banque, sans renouvellement. Vous pouvez quand même comparer des offres pour un prêt.</p>}
      {prets.length > 1 && (
        <div className="b-lever">
          <span>Le prêt à comparer</span>
          <span className="b-seg sim-seg" role="group" aria-label="Le prêt à comparer">
            {prets.map((x) => (
              <button key={x.cle} type="button" aria-pressed={x.cle === pret.cle} onClick={() => choisir(x.cle)}>{x.nom}</button>
            ))}
          </span>
        </div>
      )}
      <div className="b-rows">
        <Rang g="Solde" d={M(pret.solde)} note={pret.fin ? `fin du terme : ${dateCourte(pret.fin)}` : 'pas de fin de terme connue'} />
        <Rang g="Taux actuel" d={pct(pret.taux, 2)} note={`paiement ${M(pret.paiement)} par mois`} />
      </div>
      {!recues && <p className="note sim-avis">Les taux de départ sont le taux actuel : remplacez-les par les offres reçues, tout se recalcule.</p>}
      <div className="sim-offres">
        {lignes.map((l, n) => (
          <div key={l.o.nom} className="sim-offre">
            <div className="sim-offre-tete">
              <span className="titre-carte">{l.o.nom}</span>
              <label className="sim-offre-taux">
                <span className="b-sr">Taux, {l.o.nom}</span>
                <input className="inp" type="number" step="0.01" min="0" max="15" value={l.o.taux} onChange={(e) => changerOffre(n, Number(e.target.value))} />
                <span aria-hidden>%</span>
              </label>
            </div>
            <div className="b-rows">
              <Rang g="Paiement par mois" d={M(l.paiement)} />
              <Rang g="Intérêts par an" d={M(l.interetsAn)} />
              <Rang g="Solde à la fin du terme" d={M(l.soldeFin)} />
              {l.dette != null && <Rang g="Dette à la retraite" d={K(l.dette)} />}
              {vente !== '' && <Rang g={`Pénalité en ${vente}`} d={l.penalite ? `au moins ${M(l.penalite)}` : '—'} />}
            </div>
            {l.lev && <button type="button" className="b-btn" onClick={() => appliquer(l.lev!)}>Essayer cette offre</button>}
          </div>
        ))}
      </div>
      <label className="champ sim-champ-court">
        <span>Vente ou remboursement possible en (année, facultatif)</span>
        <input className="inp" type="number" min={an0} max={an0 + 10} value={vente} onChange={(e) => setVente(e.target.value ? Number(e.target.value) : '')} />
      </label>
      <p className="note b-muted">
        Variable : taux supposé constant pendant le terme ; l’écart avec le fixe est le prix de la certitude. Rembourser avant la fin du terme coûte au moins 3 mois d’intérêts ; à taux fixe, la banque peut exiger le différentiel de taux, souvent bien plus : un terme court ou variable garde la porte ouverte si une vente est possible. « Essayer cette offre » la met dans les leviers : les trois chiffres du haut changent.
      </p>
    </Panneau>
  )
}

// Études --------------------------------------------------------------------------------------------------

export type Enfant = { nom: string; debut: number; annees: number }
export type ReglagesEtudes = { cout: number; rend: number; cot: number }
export const ETUDES_DEPART: ReglagesEtudes = { cout: 6500, rend: 3, cot: 0 }

/** Le coût des études année par année et ce que le REEE en paie. Montants en dollars. */
export function calculEtudes(enfants: Enfant[], reee: number, an0: number, r: ReglagesEtudes) {
  if (!enfants.length) return null
  const fin = Math.max(...enfants.map((e) => e.debut + e.annees - 1))
  const debut = Math.min(an0, ...enfants.map((e) => e.debut))
  let solde = reee + r.cot * 1.3
  let manque = 0
  const lignes: { y: number; qui: string[]; c: number; pae: number; reste: number }[] = []
  for (let y = debut; y <= fin; y++) {
    const qui = enfants.filter((e) => y >= e.debut && y < e.debut + e.annees).map((e) => e.nom)
    const c = qui.length * r.cout
    solde *= 1 + r.rend / 100
    const pae = Math.min(solde, c)
    solde -= pae
    manque += c - pae
    lignes.push({ y, qui, c, pae, reste: c - pae })
  }
  return { lignes, manque }
}

export function phraseEtudes(e: ReturnType<typeof calculEtudes>) {
  if (!e) return 'Les études à venir ne sont pas encore entrées'
  return e.manque < 1 ? 'Oui : le REEE paie toutes les études prévues' : `Non : il manquerait ${M(e.manque)} après le REEE`
}

export function PanneauEtudes({ enfants, reee, an0, r, setR, e }: { enfants: Enfant[]; reee: number; an0: number; r: ReglagesEtudes; setR: (r: ReglagesEtudes) => void; e: ReturnType<typeof calculEtudes> }) {
  if (!e)
    return (
      <Panneau titre="Les études à venir">
        <p className="corps">Entrez les études à venir de chaque enfant (première rentrée, nombre d’années) dans <Link href="/patrimoine/hypotheses">ce que la projection suppose</Link>.</p>
      </Panneau>
    )
  const etat = r as unknown as Leviers
  const ctls: Ctl[] = [
    { cle: 'cout', type: 'range', label: 'Coût par enfant et par année', min: 3000, max: 20_000, pas: 500, f: M, note: 'Départ : 6 500 $ (exemple : scolarité, livres et frais en vivant à la maison). Ajustez.' },
    { cle: 'rend', type: 'range', label: 'Rendement du REEE', min: 0, max: 6, pas: 0.5, f: (v) => `${pct(v)}/an` },
    { cle: 'cot', type: 'range', label: `Cotisation avant le 31 déc. ${an0}`, min: 0, max: 2500, pas: 500, f: M, note: 'Les subventions (30 %) s’ajoutent.' },
  ]
  return (
    <Panneau titre="Le REEE, année par année">
      <div className="sim-leviers-libres">
        {ctls.map((c) => <Levier key={c.cle} c={c} p={etat} depart={ETUDES_DEPART as unknown as Leviers} onChange={(v) => setR({ ...r, [c.cle]: Number(v) })} />)}
      </div>
      <div className="b-rows">
        <Rang g="REEE aujourd’hui" d={M(reee)} note="dernier relevé" />
        {r.cot > 0 && <Rang g="Subventions sur la cotisation" d={`+${M(r.cot * 0.3)}`} />}
        {e.lignes.map((l) => (
          <Rang key={l.y} g={`${l.y}-${String((l.y + 1) % 100).padStart(2, '0')}${l.qui.length ? ` · ${l.qui.join(', ')}` : ''}`} d={l.reste > 0.5 ? <span className="sim-mauvais">reste {M(l.reste)}</span> : M(l.pae)} note={l.c ? `coût ${M(l.c)}, payé par le REEE ${M(l.pae)}` : 'aucune étude'} />
        ))}
        <Rang g="Reste à payer par le budget" d={e.manque > 0.5 ? <span className="sim-mauvais">{M(e.manque)}</span> : M(0)} fort />
      </div>
      <p className="note b-muted">Le reste passe par la marge s’il n’est pas prévu au budget. Aujourd’hui, vous payez les études de votre poche : la projection fait de même et garde le REEE de côté, sauf si vous cochez « Payer les études avec le REEE » dans Tous les réglages.</p>
    </Panneau>
  )
}

// CELI ou marge (petit écran à part) -----------------------------------------------------------------------

export function Celi({ base, depart }: { base: Base; depart: Leviers }) {
  const [x, setX] = useState(500)
  const [r, setR] = useState(4)
  const cal = calendrier(base)
  const anRet = cal.anNaissanceH + depart.hAge
  const n = Math.max(12, (anRet - cal.anDebut) * 12)
  const i = depart.tauxMarge / 1200
  const j = r / 1200
  const fv = (t: number) => (t ? x * ((Math.pow(1 + t, n) - 1) / t) : x * n)
  const f = Math.pow(1 + depart.infl / 100, n / 12)
  const marge = fv(i) / f
  const celi = fv(j) / f
  const ctls: Ctl[] = [
    { cle: 'x', type: 'range', label: 'Montant par mois', min: 100, max: 3000, pas: 100, f: M },
    { cle: 'r', type: 'range', label: 'Rendement espéré du CELI', min: 2, max: 8, pas: 0.5, f: (v) => `${pct(v)}/an` },
  ]
  const etat = { x, r } as unknown as Leviers
  return (
    <>
      <div className="kpis">
        <Kpi titre="Sur la marge : dette en moins" valeur={M(marge)} note={`à la retraite de ${base.h.nom}, ${anRet}`} />
        <Kpi titre="Dans un CELI : valeur" valeur={M(celi)} note="dollars d’aujourd’hui" />
        <Kpi titre={`Écart en faveur ${celi > marge ? 'du CELI' : 'du remboursement'}`} valeur={M(Math.abs(celi - marge))} />
      </div>
      <Panneau>
        {ctls.map((c) => <Levier key={c.cle} c={c} p={etat} depart={etat} onChange={(v) => (c.cle === 'x' ? setX(Number(v)) : setR(Number(v)))} />)}
        {r > 7 && <p className="err-msg" role="alert">Plus de 7 % par an, c’est optimiste pour un placement prudent.</p>}
        <div className="b-rows">
          <Rang g="Taux de la marge (simulateur)" d={pct(depart.tauxMarge, 2)} />
          <Rang g="Horizon" d={`retraite, ${anRet}`} />
        </div>
        <p className="note b-muted">
          Rembourser la marge rapporte {pct(depart.tauxMarge, 2)} garanti, sans risque. Le CELI ne fait mieux qu’en espérance, si son rendement dépasse ce taux. Les retraits du CELI sont libres d’impôt et ne réduisent pas la pension de vieillesse. Tant que la marge coûte plus qu’un rendement prudent, la marge d’abord. Vos droits de cotisation sont dans Mon dossier de l’ARC.
        </p>
      </Panneau>
    </>
  )
}
