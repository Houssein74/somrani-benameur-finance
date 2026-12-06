'use client'
// Les questions du patrimoine, sur le même moteur que le simulateur : retraite, renouvellement, chalet, CELI, études.
// Chaque écran part des mêmes leviers (« Vos mesures ») et peut ouvrir le simulateur avec ses réglages.
import Link from 'next/link'
import { useMemo, useState, type ReactNode } from 'react'
import { calendrier, pmt, nper, type Base } from '@/lib/simulateur/moteur'
import type { Leviers } from '@/lib/simulateur/scenarios'
import { K, Kpi, lancer, Levier, M, pct, quand, type Ctl } from '@/components/simulateur'
import { Projection } from '@/components/projection'

const lien = (p: Record<string, string | number | boolean>) => `/patrimoine/simulateur?${new URLSearchParams(Object.entries(p).map(([k, v]) => [k, String(v)]))}`

function Ligne({ g, d, note, total }: { g: ReactNode; d: ReactNode; note?: ReactNode; total?: boolean }) {
  return (
    <tr>
      <td>{total ? <b>{g}</b> : g}</td>
      <td className="n">{total ? <b>{d}</b> : d}</td>
      <td className="note b-muted" style={{ whiteSpace: 'normal' }}>{note}</td>
    </tr>
  )
}

function Panneau({ titre, children }: { titre?: ReactNode; children: ReactNode }) {
  return (
    <section className="b-card" style={{ marginBottom: 16 }}>
      {titre && <h2 className="titre-section" style={{ marginTop: 0 }}>{titre}</h2>}
      {children}
    </section>
  )
}

function useLeviers(depart: Leviers) {
  const [p, setP] = useState(depart)
  const regler = (c: Ctl) => (v: unknown) => setP((x) => ({ ...x, [c.cle]: v }))
  return { p, regler }
}

// Retraite ------------------------------------------------------------------------------------------------

