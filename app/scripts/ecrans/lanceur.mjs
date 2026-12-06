// Banc d'essai des écrans : `npm run test:ecrans`, depuis app/.
// Lance la démo (famille fictive) sur un port libre, ouvre chaque écran sur téléphone (390 × 844) et sur ordinateur
// (1440 × 900) par http://localhost (jamais 127.0.0.1 : Next bloquerait ses ressources de développement), attend
// qu'il soit hydraté, puis vérifie : réponse 200, aucune erreur dans la console, aucun débordement horizontal.
// Chaque chantier ajoute ses propres vérifications dans scripts/ecrans/<code>.mjs (voir README.md à côté), sans
// toucher à ce lanceur.
//
// Options (variables d'environnement) :
//   ECRANS_ROUTES=/,/analyses   ne tester que ces écrans
//   ECRANS_URL=http://localhost:3001   utiliser une démo déjà lancée au lieu d'en démarrer une
//   PW_CHROMIUM=/chemin/chrome   navigateur à utiliser (sinon celui de Playwright : npx playwright install chromium)
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { DEBORDEMENT_TOLERE } from './exceptions.mjs'

const ICI = path.dirname(fileURLToPath(import.meta.url))
const APP = path.resolve(ICI, '../..')
const ECRANS = { telephone: { width: 390, height: 844 }, ordinateur: { width: 1440, height: 900 } }

/** Les écrans de l'app, tirés de src/app (pages sans paramètre) ; les pages à paramètre reçoivent un exemple de la démo. */
function routes() {
  const res = []
  const parcourir = (dossier, url) => {
    for (const e of readdirSync(dossier, { withFileTypes: true })) {
      if (e.isDirectory()) parcourir(path.join(dossier, e.name), `${url}/${e.name}`)
      else if (e.name === 'page.tsx') res.push(url || '/')
    }
  }
  parcourir(path.join(APP, 'src/app'), '')
  const EXEMPLES = { '/deposer/[id]': '/deposer/demo-doc-cheques-2026-11' }
  return res.map((r) => EXEMPLES[r] ?? r).filter((r) => !r.includes('[')).sort()
}

const portLibre = () =>
  new Promise((ok, ko) => {
    const s = createServer()
    s.unref()
    s.on('error', ko)
    s.listen(0, () => {
      const { port } = s.address()
      s.close(() => ok(port))
    })
  })

