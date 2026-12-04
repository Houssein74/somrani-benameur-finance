// Formats français du Canada : espace insécable avant $, vrai signe moins.
const NB = ' '
const MOINS = '−'

export function montant(cents: number, o: { decimales?: boolean; signe?: boolean } = {}): string {
  const dec = o.decimales ?? false
  const v = Math.abs(cents) / 100
  const corps = new Intl.NumberFormat('fr-CA', { minimumFractionDigits: dec ? 2 : 0, maximumFractionDigits: dec ? 2 : 0 })
    .format(dec ? v : Math.round(v))
    .replace(/[   ]/g, NB)
  const s = cents < 0 ? MOINS : o.signe && cents > 0 ? '+' : ''
  return `${s}${corps}${NB}$`
}

const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juill.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

export function dateCourte(iso: string): string {
  const [a, m, j] = iso.slice(0, 10).split('-').map(Number)
  return `${j}${NB}${MOIS[m - 1]} ${a}`
}

export function dateHeure(iso: string): string {
  const d = new Date(iso)
  return `${dateCourte(d.toISOString())}, ${d.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Toronto' })}`
}
