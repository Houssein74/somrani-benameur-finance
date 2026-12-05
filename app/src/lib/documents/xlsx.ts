// Un classeur Excel (.xlsx) minimal : une feuille par élément, en-tête en gras, montants en dollars, liens relatifs
// vers les pièces rangées à côté du classeur (formule LIEN_HYPERTEXTE).
import { zip } from './zip'

export type Cellule = string | number | null | { lien: string; texte: string }
export type Feuille = { nom: string; lignes: Cellule[][]; colonnesMontant?: number[]; largeurs?: number[] }

const xml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')

function colonne(i: number): string {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

function feuilleXml(f: Feuille): string {
  const lignes = f.lignes
    .map((l, r) => {
      const cs = l
        .map((v, c) => {
          const ref = `${colonne(c)}${r + 1}`
          const style = r === 0 ? 1 : f.colonnesMontant?.includes(c) && typeof v === 'number' ? 2 : 0
          if (v == null || v === '') return ''
          if (typeof v === 'number') return `<c r="${ref}" s="${style}"><v>${v}</v></c>`
          if (typeof v === 'object') return `<c r="${ref}" t="str" s="3"><f>HYPERLINK("${xml(v.lien.replace(/"/g, ''))}","${xml(v.texte.replace(/"/g, ''))}")</f><v>${xml(v.texte)}</v></c>`
          return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xml(v)}</t></is></c>`
        })
        .join('')
      return `<row r="${r + 1}">${cs}</row>`
    })
    .join('')
  const larg = (f.largeurs ?? []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${larg ? `<cols>${larg}</cols>` : ''}<sheetData>${lignes}</sheetData></worksheet>`
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;$&quot;"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf fontId="2" applyFont="1"/></cellXfs></styleSheet>`

/** Nom de feuille Excel : 31 caractères au plus, sans : \ / ? * [ ]. */
const nomFeuille = (n: string) => n.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31) || 'Feuille'

export function classeur(feuilles: Feuille[]): Buffer {
  const fs_ = feuilles.map((f) => ({ ...f, nom: nomFeuille(f.nom) }))
  const entrees = [
    {
      nom: '[Content_Types].xml',
      donnees: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${fs_.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    },
    { nom: '_rels/.rels', donnees: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    {
      nom: 'xl/workbook.xml',
      donnees: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${fs_.map((f, i) => `<sheet name="${xml(f.nom)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    },
    {
      nom: 'xl/_rels/workbook.xml.rels',
      donnees: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${fs_.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${fs_.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    { nom: 'xl/styles.xml', donnees: STYLES },
    ...fs_.map((f, i) => ({ nom: `xl/worksheets/sheet${i + 1}.xml`, donnees: feuilleXml(f) })),
  ]
  return zip(entrees)
}
