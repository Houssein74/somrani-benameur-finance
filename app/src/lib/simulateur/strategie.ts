// Stratégie de retraits à la retraite (6 déc. 2026) : un « pont » retiré des REER et CRI de la retraite au début de la
// RRQ, pour des années actives sans creux, puis le taux ordinaire. Des calculs purs sur le moteur, pour l'écran
// Retraite et les tests.
import { calendrier, lancer, type Base } from './moteur'
import type { Leviers } from './scenarios'

const K = (v: number) => `${Math.round(v / 1000).toLocaleString('fr-CA')} k$`

/** Les années pleines entre la retraite de la personne 1 et le début de sa RRQ, et la première année pleine après. */
export function anneesDuPont(base: Base, p: Leviers) {
  const cal = calendrier(base)
  const anRet = cal.anNaissanceH + p.hAge
  const anRrq = cal.anNaissanceH + p.hRrqAge
  const ponts = Array.from({ length: Math.max(0, anRrq - anRet - 1) }, (_, i) => anRet + 1 + i)
  return { anRet, anRrq, ponts, apres: anRrq + 1 }
}

/**
 * Le pont « sans creux » : le plus petit montant par an (dollars d'aujourd'hui, au millier) qui garde chaque année
 * pleine d'avant la RRQ au moins aussi haute (surplus de l'année, dollars d'aujourd'hui) que la première année pleine
 * après. La courbe part haut à la retraite, puis descend doucement. null : pas d'années avant la RRQ, ou pas de creux.
 * `atteint` faux : même tout le pont possible ne comble pas l'écart (REER et CRI trop petits).
 */
export function pontSansCreux(base: Base, p: Leviers): { montant: number; atteint: boolean } | null {
  const cal = calendrier(base)
  const { ponts, apres } = anneesDuPont(base, p)
  if (!ponts.length) return null
  const defl = (an: number) => Math.pow(1 + p.infl / 100, cal.tOf(an, 7) / 12)
  const manque = (pont: number) => {
    const { S } = lancer(base, { ...p, pont } as Leviers)
    const v = (an: number) => {
      const y = S.years.find((x) => x.an === an)
      return y ? y.ecart / defl(an) : 0
    }
    return v(apres) - Math.min(...ponts.map(v))
  }
  if (manque(0) <= 0) return null
  const max = Math.max(10_000, Math.ceil((base.avoirs.regH + base.avoirs.regD) / ponts.length / 1000) * 1000)
  if (manque(max) > 0) return { montant: max, atteint: false }
  let bas = 0
  let haut = max
  for (let i = 0; i < 18; i++) {
    const m = (bas + haut) / 2
    if (manque(m) > 0) bas = m
    else haut = m
  }
  return { montant: Math.ceil(haut / 1000) * 1000, atteint: true }
}

/**
 * Sans pont ou avec : comparés avec l'impôt par tranches (un gros retrait paie un taux plus haut), de la retraite aux
 * 90 ans de la personne 1. Dollars d'aujourd'hui.
 */
export function comparerRetraits(base: Base, p: Leviers, pontVoulu?: number) {
  const cal = calendrier(base)
  const an90 = cal.anNaissanceH + 90
  const loin: Base = { ...base, anFin: Math.max(base.anFin, an90) }
  const pont = (p.pont ?? 0) > 0 ? (p.pont as number) : (pontVoulu ?? 0)
  const { anRet } = anneesDuPont(base, p)
  const defl = (an: number) => Math.pow(1 + p.infl / 100, cal.tOf(an, 7) / 12)
  const options = [
    { libelle: 'Sans appoint', leviers: { pont: 0 } },
    ...(pont > 0 ? [{ libelle: `Avec un appoint de ${K(pont)} par an jusqu’à la RRQ`, leviers: { pont } }] : []),
  ].map((o) => {
    const { S } = lancer(loin, { ...p, ...o.leviers, impotMode: 'tranches' } as Leviers)
    const ans = S.years.filter((y) => y.an >= anRet && y.an <= an90)
    const net = (an: number) => {
      const y = S.years.find((x) => x.an === an)
      return y ? (y.rentes + y.retraits) / 12 / defl(an) : 0
    }
    const y90 = S.years.find((y) => y.an === an90) ?? S.years[S.years.length - 1]
    const vide = S.years.find((y) => y.an > anRet && y.enreg < 1000)
    return {
      ...o,
      impot: ans.reduce((a, y) => a + y.impot / defl(y.an), 0),
      netDebut: net(anRet + 1),
      net70: net(cal.anNaissanceH + 70),
      vn90: y90.valeurNette / defl(y90.an),
      vide: vide?.an ?? null,
    }
  })
  return { options, pont, an90, anRet }
}
