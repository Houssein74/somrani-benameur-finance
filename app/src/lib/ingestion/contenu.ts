// Extraire le contenu d'un fichier déposé : mots positionnés d'un PDF (pdf.js), lignes d'un CSV ou d'un Excel.
// Rien ici ne comprend le document : on ne fait que le rendre lisible pour les lecteurs.
import type { Contenu, Mot, Page } from './types'

export type Genre = 'pdf' | 'csv' | 'xlsx' | 'xls' | 'image' | 'inconnu'

export function genreDe(nom: string, mime: string, octets: Uint8Array): Genre {
  const n = nom.toLowerCase()
  const debut = String.fromCharCode(...octets.slice(0, 5))
  if (debut === '%PDF-' || mime === 'application/pdf' || n.endsWith('.pdf')) return 'pdf'
  if (n.endsWith('.csv') || mime === 'text/csv') return 'csv'
  if (n.endsWith('.xlsx') || mime.includes('spreadsheetml')) return 'xlsx'
  if (n.endsWith('.xls') || mime === 'application/vnd.ms-excel') return 'xls'
  if (mime.startsWith('image/') || /\.(png|jpe?g|heic|webp)$/.test(n)) return 'image'
  return 'inconnu'
}

/** Mots d'une page : pdf.js rend des morceaux de texte ; on les coupe en mots en répartissant la largeur. */
export function motsDeMorceaux(morceaux: { str: string; x: number; yBas: number; largeur: number }[], hauteurPage: number): Mot[] {
  const mots: Mot[] = []
  for (const m of morceaux) {
    if (!m.str.trim()) continue
    const lc = m.str.length ? m.largeur / m.str.length : 0
    const re = /\S+/g
    let r: RegExpExecArray | null
    while ((r = re.exec(m.str))) {
      const x0 = m.x + r.index * lc
      const fin = r.index + r[0].length === m.str.trimEnd().length
      mots.push({ t: r[0], x0, x1: fin ? m.x + m.largeur - (m.str.length - m.str.trimEnd().length) * lc : x0 + r[0].length * lc, y: hauteurPage - m.yBas })
    }
  }
  return mots
}

let pdfjs: Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> | null = null
function chargerPdfjs() {
  pdfjs ??= (async () => {
    // En Node, pdf.js tourne sans worker séparé : on lui donne le module du worker directement.
    const g = globalThis as { pdfjsWorker?: unknown }
    g.pdfjsWorker ??= await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
    return import('pdfjs-dist/legacy/build/pdf.mjs')
  })()
  return pdfjs
}

export async function pagesPdf(octets: Uint8Array): Promise<Page[]> {
  const { getDocument } = await chargerPdfjs()
  const tache = getDocument({ data: new Uint8Array(octets), disableFontFace: true, verbosity: 0 })
  const doc = await tache.promise
  try {
    const pages: Page[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const p = await doc.getPage(n)
      const v = p.getViewport({ scale: 1 })
      const { items } = await p.getTextContent()
      // Le texte tourné (codes d'impression dans la marge) est ignoré : seules les lignes horizontales comptent.
      const morceaux = items.flatMap((it) =>
        'str' in it && Math.abs(it.transform[1]) < 0.01 && Math.abs(it.transform[2]) < 0.01 ? [{ str: it.str, x: it.transform[4], yBas: it.transform[5], largeur: it.width }] : [],
      )
      pages.push({ n, largeur: v.width, hauteur: v.height, mots: motsDeMorceaux(morceaux, v.height) })
      p.cleanup()
    }
    return pages
  } finally {
    await tache.destroy()
  }
}

function decoder(octets: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(octets).replace(/^﻿/, '')
  } catch {
    return new TextDecoder('windows-1252').decode(octets)
  }
}

export async function lignesCsv(octets: Uint8Array): Promise<string[][]> {
  const Papa = (await import('papaparse')).default
  const r = Papa.parse<string[]>(decoder(octets), { skipEmptyLines: true })
  return r.data
}

const cellule = (v: unknown): string => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v))

export async function feuillesXlsx(octets: Uint8Array): Promise<{ nom: string; lignes: string[][] }[]> {
  const lire = (await import('read-excel-file/node')).default
  const feuilles = await lire(Buffer.from(octets))
  return feuilles.map((f) => ({ nom: f.sheet, lignes: f.data.map((l) => l.map(cellule)) }))
}

export async function extraire(genre: Genre, octets: Uint8Array, nom: string): Promise<Contenu> {
  switch (genre) {
    case 'pdf':
      return { genre: 'pdf', pages: await pagesPdf(octets) }
    case 'csv':
      return { genre: 'tableur', feuilles: [{ nom, lignes: await lignesCsv(octets) }] }
    case 'xlsx':
      return { genre: 'tableur', feuilles: (await feuillesXlsx(octets)).map((f) => ({ ...f, nom: `${nom} ${f.nom}` })) }
    case 'image':
      return { genre: 'image' }
    default:
      return { genre: 'inconnu' }
  }
}
