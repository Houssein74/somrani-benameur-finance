// Outil local : lit tous les relevés d'un dossier avec les lecteurs de Boussole et vérifie chaque solde au cent.
// Rien n'est écrit nulle part. N'affiche que le format, les 4 derniers chiffres, la période et les totaux ;
// --detail <fichier> affiche aussi les opérations d'un seul relevé.
//   node lire-releves.mjs "C:\…\Statements"
import fs from 'node:fs'
import path from 'node:path'
import { extraire, genreDe } from '../src/lib/ingestion/contenu'
import { reconnaitre } from '../src/lib/ingestion/lecteurs'
import { balance, controler } from '../src/lib/ingestion/controle'

const $ = (c: number | null) => (c == null ? '—' : (c / 100).toFixed(2))

function fichiers(d: string): string[] {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? fichiers(path.join(d, e.name)) : [path.join(d, e.name)]))
}

async function main() {
  const args = process.argv.slice(2)
  const iDetail = args.indexOf('--detail')
  const detail = iDetail >= 0 ? args.splice(iDetail, 2)[1] : null
  const racine = args[0]
  if (!racine) throw new Error('Usage : lire-releves <dossier> [--detail <fichier>]')
  const liste = detail ? [detail] : fichiers(racine).sort()
  let ok = 0, ko = 0, inconnus = 0
  for (const f of liste) {
    const nom = path.relative(racine, f) || f
    const octets = new Uint8Array(fs.readFileSync(f))
    const genre = genreDe(f, '', octets)
    try {
      const contenu = await extraire(genre, octets, path.basename(f))
      const l = reconnaitre(contenu)
      if (!l) {
        inconnus++
        console.log(`?  ${nom} : format non reconnu (${genre})`)
        continue
      }
      const r = l.lire(contenu)
      const cs = controler(r)
      const bon = balance(cs)
      bon ? ok++ : ko++
      console.log(`${bon ? 'OK' : 'KO'} ${nom} [${l.id}] ${r.dateReleve}`)
      for (const [i, c] of cs.entries()) {
        const cl = r.comptes[i]
        console.log(`     ··${c.derniers4} ${cl.type} ${cl.periode.debut}→${cl.periode.fin} ${c.nbOperations} op. ouverture ${$(c.ouvertureCents)} + ${$(c.sommeCents)} = ${$(c.clotureCents)} écart ${$(c.ecartCents)}`)
        if (detail) for (const o of cl.operations) console.log(`        ${o.dateOperation} ${$(o.montantCents).padStart(11)} ${o.carte4 ? '··' + o.carte4 + ' ' : ''}${o.description}${o.deviseOrigine ? ` (${o.deviseOrigine} ${$(o.montantOrigineCents ?? null)})` : ''}`)
      }
      for (const a of r.avertissements) console.log(`     ! ${a}`)
    } catch (e) {
      ko++
      console.log(`KO ${nom} : ${(e as Error).message}`)
    }
  }
  console.log(`\n${ok} relevé(s) balancent, ${ko} en erreur, ${inconnus} format(s) non reconnu(s).`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
