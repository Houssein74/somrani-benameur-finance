// Vérifications d'écran de l'audit UI du 7 décembre 2026 (grille ui-ux-design-principles) : elles gardent à zéro
// ce que l'audit a mesuré. Accessibilité automatique (axe), zones à toucher, retours après une action, pages d'état.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')

// Les écrans les plus parcourus, sur lesquels l'accessibilité automatique doit rester à zéro.
const ECRANS_AXE = ['/', '/deposer', '/transactions', '/analyses', '/analyses/flux', '/analyses/budget', '/patrimoine', '/patrimoine/simulateur', '/reglages', '/reglages/comptes', '/insights']

async function axe(page) {
  await page.addScriptTag({ content: AXE })
  return page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })
    return r.violations.map((v) => `${v.id} (${v.nodes.length}) : ${v.nodes[0]?.target.join(' ')}`)
  })
}

export default [
  {
    nom: 'accessibilité automatique (axe, WCAG 2.1 AA) : aucune erreur',
    async verifier(page, { base, ouvrir }) {
      const fautes = []
      for (const r of ECRANS_AXE) {
        await ouvrir(page, base + r)
        for (const v of await axe(page)) fautes.push(`${r} : ${v}`)
      }
      if (fautes.length) throw new Error(fautes.join(' ; '))
    },
  },
  {
    nom: 'zones à toucher : cases et boutons radio dans une étiquette d’au moins 40 px',
    ecrans: ['telephone'],
    async verifier(page, { base, ouvrir }) {
      const petits = []
      for (const r of ['/reglages/comptes', '/reglages/detecteurs']) {
        await ouvrir(page, base + r)
        const n = await page.evaluate(() =>
          [...document.querySelectorAll('main label:has(> input[type=checkbox]), main label:has(> input[type=radio])')]
            .filter((l) => l.getBoundingClientRect().height > 0 && l.getBoundingClientRect().height < 40).length,
        )
        if (n) petits.push(`${r} : ${n}`)
      }
      if (petits.length) throw new Error(`étiquettes trop basses : ${petits.join(' ; ')}`)
    },
  },
  {
    nom: '« C’est fait » : bouton en cours, bandeau flottant avec « Annuler », la page ne remonte pas',
    ecrans: ['telephone'],
    async verifier(page, { base, ouvrir }) {
      await ouvrir(page, `${base}/`)
      const bouton = page.locator('main button', { hasText: 'C’est fait' }).first()
      if (!(await bouton.count())) return // rien à fermer dans la démo du jour
      await bouton.scrollIntoViewIfNeeded()
      await page.evaluate(() => scrollBy(0, 200))
      const y = await page.evaluate(() => scrollY)
      await bouton.click()
      if (!(await page.locator('[data-envoi]').count()) && !(await page.locator('[data-bandeau]').count())) throw new Error('le bouton ne montre pas qu’il travaille')
      await page.locator('[data-bandeau="ok"]').waitFor({ timeout: 20_000 })
      if (!(await page.locator('.b-bandeau-btn', { hasText: 'Annuler' }).count())) throw new Error('le bandeau n’offre pas « Annuler »')
      if (/[?&]ok=/.test(page.url())) throw new Error('le message reste dans l’adresse')
      await page.waitForTimeout(500)
      const apres = await page.evaluate(() => scrollY)
      if (Math.abs(apres - y) > 120) throw new Error(`la page a bougé : ${y} → ${apres}`)
      await page.locator('.b-bandeau-btn').click()
      await page.locator('[data-bandeau="ok"]', { hasText: 'annulé' }).waitFor({ timeout: 20_000 })
    },
  },
  {
    nom: 'page introuvable en français',
    ecrans: ['telephone'],
    async verifier(page, { base }) {
      await page.goto(`${base}/cette-page-n-existe-pas`, { waitUntil: 'networkidle' })
      const t = await page.locator('main h1').innerText()
      if (!/n’existe pas/.test(t)) throw new Error(`titre : ${t}`)
    },
  },
  {
    nom: 'Transactions : 50 lignes, puis « Voir 50 de plus »',
    ecrans: ['telephone'],
    async verifier(page, { base, ouvrir }) {
      await ouvrir(page, `${base}/transactions`)
      const n = await page.locator('.ops li').count()
      if (n > 50) throw new Error(`${n} lignes affichées d’un coup`)
      if (!(await page.locator('a', { hasText: /Voir \d+ de plus/ }).count())) throw new Error('pas de « Voir 50 de plus »')
    },
  },
]
