// C6, Notre plan : sans plan, l'écran propose de le figer ; une fois figé, titre qui conclut, un graphique réel cumulé
// contre plan cumulé, le passage des 12 derniers mois au plan, « Refaire le plan ». Aucun texte au futur, rien ne déborde.
const ROUTE = '/analyses/plan'
const FUTUR = /pas encore comptés|sera comparé|deviendra|seront/

async function lire(page, { base, ouvrir }) {
  const { statut, erreurs } = await ouvrir(page, `${base}${ROUTE}`)
  if (statut !== 200 || erreurs.length) throw new Error(`statut ${statut} ; ${erreurs.join(' ; ')}`)
  return page.locator('main').innerText()
}

export default [
  {
    nom: 'notre plan : figer, puis suivi cumulé et passage ligne par ligne',
    async verifier(page, ctx) {
      let texte = await lire(page, ctx)
      if (FUTUR.test(texte)) throw new Error(`texte au futur ou périmé : « ${texte.match(FUTUR)[0]} »`)
      const figer = page.getByRole('button', { name: 'Figer le plan' })
      // La démo n'a pas de plan au départ ; le premier écran (téléphone) le fige, le second le trouve figé.
      if (await figer.count()) {
        if (!/Aucun plan figé/.test(texte)) throw new Error('sans plan, le titre ne dit pas qu’il n’y en a pas')
        if (!/Le plan, si vous le figez aujourd’hui/.test(texte)) throw new Error('sans plan, l’aperçu des cibles manque')
        await Promise.all([page.waitForURL(/ok=/, { timeout: 60_000 }), figer.click()])
        texte = await lire(page, ctx)
      }
      if (!/^Plan du |^Le plan (tient|prend du retard)/m.test(texte)) throw new Error('le titre ne conclut pas sur le plan figé')
      if (!/Réel cumulé contre plan cumulé/.test(texte) || !(await page.locator('main svg[role="img"]').count())) throw new Error('le graphique réel cumulé contre plan cumulé manque')
      if (!/Des 12 derniers mois au plan de \d{4}/.test(texte) || !/Écart entre les 12 mois mesurés et la première année du plan/.test(texte)) throw new Error('le passage ligne par ligne manque')
      if (!(await page.getByRole('button', { name: 'Refaire le plan' }).count())) throw new Error('« Refaire le plan » manque')
      if (FUTUR.test(texte)) throw new Error(`texte au futur ou périmé : « ${texte.match(FUTUR)[0]} »`)
      const d = await ctx.debordement(page)
      if (d) throw new Error(`débordement sur ${ctx.ecran} : ${d.total} px pour ${d.largeur} ; ${d.fautifs.join(', ')}`)
    },
  },
]
