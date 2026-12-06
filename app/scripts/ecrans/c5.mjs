// Vérifications du chantier C5 (écran du simulateur), chargées par le lanceur du banc d'essai.
const SIM = '/patrimoine/simulateur'

async function ouvrirOk(page, ouvrir, url) {
  const { statut, erreurs } = await ouvrir(page, url)
  if (statut !== 200) throw new Error(`réponse ${statut} pour ${url}`)
  if (erreurs.length) throw new Error(erreurs.join(' ; '))
}

/** Les trois chiffres de la barre des résultats, entièrement dans l'écran. */
async function chiffresVisibles(page) {
  return page.evaluate(() => {
    const els = [...document.querySelectorAll('[data-resultats] [data-chiffre]')]
    if (els.length !== 3) return `${els.length} chiffres au lieu de 3`
    const h = window.innerHeight
    const dehors = els.filter((e) => {
      const r = e.getBoundingClientRect()
      return r.top < 0 || r.bottom > h || r.height === 0
    })
    return dehors.length ? `hors de l'écran : ${dehors.map((e) => e.dataset.chiffre).join(', ')}` : null
  })
}

const texte = (page, cle) => page.locator(`[data-resultats] [data-chiffre="${cle}"] b`).innerText()

export default [
  {
    nom: 'les trois chiffres sont visibles sans défiler et le restent après 1 500 px',
    async verifier(page, { base, ouvrir }) {
      await ouvrirOk(page, ouvrir, base + SIM)
      const avant = await chiffresVisibles(page)
      if (avant) throw new Error(`au chargement, ${avant}`)
      await page.evaluate(() => window.scrollTo(0, 1500))
      await page.waitForTimeout(200)
      const y = await page.evaluate(() => window.scrollY)
      if (y < 1400) throw new Error(`la page ne défile que de ${y} px`)
      const apres = await chiffresVisibles(page)
      if (apres) throw new Error(`après défilement, ${apres}`)
    },
  },
  {
    nom: 'les résultats précèdent le premier curseur dans le document',
    async verifier(page, { base, ouvrir }) {
      await ouvrirOk(page, ouvrir, base + SIM)
      const ok = await page.evaluate(() => {
        const r = document.querySelector('[data-resultats]')
        const c = document.querySelector('main input[type=range]')
        return !!r && !!c && Boolean(r.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING)
      })
      if (!ok) throw new Error('un curseur vient avant les résultats')
    },
  },
  {
    nom: 'déplacer « Dépenses de vie » change la dette',
    async verifier(page, { base, ouvrir }) {
      await ouvrirOk(page, ouvrir, base + SIM)
      const avant = [await texte(page, 'dette'), await texte(page, 'libre')].join(' | ')
      await page.locator('[data-levier="depVie"] input[type=range]').focus()
      await page.keyboard.press('Home')
      await page.waitForTimeout(300)
      const apres = [await texte(page, 'dette'), await texte(page, 'libre')].join(' | ')
      // Dette à la retraite ou année sans dette : la démo finit sans dette à la retraite dans les deux cas.
      if (avant === apres) throw new Error(`la dette n'a pas bougé (${avant})`)
    },
  },
  {
    nom: 'au plus cinq leviers à l’écran, chacun avec son effet ; tous les réglages dans le panneau',
    async verifier(page, { base, ouvrir }) {
      await ouvrirOk(page, ouvrir, base + SIM)
      await page.waitForTimeout(300)
      const n = await page.locator('main .sim-levier').count()
      if (n < 1 || n > 5) throw new Error(`${n} leviers à l'écran`)
      const effets = await page.locator('main .sim-levier .sim-effet').count()
      if (effets < n) throw new Error(`${effets} effets pour ${n} leviers`)
      await page.getByRole('button', { name: 'Tous les réglages' }).click()
      const dialogue = page.locator('dialog.sim-dialogue')
      if (!(await dialogue.evaluate((d) => d.open))) throw new Error('le panneau ne s’ouvre pas')
      const reglages = await dialogue.locator('.b-lever').count()
      if (reglages < 30) throw new Error(`seulement ${reglages} réglages dans le panneau`)
    },
  },
  {
    nom: 'un seul graphique à la fois, les trois accessibles',
    async verifier(page, { base, ouvrir }) {
      await ouvrirOk(page, ouvrir, base + SIM)
      const onglets = page.getByRole('tab')
      if ((await onglets.count()) !== 3) throw new Error(`${await onglets.count()} onglets`)
      for (const nom of ['Dettes', 'Valeur nette', 'Chaque année']) {
        await page.getByRole('tab', { name: nom }).click()
        const n = await page.locator('#sim-graphe .g-fig').count()
        if (n !== 1) throw new Error(`onglet « ${nom} » : ${n} graphiques`)
      }
    },
  },
  {
    nom: 'le budget de la première année s’ouvre sur d’où il vient',
    async verifier(page, { base, ouvrir }) {
      await ouvrirOk(page, ouvrir, base + SIM)
      await page.locator('[data-chiffre="budget"]').click()
      await page.waitForTimeout(200)
      const ouvert = await page.locator('#pont details.b-douvient').evaluate((d) => d.open)
      if (!ouvert) throw new Error('« D’où vient ce chiffre ? » reste fermé')
      if ((await page.locator('#pont .b-rows > div').count()) < 2) throw new Error('aucune ligne sous le budget')
    },
  },
  {
    nom: 'les anciennes adresses ouvrent le simulateur sur leur question',
    ecrans: ['telephone'],
    async verifier(page, { base, ouvrir }) {
      for (const q of ['retraite', 'chalet', 'renouvellement', 'etudes']) {
        await ouvrirOk(page, ouvrir, `${base}/patrimoine/${q}?hAge=60`)
        const u = new URL(page.url())
        if (u.pathname !== SIM || u.searchParams.get('question') !== q || u.searchParams.get('hAge') !== '60') throw new Error(`/patrimoine/${q} mène à ${page.url()}`)
      }
    },
  },
  {
    nom: '« Quand commencer nos rentes ? » est dans le sommaire Patrimoine',
    ecrans: ['telephone'],
    async verifier(page, { base, ouvrir }) {
      await ouvrirOk(page, ouvrir, `${base}/patrimoine`)
      const lien = page.locator(`main a[href="${SIM}?question=rentes"]`)
      if ((await lien.count()) !== 1) throw new Error('lien absent')
      if (!(await lien.innerText()).includes('Quand commencer nos rentes')) throw new Error('mauvais libellé')
      await ouvrirOk(page, ouvrir, `${base}${SIM}?question=rentes`)
      if (!(await page.locator('h1').innerText()).length) throw new Error('aucune phrase-réponse')
    },
  },
  {
    nom: 'renouvellement : « Essayer cette offre » change les chiffres du haut',
    async verifier(page, { base, ouvrir }) {
      await ouvrirOk(page, ouvrir, `${base}${SIM}?question=renouvellement`)
      const offre = page.locator('.sim-offre').first()
      if (!(await offre.count())) throw new Error('aucune offre')
      const avant = await page.locator('[data-resultats]').innerText()
      await offre.locator('input[type=number]').fill('9')
      await offre.getByRole('button', { name: 'Essayer cette offre' }).click()
      await page.waitForTimeout(300)
      const apres = await page.locator('[data-resultats]').innerText()
      if (avant === apres) throw new Error('les chiffres du haut n’ont pas bougé')
    },
  },
]
