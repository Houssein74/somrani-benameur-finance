// Vérifications d'écran du chantier C8 (mots et portes) de la revue du 6 décembre.
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

// Les termes de la colonne de gauche du plan (§5 C8) : aucun ne doit rester dans un texte rendu.
const TERMES = [
  ['Flux de trésorerie', /flux de trésorerie/i],
  ['Résultat', /résultat/i],
  ['Pont', /\bPont\b/],
  ['Réconciliation', /réconciliation/i],
  ['Plan de redressement', /plan de redressement/i],
  ['Trésorerie 90 jours', /trésorerie 90/i],
  ['Hypothèses', /hypothèse/i],
  ['Insights', /\bInsights?\b/],
  ['« app · »', /(^|[\s«])app ·/],
  ['« sur 1 mois »', /complets sur 1 mois/],
]

// Les onglets (et Réglages, ouvert d'un toucher depuis Aujourd'hui) : chaque écran doit être à deux touchers au plus de l'un d'eux.
const RACINES = ['/', '/deposer', '/transactions', '/analyses', '/patrimoine', '/reglages']
// Écrans qui ne s'ouvrent que par un lien reçu (pas par la navigation) : la règle des deux touchers ne s'y applique pas.
const PAR_LIEN = ['/reglages/pre-remplir']
// Les anciennes adresses et celle où elles mènent.
const ANCIENNES = [
  ['/analyses/chalet', '/analyses/immeubles?bien=chalet'],
  ['/analyses/duplex?pour=x', '/analyses/immeubles?pour=x&bien=duplex'],
  ['/patrimoine/retraite', '/patrimoine/simulateur?question=retraite'],
  ['/patrimoine/chalet', '/patrimoine/simulateur?question=chalet'],
  ['/patrimoine/renouvellement', '/patrimoine/simulateur?question=renouvellement'],
  ['/patrimoine/etudes', '/patrimoine/simulateur?question=etudes'],
]

/** Les écrans de l'app (pages sans paramètre), comme le lanceur. */
function ecrans() {
  const res = []
  const parcourir = (dossier, url) => {
    for (const e of readdirSync(dossier, { withFileTypes: true })) {
      if (e.isDirectory()) parcourir(path.join(dossier, e.name), `${url}/${e.name}`)
      else if (e.name === 'page.tsx') res.push(url || '/')
    }
  }
  parcourir(path.join(APP, 'src/app'), '')
  return res.filter((r) => !r.includes('[')).sort()
}

const ouvrirOk = async (page, ouvrir, url) => {
  const { statut, erreurs } = await ouvrir(page, url)
  if (statut !== 200 || erreurs.length) throw new Error(`${url} : réponse ${statut} ${erreurs.join(' ; ')}`)
}

