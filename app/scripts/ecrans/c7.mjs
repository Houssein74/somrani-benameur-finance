// Vérifications d'écran du chantier C7 (mise en route guidée) de la revue du 6 décembre.
const ETAPES = ['vous-deux', 'paies', 'rentes', 'dettes', 'etudes', 'a-venir']
const ECRANS_C7 = ['/reglages/mise-en-route', ...ETAPES.map((e) => `/reglages/mise-en-route/${e}`), '/patrimoine/hypotheses', '/reglages/pre-remplir', '/reglages/a-faire', '/reglages/parametres']
// Des noms internes qui ne doivent jamais s'afficher (revue B4).
const INTERNES = /\b(bn65|hRed|serviceA65|rrqH|psvH|dRrq|dPsv|hecPre|hecPost|moisBoni|allocFin|reeeFinAn|anFin|courtageTaux|chaletCout|rrumPart\w*|gainPart|gainTaux|impotRetraite|finAge|esperanceVie)\b/

const verifierOuvert = async (page, ouvrir, url) => {
  const { statut, erreurs } = await ouvrir(page, url)
  if (statut !== 200 || erreurs.length) throw new Error(`${url} : réponse ${statut} ${erreurs.join(' ; ')}`)
}

export default [
  {
    nom: 'aucun champ ne demande un code ni une date selon la langue du navigateur',
    async verifier(page, { base, ouvrir }) {
      for (const url of ECRANS_C7) {
        await verifierOuvert(page, ouvrir, base + url)
        const n = await page.locator('input[type="month"], input[type="date"], input[placeholder*="AAAA"], input[placeholder*=":"]').count()
        if (n) throw new Error(`${url} : ${n} champ(s) de date du navigateur ou à code`)
        const texte = await page.evaluate(() => document.body.innerText)
        const m = texte.match(INTERNES)
        if (m) throw new Error(`${url} : nom interne visible « ${m[0]} »`)
      }
    },
  },
  {
    nom: 'la mise en route compte ses six étapes, et « À faire une fois » n’en garde qu’une entrée',
    async verifier(page, { base, ouvrir }) {
      await verifierOuvert(page, ouvrir, `${base}/reglages/mise-en-route`)
      const n = await page.locator('.mer-etape').count()
      if (n !== 6) throw new Error(`${n} étapes au lieu de 6`)
      await verifierOuvert(page, ouvrir, `${base}/reglages/a-faire`)
      const texte = await page.evaluate(() => document.body.innerText)
      if (!/Terminer la mise en route \(\d sur 6\)/.test(texte)) throw new Error('entrée « Terminer la mise en route (n sur 6) » absente')
      if (/Compléter les hypothèses du simulateur/.test(texte)) throw new Error('l’ancienne entrée « hypothèses » est encore là')
    },
  },
  {
    nom: 'enregistrer chaque étape sans rien changer laisse les hypothèses identiques et la confirme',
    ecrans: ['ordinateur'],
    async verifier(page, { base, ouvrir }) {
      const hypotheses = async () => (await page.request.get(`${base}/patrimoine/hypotheses/export`)).text()
      const avant = await hypotheses()
      for (const e of ETAPES) {
        await verifierOuvert(page, ouvrir, `${base}/reglages/mise-en-route/${e}`)
        await Promise.all([page.waitForURL((u) => !u.pathname.endsWith(`/${e}`), { timeout: 60_000 }), page.locator('form.mer-form button[type="submit"]').click()])
        const erreur = await page.locator('.err-msg').count()
        if (erreur) throw new Error(`${e} : ${await page.locator('.err-msg').first().innerText()}`)
      }
      const apres = await hypotheses()
      if (apres !== avant) throw new Error('les hypothèses ont changé alors que rien n’a été touché')
      await verifierOuvert(page, ouvrir, `${base}/reglages/mise-en-route`)
      const confirmees = await page.locator('.mer-etape :text("Confirmée le")').count()
      if (confirmees !== 6) throw new Error(`${confirmees} étapes confirmées sur 6`)
    },
  },
  {
    nom: 'une ligne s’ajoute et se retire sans code à taper',
    ecrans: ['telephone'],
    async verifier(page, { base, ouvrir }) {
      await verifierOuvert(page, ouvrir, `${base}/reglages/mise-en-route/a-venir`)
      const lignes = () => page.locator('.mer-ligne').count()
      const n = await lignes()
      await page.getByRole('button', { name: 'Ajouter un dépôt' }).click()
      if ((await lignes()) !== n + 1) throw new Error('la ligne ne s’ajoute pas')
      await page.locator('.mer-ligne').last().getByRole('button', { name: 'Retirer' }).click()
      if ((await lignes()) !== n) throw new Error('la ligne ne se retire pas')
    },
  },
]
