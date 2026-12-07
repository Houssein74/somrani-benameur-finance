// Retraits des CRI (devenus FRV) et des REER (devenus FERR), selon les règles publiques en vigueur en 2026.
// Des règles publiques, pas des chiffres de la famille.
//
// FRV du Québec (Retraite Québec, « Caractéristiques du FRV », vérifié le 6 déc. 2026) :
// - un CRI ne verse rien : on le transfère dans un FRV pour en retirer ;
// - 55 ans et plus : on peut retirer tout ou partie du solde, sans maximum ;
// - moins de 55 ans : au plus le taux prescrit × le solde au 1er janvier (6,25 % en 2026), plus un revenu
//   temporaire seulement si les autres revenus sont sous 50 % du MGA (pas le cas d'un couple à rentes) ;
// - à tout âge : au moins le minimum d'un FERR (0 $ l'année d'ouverture).
// FERR (Agence du revenu du Canada, « Montant minimum d'un FERR ») : facteur = 1 ÷ (90 − âge au 1er janvier) avant
// 71 ans, puis le tableau réglementaire. Un REER devient un FERR au plus tard à la fin de l'année des 71 ans : son
// minimum s'applique dès 72 ans ; avant, un REER n'a ni minimum ni maximum.
// Un CRI issu d'un régime de compétence fédérale (banque, télécom, transport) suit d'autres règles : non modélisé.

export const SOURCE_FRV = 'https://www.retraitequebec.gouv.qc.ca/fr/professionnels-et-employeurs/professionnels-concernes-regimes-retraite/cri-et-frv/caracteristiques-frv'
export const SOURCE_FERR = 'https://www.canada.ca/fr/agence-revenu/services/impot/entreprises/sujets/remplir-feuillets-sommaires/declaration-renseignements-t4rsp-t4rif/paiements/montant-minimum-ferr.html'

/** Âge à partir duquel un FRV du Québec n'a plus de maximum. */
export const FRV_AGE_LIBRE = 55
/** Âge (au 1er janvier) à partir duquel un REER, devenu FERR, doit verser son minimum. */
export const FERR_AGE_REER = 72

/** Facteurs réglementaires du FERR, de 71 à 94 ans, en % (20 % à 95 ans et plus). */
const FACTEURS_FERR = [5.28, 5.4, 5.53, 5.67, 5.82, 5.98, 6.17, 6.36, 6.58, 6.82, 7.08, 7.38, 7.71, 8.08, 8.51, 8.99, 9.55, 10.21, 10.99, 11.92, 13.06, 14.49, 16.34, 18.79]

/** Le retrait minimal d'un FERR ou d'un FRV, en % du solde au 1er janvier, selon l'âge à cette date. */
export function minimumFerr(ageJanvier: number): number {
  const a = Math.floor(ageJanvier)
  if (a >= 95) return 20
  if (a >= 71) return FACTEURS_FERR[a - 71]
  return 100 / (90 - Math.max(0, a))
}

/** Ce que le CRI (FRV) laisse retirer : le taux voulu, ramené entre le minimum et le maximum de l'âge (en %). */
export function tauxFrv(voulu: number, age: number, ageJanvier: number, plafondMoins55: number) {
  const min = minimumFerr(ageJanvier)
  const max = age >= FRV_AGE_LIBRE ? Infinity : plafondMoins55
  return Math.min(max, Math.max(min, voulu))
}

/** Ce que le REER laisse retirer : le taux voulu, au moins le minimum du FERR dès 72 ans (en %). */
export function tauxReer(voulu: number, ageJanvier: number) {
  return ageJanvier >= FERR_AGE_REER ? Math.max(minimumFerr(ageJanvier), voulu) : voulu
}

const p1 = (x: number) => `${String(Math.round(x * 100) / 100).replace('.', ',')} %`

/** La règle, en mots simples, pour l'écran (le plafond avant 55 ans vient des Paramètres annuels). */
export function regleFrvEnMots(plafondMoins55: number) {
  return `CRI : on le transfère dans un FRV pour en retirer. Dès ${FRV_AGE_LIBRE} ans, aucun maximum : vous retirez ce que vous voulez. Avant ${FRV_AGE_LIBRE} ans, au plus ${p1(plafondMoins55)} du solde par an. À tout âge, un minimum : environ ${p1(minimumFerr(59))} à 59 ans, ${p1(minimumFerr(65))} à 65 ans, ${p1(minimumFerr(71))} à 71 ans. REER : aucun maximum ; le même minimum dès ${FERR_AGE_REER} ans (FERR). La projection applique ces règles.`
}