export default [
  {
    nom: 'aucun mot de jargon dans le texte rendu des écrans',
    async verifier(page, { base, ouvrir }) {
      const trouves = []
      for (const r of ecrans()) {
        const { statut } = await ouvrir(page, base + r)
        if (statut !== 200) continue // les anciennes adresses redirigent ; le lanceur vérifie déjà les réponses
        const texte = await page.evaluate(() => {
          const attributs = [...document.querySelectorAll('[aria-label],[title],[placeholder]')].map((e) => [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder')].filter(Boolean).join(' '))
          return `${document.title}\n${document.body.innerText}\n${attributs.join('\n')}`
        })
        for (const [terme, rx] of TERMES) {
          const m = texte.match(new RegExp(`.{0,40}${rx.source}.{0,40}`, rx.flags))
          if (m) trouves.push(`${r} « ${terme} » : ${m[0].replace(/\s+/g, ' ')}`)
        }
      }
      if (trouves.length) throw new Error(trouves.join('\n  '))
    },
  },
  {
    nom: 'chaque écran est à deux touchers au plus de son onglet',
    ecrans: ['telephone'],
    async verifier(page, { base, ouvrir }) {
      const pages = new Set(ecrans())
      const estUnEcran = (p) => pages.has(p) || /^\/deposer\/[^/]+$/.test(p) // une fiche de document a une adresse à paramètre
      const atteints = new Set(RACINES)
      let front = [...RACINES]
      for (let toucher = 1; toucher <= 2; toucher++) {
        const suivant = []
        for (const r of front) {
          await ouvrir(page, base + r)
          // Les liens visibles de l'écran ouvert (la barre d'onglets mène aux racines, déjà comptées).
          const liens = await page.evaluate(() => [...document.querySelectorAll('main a[href], a.icon-btn[href]')].map((a) => a.getAttribute('href')))
          for (const h of liens) {
            if (!h?.startsWith('/')) continue
            const p = h.split(/[?#]/)[0].replace(/\/$/, '') || '/'
            if (!atteints.has(p) && estUnEcran(p)) {
              atteints.add(p)
              suivant.push(h.split('#')[0])
            }
          }
        }
        front = suivant
      }
      const loin = ecrans().filter((r) => !atteints.has(r) && !PAR_LIEN.includes(r) && !ANCIENNES.some(([a]) => a.split('?')[0] === r))
      if (loin.length) throw new Error(`à plus de deux touchers : ${loin.join(', ')}`)
    },
  },
  {
    nom: 'sur téléphone, aucun tableau coupé ni à faire défiler de côté',
    ecrans: ['telephone'],
    async verifier(page, { base, ouvrir }) {
      const trouves = []
      for (const r of ecrans()) {
        const { statut } = await ouvrir(page, base + r)
        if (statut !== 200) continue
        const pb = await page.evaluate(() =>
          [...document.querySelectorAll('main table')]
            .filter((t) => t.offsetParent !== null) // tableau visible (Comparatif montre sa pile sur téléphone)
            .flatMap((t) => {
              const largeur = t.getBoundingClientRect().width
              let parent = t.parentElement
              while (parent && parent !== document.body) {
                if (parent.scrollWidth > parent.clientWidth + 1 && /auto|scroll|hidden/.test(getComputedStyle(parent).overflowX)) return [`${t.className || 'table'} dans ${parent.className || parent.tagName} (${Math.round(largeur)} px)`]
                parent = parent.parentElement
              }
              return largeur > window.innerWidth ? [`${t.className || 'table'} (${Math.round(largeur)} px)`] : []
            }),
        )
        if (pb.length) trouves.push(`${r} : ${pb.join(', ')}`)
      }
      if (trouves.length) throw new Error(trouves.join('\n  '))
    },
  },
  {
    nom: 'les anciennes adresses mènent au bon écran',
    ecrans: ['ordinateur'],
    async verifier(page, { base, ouvrir }) {
      for (const [ancienne, nouvelle] of ANCIENNES) {
        await ouvrirOk(page, ouvrir, base + ancienne)
        const u = new URL(page.url())
        const attendu = new URL(base + nouvelle)
        const memes = u.pathname === attendu.pathname && [...attendu.searchParams].every(([k, v]) => u.searchParams.get(k) === v)
        if (!memes) throw new Error(`${ancienne} mène à ${u.pathname}${u.search}, attendu ${nouvelle}`)
      }
    },
  },
  {
    nom: '« Ce mois-ci » part du flux, comme Vue d’ensemble et Entrées et sorties',
    ecrans: ['ordinateur'],
    async verifier(page, { base, ouvrir }) {
      await ouvrirOk(page, ouvrir, `${base}/`)
      const texte = await page.locator('#rep-mois').innerText()
      // D'autres essais ajoutent des opérations : le mois peut n'avoir encore aucune phrase. Si elle est là, elle part du flux.
      if (/dépensé/.test(texte) && !(await page.locator('#rep-mois [data-flux]').count())) throw new Error(`la phrase du mois ne porte pas data-flux : ${texte}`)
      if (await page.locator('[data-resultat]').count()) throw new Error('la phrase du mois part encore du résultat')
    },
  },
  {
    nom: 'Nos immeubles : un sélecteur, chaque immeuble sur le même écran',
    async verifier(page, { base, ouvrir }) {
      for (const bien of ['chalet', 'duplex']) {
        await ouvrirOk(page, ouvrir, `${base}/analyses/immeubles?bien=${bien}`)
        const choisi = await page.locator('.b-seg--liens a[aria-current="page"]').getAttribute('href')
        if (!choisi?.endsWith(`bien=${bien}`)) throw new Error(`${bien} : le sélecteur montre ${choisi}`)
      }
    },
  },
  {
    nom: 'une étiquette « estimé » s’explique au toucher',
    async verifier(page, { base, ouvrir }) {
      await ouvrirOk(page, ouvrir, `${base}/`)
      const b = page.locator('main button.b-tag--estime').first()
      if (!(await b.count())) throw new Error('aucune étiquette « estimé » touchable sur l’accueil')
      await b.click()
      const bulle = page.locator('.b-tag-bulle:popover-open')
      if (!(await bulle.count())) throw new Error('la bulle d’explication ne s’ouvre pas')
      const texte = await bulle.first().innerText()
      if (!/Estimé :/.test(texte)) throw new Error(`explication inattendue : ${texte}`)
    },
  },
]