export function Retraite({ base, depart }: { base: Base; depart: Leviers }) {
  const { p, regler } = useLeviers(depart)
  const cal = calendrier(base)
  const { S, k } = useMemo(() => lancer(base, p), [base, p])
  const refS = useMemo(() => lancer(base, depart).S, [base, depart])
  const Y = S.years.find((y) => y.an === k.anRetraite) ?? S.years[S.years.length - 1]
  const f = Math.pow(1 + p.infl / 100, cal.tOf(k.anRetraite, 7) / 12)
  const H = base.h.nom
  const D = base.d.nom
  const src = Y.src
  const lignes: [string, number, string][] = [
    [`Rente d’employeur de ${H}`, src.bn, 'indexation de 1 %/an supposée'],
    [`RRQ de ${H}`, src.rrqH, 'indexée à l’inflation'],
    [`PSV de ${H}`, src.psvH, 'indexée à l’inflation'],
    [`Rente d’employeur de ${D}`, src.hec, 'selon son relevé ; indexation de 1 %/an supposée'],
    [`RRQ de ${D}`, src.rrqD, 'indexée à l’inflation'],
    [`PSV de ${D}`, src.psvD, 'indexée à l’inflation'],
    ['Retraits des CRI et REER', src.frv, `${pct(p.frv)} par an`],
    ['Récupération de la PSV', -src.claw, 'au-delà du seuil, indexé'],
  ]
  const total = lignes.reduce((a, l) => a + l[1], 0)
  const ctls: Ctl[] = [
    { cle: 'hAge', type: 'range', label: `Retraite de ${H}`, min: 55, max: 65, pas: 1, f: (v) => `${v} ans (${cal.anNaissanceH + v})` },
    { cle: 'dDep', type: 'range', label: `Départ de ${D}`, min: cal.anDebut + 1, max: cal.anDebut + 16, pas: 1, f: (v) => String(v) },
    { cle: 'impot', type: 'range', label: 'Impôt moyen à la retraite', min: 15, max: 40, pas: 1, f: (v) => `${v} %` },
    { cle: 'retDep', type: 'range', label: 'Dépenses une fois retraités', min: 50, max: 100, pas: 5, f: (v) => `${v} % d’aujourd’hui` },
    { cle: 'frv', type: 'range', label: 'Retrait annuel des CRI et REER', min: 2, max: 10, pas: 0.5, f: (v) => `${pct(v)}/an` },
  ]
  return (
    <div className="b-sim">
      <div className="b-card b-sim-leviers">
        {ctls.map((c) => <Levier key={c.cle} c={c} p={p} depart={depart} onChange={regler(c)} />)}
        {p.frv > 7 && <p className="err-msg" role="alert">Au-delà de 7 % par an, le retrait d’un FRV dépasse souvent le maximum permis.</p>}
        <p className="note b-muted">Les rentes se corrigent dans <Link href="/patrimoine/hypotheses">Hypothèses</Link>.</p>
        <Link className="b-btn" href={lien({ hAge: p.hAge, dDep: p.dDep, impot: p.impot, retDep: p.retDep, frv: p.frv })}>Ouvrir le simulateur avec ces réglages</Link>
      </div>
      <div>
        <div className="kpis" style={{ marginBottom: 16 }}>
          <Kpi titre="Dette restante à sa retraite" valeur={K(k.detteRetraite)} note={`${quand(S, k.tRetraite)} · ${K(k.detteRetraiteAuj)} d’aujourd’hui`} ton={k.detteRetraite > 1 ? 'mauvais' : 'bon'} />
          <Kpi titre="Valeur nette à sa retraite" valeur={K(k.vnRetraite)} note="dollars d’aujourd’hui" />
          <Kpi titre={`Retraite, ${k.anRetraite} : par mois`} valeur={M(k.revRetraite)} note={`net, pour ${M(k.depRetraite)} de dépenses et dettes`} ton={k.revRetraite >= k.depRetraite ? 'bon' : 'mauvais'} />
        </div>
        <Panneau titre={`Première année où vous êtes tous deux retraités : ${k.anRetraite}`}>
          <div className="b-table">
            <table>
              <thead><tr><th>Source</th><th className="n">Par an, avant impôt</th><th>Note</th></tr></thead>
              <tbody>
                {lignes.map(([g, v, n]) => <Ligne key={g} g={g} d={M(Math.round(v / f / 10) * 10)} note={n} />)}
                <Ligne g="Total avant impôt" d={M(Math.round(total / f / 10) * 10)} total />
                <Ligne g="Net par mois, avec loyers et autres" d={M(k.revRetraite)} note={`impôt moyen ${p.impot} %`} total />
                <Ligne g="Dépenses et dettes par mois" d={M(k.depRetraite)} note={`${p.retDep} % des dépenses d’aujourd’hui`} />
              </tbody>
            </table>
          </div>
          <p className="note b-muted" style={{ marginBottom: 0 }}>En dollars d’aujourd’hui (inflation {pct(p.infl)}). Les mêmes réglages que le simulateur.</p>
        </Panneau>
        <Projection base={base} p={p} S={S} refS={refS} refNom="Vos mesures" />
      </div>
    </div>
  )
}

// Renouvellement -----------------------------------------------------------------------------------------

type Offre = { nom: string; taux: number; duree: number; type: 'fixe' | 'variable'; recue: boolean }

