// C3, les trois prochains mois : l'écran part d'aujourd'hui, dit jusqu'où vont les relevés, montre les intérêts de la
// marge et tient sur un téléphone.
const ROUTE = '/analyses/tresorerie'

export default [
  {
    nom: 'trois prochains mois : relevés jusqu’au, intérêts de la marge, rien ne déborde',
    async verifier(page, { base, ouvrir, debordement, ecran }) {
      const { statut, erreurs } = await ouvrir(page, `${base}${ROUTE}`)
      if (statut !== 200 || erreurs.length) throw new Error(`statut ${statut} ; ${erreurs.join(' ; ')}`)
      const texte = await page.locator('main').innerText()
      if (!/Relevés jusqu’au \d/.test(texte)) throw new Error('« Relevés jusqu’au <date> » absent')
      if (!/à partir d’aujourd’hui/.test(texte)) throw new Error('la prévision ne dit pas qu’elle part d’aujourd’hui')
      if (!/Intérêts de la marge/.test(texte)) throw new Error('aucun intérêt de la marge dans les éléments prévus')
      if (await page.locator('main table').count()) throw new Error('un tableau reste sur l’écran (il déborde sur téléphone)')
      const d = await debordement(page)
      if (d) throw new Error(`débordement sur ${ecran} : ${d.total} px pour ${d.largeur} ; ${d.fautifs.join(', ')}`)
    },
  },
]
