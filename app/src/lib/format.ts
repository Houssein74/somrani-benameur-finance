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

/** Les mois en toutes lettres, indépendants de la langue du navigateur. */
export const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** « novembre 2026 », à partir de AAAA-MM. */
export const nomMoisAnnee = (m: string) => `${MOIS_LONGS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`

/** Une fourchette en dollars : « entre −400 $ et +150 $ ». Les bornes sont mises dans l'ordre ; égales, un seul montant. */
export function fourchette(basCents: number, hautCents: number): string {
  const [a, b] = basCents <= hautCents ? [basCents, hautCents] : [hautCents, basCents]
  const signe = a < 0 || b > 0 ? { signe: true } : {}
  if (Math.round(a / 100) === Math.round(b / 100)) return montant(a, signe)
  return `entre ${montant(a, signe)} et ${montant(b, signe)}`
}

/**
 * Typographie française (audit UI, lot 3) : espace fine insécable avant ? ! ; : et dans les guillemets,
 * pour qu'un « ? » ne tombe jamais seul à la ligne. Sans effet sur un texte déjà correct.
 */
export function typo<T>(t: T): T {
  if (typeof t !== 'string') return t
  return t
    .replace(/[  ]([?!;:»])/g, ' $1')
    .replace(/«[  ]/g, '« ') as T
}
