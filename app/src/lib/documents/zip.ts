// Un écrivain ZIP minimal (méthode « deflate », noms en UTF-8), sans dépendance : sert à l'export fiscal et au classeur Excel.
import zlib from 'node:zlib'

export type Entree = { nom: string; donnees: Uint8Array | string; date?: Date }

function dateDos(d: Date): { heure: number; jour: number } {
  return {
    heure: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    jour: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  }
}

export function zip(entrees: Entree[]): Buffer {
  const morceaux: Buffer[] = []
  const central: Buffer[] = []
  let decalage = 0
  const vus = new Set<string>()
  for (const e of entrees) {
    let nom = e.nom.replace(/\\/g, '/').replace(/^\/+/, '')
    // Deux fichiers au même nom : le second reçoit un suffixe.
    for (let i = 2; vus.has(nom); i++) nom = e.nom.replace(/(\.[^./]+)?$/, ` (${i})$1`)
    vus.add(nom)
    const brut = typeof e.donnees === 'string' ? Buffer.from(e.donnees, 'utf8') : Buffer.from(e.donnees)
    const comprime = zlib.deflateRawSync(brut, { level: 6 })
    const crc = zlib.crc32(brut) >>> 0
    const n = Buffer.from(nom, 'utf8')
    const { heure, jour } = dateDos(e.date ?? new Date())
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6) // noms en UTF-8
    local.writeUInt16LE(8, 8)
    local.writeUInt16LE(heure, 10)
    local.writeUInt16LE(jour, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(comprime.length, 18)
    local.writeUInt32LE(brut.length, 22)
    local.writeUInt16LE(n.length, 26)
    local.writeUInt16LE(0, 28)
    morceaux.push(local, n, comprime)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(20, 4)
    c.writeUInt16LE(20, 6)
    c.writeUInt16LE(0x0800, 8)
    c.writeUInt16LE(8, 10)
    c.writeUInt16LE(heure, 12)
    c.writeUInt16LE(jour, 14)
    c.writeUInt32LE(crc, 16)
    c.writeUInt32LE(comprime.length, 20)
    c.writeUInt32LE(brut.length, 24)
    c.writeUInt16LE(n.length, 28)
    c.writeUInt32LE(decalage, 42)
    central.push(c, n)
    decalage += local.length + n.length + comprime.length
  }
  const tailleCentral = central.reduce((x, b) => x + b.length, 0)
  const fin = Buffer.alloc(22)
  fin.writeUInt32LE(0x06054b50, 0)
  fin.writeUInt16LE(vus.size, 8)
  fin.writeUInt16LE(vus.size, 10)
  fin.writeUInt32LE(tailleCentral, 12)
  fin.writeUInt32LE(decalage, 16)
  return Buffer.concat([...morceaux, ...central, fin])
}
