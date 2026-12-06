// Petits calculs de dates (jours entiers, à midi UTC pour éviter les changements d'heure).
export const plusJours = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
export const joursEntre = (de: string, a: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000)
export const moisDe = (d: string) => d.slice(0, 7)
export function finDeMois(m: string): string {
  const [a, mm] = m.split('-').map(Number)
  return new Date(Date.UTC(a, mm, 0)).toISOString().slice(0, 10)
}
export function moisPlus(m: string, n: number): string {
  const [a, mm] = m.split('-').map(Number)
  return new Date(Date.UTC(a, mm - 1 + n, 1)).toISOString().slice(0, 7)
}

/** La date du jour à Montréal (ou dans le fuseau TZ du module). */
export function aujourdhuiLocal(maintenant = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: process.env.TZ || 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(maintenant)
}
/** L'heure à Montréal (0 à 23). */
export function heureLocale(maintenant = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-CA', { timeZone: process.env.TZ || 'America/Toronto', hour: '2-digit', hourCycle: 'h23' }).format(maintenant))
}

const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
export const nomDuMois = (m: string) => MOIS_LONGS[Number(m.slice(5, 7)) - 1]

/** « dans 14 jours », « aujourd'hui », « demain », « depuis 3 jours ». */
export function delai(aujourdhui: string, date: string): string {
  const j = joursEntre(aujourdhui, date)
  if (j === 0) return 'aujourd’hui'
  if (j === 1) return 'demain'
  if (j > 1) return `dans ${j} jours`
  if (j === -1) return 'depuis hier'
  return `depuis ${-j} jours`
}
