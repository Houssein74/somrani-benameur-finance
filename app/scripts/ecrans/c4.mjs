// Vérifications d'écran du chantier C4 (Aujourd'hui et détecteurs) de la revue du 6 décembre.
const verifierOuvert = async (page, ouvrir, url) => {
  const { statut, erreurs } = await ouvrir(page, url)
  if (statut !== 200 || erreurs.length) throw new Error(`${url} : réponse ${statut} ${erreurs.join(' ; ')}`)
}

export default [
  {
    nom: 'le montant « à gagner » est le même sur l’accueil et sur Insights',
    ecrans: ['ordinateur'],
    async verifier(page, { base, ouvrir }) {
      await verifierOuvert(page, ouvrir, `${base}/`)
      const accueil = await page.locator('[data-a-gagner]').first().getAttribute('data-a-gagner')
      await verifierOuvert(page, ouvrir, `${base}/insights`)
      const insights = await page.locator('[data-a-gagner]').first().getAttribute('data-a-gagner')
      if (accueil == null || insights == null) throw new Error('montant « à gagner » introuvable')
      if (accueil !== insights) throw new Error(`accueil ${accueil} ≠ Insights ${insights}`)
    },
  },
  {
    nom: 'les deux premières réponses de l’accueil sont visibles sans défiler',
    ecrans: ['telephone'],
    async verifier(page, { base, ouvrir }) {
      await verifierOuvert(page, ouvrir, `${base}/`)
      for (const id of ['#rep-mois', '#rep-trajectoire']) {
        const bloc = page.locator(`section:has(${id})`)
        const r = await bloc.boundingBox()
        if (!r) throw new Error(`${id} absent`)
        const hauteur = page.viewportSize().height
        if (r.y + r.height > hauteur) throw new Error(`${id} finit à ${Math.round(r.y + r.height)} px, sous les ${hauteur} px de l’écran`)
      }
    },
  },
  {
    nom: 'aucun score visible hors de « Pourquoi ? »',
    async verifier(page, { base, ouvrir }) {
      for (const url of ['/', '/insights']) {
        await verifierOuvert(page, ouvrir, base + url)
        // Le texte visible, sans les panneaux « Pourquoi ? » (fermés par défaut).
        const visible = await page.evaluate(() => document.body.innerText)
        if (/score\s*\d|\(\d,\d\d\)/i.test(visible)) throw new Error(`${url} : un score est visible hors de « Pourquoi ? »`)
        if (/repassent chaque matin/.test(visible)) throw new Error(`${url} : l’ancien texte sur les détecteurs est encore là`)
      }
    },
  },
]