export function Renouvellement({ base, depart, terme }: { base: Base; depart: Leviers; terme: string | null }) {
  const B = base.dettes.teu
  const P = base.dettes.teuP
  const r0 = base.dettes.teuTaux
  const restant = P > (B * r0) / 1200 ? Math.round(nper(B, r0, P)) : 300
  const an0 = calendrier(base).anDebut
  const [offres, setOffres] = useState<Offre[]>(() =>
    ([[1, 'fixe'], [3, 'fixe'], [5, 'fixe'], [5, 'variable']] as const).map(([d, t]) => ({ nom: `${d} an${d > 1 ? 's' : ''} ${t}`, taux: Math.round(r0 * 100) / 100, duree: d, type: t, recue: false })),
  )
  const [vente, setVente] = useState<number | ''>('')
  const lignes = useMemo(
    () =>
      offres.map((o) => {
        const i = o.taux / 1200
        const paiement = pmt(B, o.taux, restant)
        let b = B
        let ints = 0
        for (let m = 0; m < o.duree * 12; m++) {
          const x = b * i
          ints += x
          b = b + x - paiement
        }
        const { k } = lancer(base, { ...depart, tauxTeu: o.taux, renDuree: o.duree, renType: o.type })
        // Rembourser avant la fin du terme : au moins 3 mois d'intérêts ; à taux fixe, le différentiel de taux peut dépasser.
        const avant = vente !== '' && vente < an0 + o.duree
        let solde = B
        if (avant) for (let m = 0; m < Math.max(0, (Number(vente) - an0) * 12); m++) solde = solde + solde * i - paiement
        return { o, paiement, interetsAn: ints / o.duree, soldeFin: b, dette: k.detteRetraite, penalite: avant ? (solde * i * 3) : 0 }
      }),
    [offres, B, restant, base, depart, vente, an0],
  )
  const changer = (n: number, x: Partial<Offre>) => setOffres((l) => l.map((o, j) => (j === n ? { ...o, ...x, recue: true } : o)))
  if (!B) return <Panneau><p className="corps" style={{ margin: 0 }}>Aucune hypothèque du duplex n’est connue. Donnez-lui son rôle dans <Link href="/patrimoine/hypotheses">Hypothèses</Link>.</p></Panneau>
  return (
    <>
      <div className="kpis" style={{ marginBottom: 16 }}>
        <Kpi titre="Solde à renouveler" valeur={M(B)} note={terme ? `fin du terme : ${terme}` : 'fin du terme : Réglages › Comptes'} />
        <Kpi titre="Taux actuel" valeur={pct(r0, 2)} note={`paiement ${M(P)} par mois`} />
        <Kpi titre="Amortissement restant" valeur={`${Math.round(restant / 12)} ans`} note="au paiement actuel" />
      </div>
      {offres.some((o) => !o.recue) && (
        <div className="b-card" style={{ marginBottom: 16, borderLeft: '3px solid var(--watch)' }}>
          <p className="corps" style={{ margin: 0 }}>Les taux de départ sont votre taux actuel : remplacez-les par les offres reçues, tout se recalcule.</p>
        </div>
      )}
      <Panneau>
        <div className="b-table">
          <table>
            <thead><tr><th>Option</th><th className="n">Taux</th><th className="n">Paiement / mois</th><th className="n">Intérêts / an</th><th className="n">Solde fin du terme</th><th className="n">Dette à la retraite</th>{vente !== '' && <th className="n">Pénalité en {vente}</th>}<th /></tr></thead>
            <tbody>
              {lignes.map((l, n) => (
                <tr key={n}>
                  <td>{l.o.nom}</td>
                  <td className="n"><input className="inp" type="number" step="0.01" min="0" max="15" value={l.o.taux} onChange={(e) => changer(n, { taux: Number(e.target.value) })} style={{ width: '5.5em', padding: '3px 6px' }} aria-label={`Taux, ${l.o.nom}`} /></td>
                  <td className="n">{M(l.paiement)}</td>
                  <td className="n">{M(l.interetsAn)}</td>
                  <td className="n">{M(l.soldeFin)}</td>
                  <td className="n">{K(l.dette)}</td>
                  {vente !== '' && <td className="n">{l.penalite ? `au moins ${M(l.penalite)}` : '—'}</td>}
                  <td><Link className="b-btn" href={lien({ tauxTeu: l.o.taux, renDuree: l.o.duree, renType: l.o.type })}>Appliquer</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <label className="champ" style={{ marginTop: 12, maxWidth: 360 }}>
          <span>Vente ou remboursement possible en (année, facultatif)</span>
          <input className="inp" type="number" min={an0} max={an0 + 10} value={vente} onChange={(e) => setVente(e.target.value ? Number(e.target.value) : '')} style={{ maxWidth: 140 }} />
        </label>
        <p className="note b-muted" style={{ marginBottom: 0 }}>
          Variable : taux supposé constant pendant le terme ; l’écart avec le fixe est le prix de la certitude. Rembourser avant la fin du terme coûte au moins 3 mois d’intérêts ; à taux fixe, la banque peut exiger le différentiel de taux, souvent bien plus : un terme court ou variable garde la porte ouverte si une vente est possible. « Appliquer » ouvre le simulateur avec l’option.
        </p>
      </Panneau>
    </>
  )
}

// Garder ou vendre le chalet -------------------------------------------------------------------------------

export function ChaletSim({ base, depart }: { base: Base; depart: Leviers }) {
  const { p, regler } = useLeviers({ ...depart, chaletVendu: false })
  const cal = calendrier(base)
  const garde = useMemo(() => lancer(base, { ...p, chaletVendu: false }), [base, p])
  const vend = useMemo(() => lancer(base, { ...p, chaletVendu: true }), [base, p])
  const v = vend.S.vente
  const prix = depart.chaletPrix || 100_000
  const arrondi = (x: number) => Math.max(10_000, Math.round(x / 10_000) * 10_000)
  const ctls: Ctl[] = [
    { cle: 'venteAn', type: 'range', label: 'Année de vente (juillet)', min: cal.anDebut + 1, max: cal.anDebut + 14, pas: 1, f: (x) => String(x) },
    { cle: 'chaletPrix', type: 'range', label: 'Prix de vente', min: arrondi(prix * 0.6), max: arrondi(prix * 1.4), pas: 10_000, f: K },
    { cle: 'venteFrais', type: 'range', label: 'Frais de vente', min: 3, max: 7, pas: 0.5, f: (x) => pct(x) },
    { cle: 'venteDest', type: 'seg', label: 'Argent de la vente', choix: [['dettes', 'aux dettes'], ['placer', 'placé']] },
    { cle: 'chaletCout', type: 'num', label: 'Coût fiscal du chalet ($)', note: 'Achat et rénovations : sert à l’impôt sur le gain.' },
    { cle: 'tauxChalet', type: 'range', label: 'Taux de son hypothèque (variable)', min: 2, max: 8, pas: 0.05, f: (x) => pct(x, 2) },
  ]
  const a = garde.k
  const b = vend.k
  const ligne = (g: string, x: number, y: number, f: (n: number) => string, mieux: (d: number) => boolean) => (
    <tr key={g}>
      <td>{g}</td>
      <td className="n">{f(x)}</td>
      <td className="n">{f(y)}</td>
      <td className="n" style={{ color: Math.abs(y - x) < 1 ? undefined : mieux(y - x) ? 'var(--good)' : 'var(--problem)' }}>{Math.abs(y - x) < 1 ? '—' : `${y - x > 0 ? '+' : ''}${f(y - x)}`}</td>
    </tr>
  )
  return (
    <div className="b-sim">
      <div className="b-card b-sim-leviers">
        {ctls.map((c) => <Levier key={c.cle} c={c} p={p} depart={depart} onChange={regler(c)} />)}
        {v && (
          <table style={{ width: '100%', marginTop: 8 }}>
            <tbody>
              <Ligne g="Prix de vente" d={M(v.prix)} />
              <Ligne g="Frais de vente" d={M(-v.frais)} />
              <Ligne g="Hypothèque remboursée" d={M(-v.hyp)} />
              <Ligne g="Pénalité" d={M(-v.penal)} note={v.penal ? 'avant la fin du terme' : undefined} />
              <Ligne g="Impôt sur le gain" d={M(-v.impot)} note="50 % du gain imposable" />
              <Ligne g="Reste" d={M(v.net)} total />
            </tbody>
          </table>
        )}
        <Link className="b-btn" href={lien({ chaletVendu: true, venteAn: p.venteAn, chaletPrix: p.chaletPrix, venteFrais: p.venteFrais, venteDest: p.venteDest, tauxChalet: p.tauxChalet })}>Ouvrir le simulateur, chalet vendu</Link>
      </div>
      <Panneau titre="On le garde, ou on le vend">
        <div className="b-table">
          <table>
            <thead><tr><th /><th className="n">On le garde</th><th className="n">On le vend en {p.venteAn}</th><th className="n">Écart</th></tr></thead>
            <tbody>
              {ligne(`Budget ${a.anPlein}, par mois`, a.budgetAn1, b.budgetAn1, M, (d) => d > 0)}
              {ligne('Dette à la retraite', a.detteRetraite, b.detteRetraite, K, (d) => d < 0)}
              {ligne('Valeur nette à sa retraite ($ d’auj.)', a.vnRetraite, b.vnRetraite, K, (d) => d > 0)}
              {ligne('Revenus nets de retraite, par mois', a.revRetraite, b.revRetraite, M, (d) => d > 0)}
              {ligne('Intérêts d’ici sa retraite', a.interetsRetraite, b.interetsRetraite, K, (d) => d < 0)}
              <tr><td>Libre de toute dette</td><td className="n">{quand(garde.S, a.libre)}</td><td className="n">{quand(vend.S, b.libre)}</td><td /></tr>
            </tbody>
          </table>
        </div>
        <p className="note b-muted" style={{ marginBottom: 0 }}>
          Vendre retire aussi les frais du chalet ({M(p.chaletFrais)} par an, de la liste <Link href="/analyses/chalet#frais">Frais du chalet</Link>) et ses revenus ({M(p.chaletRev)} par an). Une location à court terme peut demander TPS/TVQ, taxe sur l’hébergement et enregistrement CITQ : à vérifier avec votre fiscaliste.
        </p>
      </Panneau>
    </div>
  )
}

// CELI ou marge ------------------------------------------------------------------------------------------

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
    <div className="b-sim">
      <div className="b-card b-sim-leviers">
        {ctls.map((c) => <Levier key={c.cle} c={c} p={etat} depart={etat} onChange={(v) => (c.cle === 'x' ? setX(Number(v)) : setR(Number(v)))} />)}
        {r > 7 && <p className="err-msg" role="alert">Plus de 7 % par an, c’est optimiste pour un placement prudent.</p>}
        <table style={{ width: '100%' }}>
          <tbody>
            <Ligne g="Taux de la marge (simulateur)" d={pct(depart.tauxMarge, 2)} />
            <Ligne g="Horizon" d={`retraite de ${base.h.nom}, ${anRet}`} />
          </tbody>
        </table>
        <p className="note b-muted">Vos droits de cotisation sont dans Mon dossier de l’ARC.</p>
      </div>
      <Panneau titre={`À la retraite de ${base.h.nom}, en dollars d’aujourd’hui`}>
        <table style={{ width: '100%' }}>
          <tbody>
            <Ligne g="Sur la marge : dette en moins" d={M(marge)} />
            <Ligne g="Dans un CELI : valeur" d={M(celi)} />
            <Ligne g={`Écart en faveur ${celi > marge ? 'du CELI' : 'du remboursement'}`} d={M(Math.abs(celi - marge))} total />
          </tbody>
        </table>
        <p className="note b-muted" style={{ marginBottom: 0 }}>
          Rembourser la marge rapporte {pct(depart.tauxMarge, 2)} garanti, sans risque. Le CELI ne fait mieux qu’en espérance, si son rendement dépasse ce taux. Les retraits du CELI sont libres d’impôt et ne réduisent pas la PSV. Tant que la marge coûte plus qu’un rendement prudent, la marge d’abord.
        </p>
      </Panneau>
    </div>
  )
}

// Études --------------------------------------------------------------------------------------------------

export function Etudes({ enfants, reee, an0 }: { enfants: { nom: string; debut: number; annees: number }[]; reee: number; an0: number }) {
  const [cout, setCout] = useState(6500)
  const [rend, setRend] = useState(3)
  const [cot, setCot] = useState(0)
  if (!enfants.length)
    return <Panneau><p className="corps" style={{ margin: 0 }}>Entrez les études à venir de chaque enfant (première rentrée, nombre d’années) dans <Link href="/patrimoine/hypotheses">Hypothèses</Link>.</p></Panneau>
  const fin = Math.max(...enfants.map((e) => e.debut + e.annees - 1))
  const debut = Math.min(an0, ...enfants.map((e) => e.debut))
  let solde = reee + cot * 1.3
  let manque = 0
  const lignes = []
  for (let y = debut; y <= fin; y++) {
    const qui = enfants.map((e) => y >= e.debut && y < e.debut + e.annees)
    const c = qui.filter(Boolean).length * cout
    solde *= 1 + rend / 100
    const pae = Math.min(solde, c)
    solde -= pae
    manque += c - pae
    lignes.push({ y, qui, c, pae, reste: c - pae })
  }
  const etat = { cout, rend, cot } as unknown as Leviers
  const ctls: Ctl[] = [
    { cle: 'cout', type: 'range', label: 'Coût par enfant et par année', min: 3000, max: 20_000, pas: 500, f: M, note: 'Départ : 6 500 $ (exemple, scolarité, livres et frais en vivant à la maison) : ajustez.' },
    { cle: 'rend', type: 'range', label: 'Rendement du REEE', min: 0, max: 6, pas: 0.5, f: (v) => `${pct(v)}/an` },
    { cle: 'cot', type: 'range', label: `Cotisation avant le 31 déc. ${an0}`, min: 0, max: 2500, pas: 500, f: M, note: 'Les subventions (30 %) s’ajoutent.' },
  ]
  return (
    <div className="b-sim">
      <div className="b-card b-sim-leviers">
        {ctls.map((c) => <Levier key={c.cle} c={c} p={etat} depart={etat} onChange={(v) => (c.cle === 'cout' ? setCout(Number(v)) : c.cle === 'rend' ? setRend(Number(v)) : setCot(Number(v)))} />)}
        <table style={{ width: '100%' }}>
          <tbody>
            <Ligne g="REEE aujourd’hui" d={M(reee)} note="dernier relevé" />
            {cot > 0 && <Ligne g="Subventions sur la cotisation" d={`+ ${M(cot * 0.3)}`} />}
          </tbody>
        </table>
      </div>
      <Panneau>
        <div className="b-table">
          <table>
            <thead><tr><th>Année</th>{enfants.map((e) => <th key={e.nom}>{e.nom}</th>)}<th className="n">Coût</th><th className="n">Payé par le REEE</th><th className="n">Reste</th></tr></thead>
            <tbody>
              {lignes.map((l) => (
                <tr key={l.y}>
                  <td>{l.y}-{String((l.y + 1) % 100).padStart(2, '0')}</td>
                  {l.qui.map((q, n) => <td key={n}>{q ? '✓' : ''}</td>)}
                  <td className="n">{M(l.c)}</td>
                  <td className="n">{M(l.pae)}</td>
                  <td className="n" style={{ color: l.reste > 0 ? 'var(--problem)' : undefined }}>{M(l.reste)}</td>
                </tr>
              ))}
              <tr><td colSpan={enfants.length + 3}><b>Reste à payer par le budget</b></td><td className="n"><b style={{ color: manque > 0 ? 'var(--problem)' : undefined }}>{M(manque)}</b></td></tr>
            </tbody>
          </table>
        </div>
        <p className="note b-muted" style={{ marginBottom: 0 }}>Le reste passe par la marge s’il n’est pas prévu au budget ; dans le simulateur, il entre par « Famille, éducation, dons ».</p>
      </Panneau>
    </div>
  )
}
