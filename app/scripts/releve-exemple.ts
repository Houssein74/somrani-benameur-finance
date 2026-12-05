// Fabrique un relevé bancaire FICTIF, mis en page comme un relevé de la Banque Nationale, pour les tests
// et pour essayer le dépôt en mode démo. Aucune donnée réelle : famille, numéros et montants inventés.
//   npx tsx scripts/releve-exemple.ts public/exemples/releve-exemple.pdf
import { writeFileSync } from 'node:fs'
import { PDFDocument, StandardFonts } from 'pdf-lib'

export type LigneExemple = [jour: string, description: string, retrait: number | null, depot: number | null]

const fr = (c: number) => {
  const [e, d] = (Math.abs(c) / 100).toFixed(2).split('.')
  return `${c < 0 ? '-' : ''}${e.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${d}`
}

export async function releveExemple(o: { date?: string; compte?: string; ouverture?: number; precedent?: string; totalAffiche?: number; sautApres?: number; lignes?: LigneExemple[] } = {}): Promise<Uint8Array> {
  const date = o.date ?? '2026-11-25'
  const lignes: LigneExemple[] = o.lignes ?? [
    ['26 OCT', 'VIREMENT INTERAC', null, 7_000],
    ['26 OCT', 'COMPTE A PAYER FOURNISSEUR EXEMPLE', 12_500, null],
    ['02 NOV', 'VERS. PRET HYP.', 150_000, null],
    ['05 NOV', 'DEPOT SALAIRE EMPLOYEUR EXEMPLE', null, 250_000],
    ['12 NOV', 'PAIEMENT CARTE EXEMPLE', 120_000, null],
    ['19 NOV', 'DEPOT SALAIRE EMPLOYEUR EXEMPLE', null, 250_000],
  ]
  const pdf = await PDFDocument.create()
  const police = await pdf.embedFont(StandardFonts.Helvetica)
  let page = pdf.addPage([612, 792])
  const h = 792
  const ecrire = (t: string, x: number, y: number, taille = 8) => page.drawText(t, { x, y: h - y, size: taille, font: police })
  const aDroite = (t: string, xDroite: number, y: number) => ecrire(t, xDroite - police.widthOfTextAtSize(t, 8), y)

  ecrire('Votre relevé', 470, 40)
  ecrire(`en date du ${date}`, 470, 50)
  ecrire('BANQUE NATIONALE DU CANADA (EXEMPLE FICTIF)', 59, 70)
  ecrire('Compte(s) de transactions', 59, 90)
  for (const [t, x] of [['N° de compte', 59], ['N° de transit', 121], ['Type de compte / Programme ou forfait', 175], ['Institution financière', 315], ['Détenteur(s)', 445]] as const) ecrire(t, x, 110)
  ecrire(o.compte ?? '12-345-67', 59, 120)
  ecrire('00000', 121, 120)
  ecrire('CHEQUES/ FORFAIT EXEMPLE', 175, 120)
  ecrire('BANQUE NATIONALE DU CANADA', 315, 120)
  ecrire('FAMILLE EXEMPLE', 445, 120)
  const entete = (y: number) => {
    ecrire('Date', 121, y)
    ecrire('Description', 175, y)
    aDroite('Retraits ($)', 446, y)
    aDroite('Dépôts ($)', 522, y)
    aDroite('Soldes ($)', 590, y)
  }
  entete(140)

  let solde = o.ouverture ?? 120_000
  let y = 154
  ecrire(o.precedent ?? '25 OCT', 121, y)
  ecrire('SOLDE PRECEDENT', 175, y)
  aDroite(fr(solde), 590, y)
  for (const [i, [jour, desc, ret, dep]] of lignes.entries()) {
    if (i === o.sautApres) {
      // sautApres : le tableau continue sur une autre page (en-tête répété, SOLDE REPORTE sans date).
      page = pdf.addPage([612, 792])
      ecrire(`en date du ${date}`, 470, 50)
      ecrire('Suite > Compte(s) de transactions', 59, 90)
      entete(110)
      ecrire('SOLDE REPORTE', 175, 124)
      aDroite(fr(solde), 590, 124)
      y = 124
    }
    y += 12
    solde += (dep ?? 0) - (ret ?? 0)
    ecrire(jour, 121, y)
    ecrire(desc, 175, y)
    if (ret != null) aDroite(fr(ret), 446, y)
    if (dep != null) aDroite(fr(dep), 522, y)
    aDroite(fr(solde), 590, y)
  }
  y += 14
  ecrire('Total', 59, y)
  aDroite(fr(o.totalAffiche ?? solde), 590, y) // totalAffiche : un relevé qui ne balance pas, pour les tests
  return pdf.save()
}

if (process.argv[1]?.endsWith('releve-exemple.ts') && process.argv[2]) {
  const cible = process.argv[2]
  void releveExemple().then((octets) => {
    writeFileSync(cible, octets)
    console.log(`Relevé fictif écrit : ${cible}`)
  })
}
