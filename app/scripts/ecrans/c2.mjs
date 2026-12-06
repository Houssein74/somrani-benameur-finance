// Chantier C2 (chiffres mesurés) : vérifications d'écran sur la famille fictive, dont le relevé Visa d'août 2026 manque.
async function ouvrirSansErreur(page, ouvrir, url) {
  const { statut, erreurs } = await ouvrir(page, url)
  if (statut !== 200 || erreurs.length) throw new Error(`${url} : ${statut} ${erreurs.join(' ; ')}`)
}

export default [
  {
    nom: 'le chiffre vedette porte la mention du relevé manquant (Vue d’ensemble, Flux, Budget)',
    ecrans: ['telephone'],
    async verifier(page, { base, ouvrir }) {
      for (const r of ['/ensemble', '/analyses/flux', '/analyses/budget', '/analyses/revenus', '/analyses/reconciliation']) {
        await ouvrirSansErreur(page, ouvrir, base + r)
        const texte = await page.locator('.b-fiab').first().textContent({ timeout: 5_000 }).catch(() => null)
        if (!texte || !/il manque .*août 2026/.test(texte)) throw new Error(`${r} : mention de fiabilité absente ou muette (${texte})`)
      }
    },
  },
  {
    nom: 'un seul chiffre vedette au-dessus de la ligne de flottaison (Vue d’ensemble, Flux)',
    async verifier(page, { base, ouvrir }) {
      for (const r of ['/ensemble', '/analyses/flux']) {
        await ouvrirSansErreur(page, ouvrir, base + r)
        const n = await page.evaluate(() => {
          const h = window.innerHeight
          const visibles = [...document.querySelectorAll('.chiffre, .kpi b, .chiffre-moyen')].filter((el) => {
            const b = el.getBoundingClientRect()
            return b.height > 0 && b.top < h
          })
          return visibles.length
        })
        if (n !== 1) throw new Error(`${r} : ${n} chiffres vedettes visibles en haut de l’écran`)
        // Le second chiffre (revenus moins dépenses) est replié sous « Comprendre l'écart ».
        const ouvert = await page.evaluate(() => [...document.querySelectorAll('details.b-douvient')].some((d) => d.open))
        if (ouvert) throw new Error(`${r} : « Comprendre l’écart » est ouvert d’office`)
      }
    },
  },
  {
    nom: 'le mois incomplet est hachuré (Vue d’ensemble, Flux)',
    async verifier(page, { base, ouvrir }) {
      for (const r of ['/ensemble', '/analyses/flux']) {
        await ouvrirSansErreur(page, ouvrir, base + r)
        const hachure = await page.locator('path[fill^="url(#g-hachures"]').count()
        if (hachure < 1) throw new Error(`${r} : aucun mois hachuré`)
      }
    },
  },
]