async function attendre(url, ms) {
  const fin = Date.now() + ms
  while (Date.now() < fin) {
    try {
      const r = await fetch(url, { redirect: 'manual' })
      if (r.status < 500) return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`La démo ne répond pas sur ${url}`)
}

async function demarrerDemo() {
  if (process.env.ECRANS_URL) return { base: process.env.ECRANS_URL.replace(/\/$/, ''), arreter: async () => {} }
  const port = await portLibre()
  const donnees = mkdtempSync(path.join(tmpdir(), 'boussole-ecrans-'))
  const agentsAvant = existsSync(path.join(APP, 'AGENTS.md'))
  const enfant = spawn(process.execPath, [path.join(APP, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(port)], {
    cwd: APP,
    env: { ...process.env, BOUSSOLE_DEMO: '1', BOUSSOLE_IDENTITE: 'dev', DATA_DIR: donnees, NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let journal = ''
  enfant.stdout.on('data', (d) => (journal += d))
  enfant.stderr.on('data', (d) => (journal += d))
  const base = `http://localhost:${port}`
  try {
    await attendre(base, 120_000)
  } catch (e) {
    enfant.kill('SIGTERM')
    console.error(journal)
    throw e
  }
  return {
    base,
    journal: () => journal,
    arreter: async () => {
      enfant.kill('SIGTERM')
      await new Promise((r) => setTimeout(r, 500))
      rmSync(donnees, { recursive: true, force: true })
      // `next dev` crée un AGENTS.md qu'il ne faut jamais valider.
      if (!agentsAvant && existsSync(path.join(APP, 'AGENTS.md'))) rmSync(path.join(APP, 'AGENTS.md'))
    },
  }
}

/** Ouvre un écran et attend qu'il soit hydraté. Rend le statut HTTP et les erreurs vues. */
export async function ouvrir(page, url) {
  const erreurs = []
  const surConsole = (m) => {
    if (m.type() === 'error') erreurs.push(`console : ${m.text().slice(0, Number(process.env.ECRANS_LONGUEUR ?? 300))}`)
  }
  const surErreur = (e) => erreurs.push(`page : ${String(e).slice(0, 300)}`)
  page.on('console', surConsole)
  page.on('pageerror', surErreur)
  let statut = 0
  try {
    const r = await page.goto(url, { waitUntil: 'load', timeout: 120_000 })
    statut = r?.status() ?? 0
    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {})
    // React a pris la main : une racine est attachée au document.
    await page
      .waitForFunction(() => [document, document.documentElement, document.body].some((n) => n && Object.keys(n).some((k) => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'))), null, { timeout: 30_000 })
      .catch(() => erreurs.push('hydratation : React ne s’est pas attaché à la page'))
  } finally {
    page.off('console', surConsole)
    page.off('pageerror', surErreur)
  }
  return { statut, erreurs }
}

/** Largeur qui dépasse l'écran, et les éléments qui débordent le plus (pour corriger vite). */
export async function debordement(page) {
  return page.evaluate(() => {
    const largeur = window.innerWidth
    const total = document.documentElement.scrollWidth
    if (total <= largeur) return null
    const fautifs = [...document.querySelectorAll('body *')]
      .map((el) => ({ el, d: el.getBoundingClientRect().right - largeur }))
      .filter((x) => x.d > 1)
      .sort((a, b) => b.d - a.d)
      .slice(0, 3)
      .map(({ el, d }) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''} (+${Math.round(d)} px)`)
    return { largeur, total, fautifs }
  })
}

async function verificationsDesChantiers() {
  const res = []
  for (const f of readdirSync(ICI).filter((f) => f.endsWith('.mjs') && !['lanceur.mjs', 'exceptions.mjs'].includes(f)).sort()) {
    const m = await import(pathToFileURL(path.join(ICI, f)).href)
    for (const v of m.default ?? []) res.push({ ...v, fichier: f })
  }
  return res
}

async function principal() {
  const filtre = process.env.ECRANS_ROUTES?.split(',').map((x) => x.trim()).filter(Boolean)
  const liste = filtre?.length ? filtre : routes()
  const extra = await verificationsDesChantiers()
  const demo = await demarrerDemo()
  const navigateur = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM, args: ['--no-sandbox'] } : {})
  const echecs = []
  let n = 0
  try {
    // Une première visite compile chaque écran : les suivantes mesurent l'écran, pas la compilation.
    for (const r of liste) await fetch(demo.base + r).catch(() => {})
    for (const [nomEcran, vp] of Object.entries(ECRANS)) {
      const contexte = await navigateur.newContext({ viewport: vp, locale: 'fr-CA' })
      const page = await contexte.newPage()
      for (const r of liste) {
        n++
        const { statut, erreurs } = await ouvrir(page, demo.base + r)
        const pb = []
        if (statut !== 200) pb.push(`réponse ${statut}`)
        pb.push(...erreurs)
        const d = await debordement(page)
        if (d && !(nomEcran === 'telephone' && DEBORDEMENT_TOLERE.includes(r))) pb.push(`déborde : ${d.total} px pour ${d.largeur} px (${d.fautifs.join(', ')})`)
        if (pb.length) echecs.push({ ou: `${nomEcran} ${r}`, pb })
        process.stdout.write(pb.length ? '✗' : '·')
      }
      for (const v of extra) {
        for (const ecran of v.ecrans ?? Object.keys(ECRANS)) {
          if (ecran !== nomEcran) continue
          n++
          try {
            const p = await contexte.newPage()
            await v.verifier(p, { base: demo.base, ouvrir, debordement, ecran })
            await p.close()
            process.stdout.write('·')
          } catch (e) {
            echecs.push({ ou: `${nomEcran} ${v.fichier} « ${v.nom} »`, pb: [String(e?.message ?? e).slice(0, 500)] })
            process.stdout.write('✗')
          }
        }
      }
      await contexte.close()
    }
  } finally {
    await navigateur.close()
    await demo.arreter()
  }
  console.log(`\n${n - echecs.length} vérifications passées sur ${n}.`)
  if (DEBORDEMENT_TOLERE.length) console.log(`Débordement encore toléré sur téléphone : ${DEBORDEMENT_TOLERE.join(', ')}.`)
  for (const e of echecs) console.log(`\n✗ ${e.ou}\n  ${e.pb.join('\n  ')}`)
  process.exit(echecs.length ? 1 : 0)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) principal().catch((e) => {
  console.error(e)
  process.exit(1)
})
