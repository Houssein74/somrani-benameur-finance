'use client'
// Zone de dépôt : glisser-déposer ou « Choisir des fichiers », plusieurs à la fois, un envoi par fichier
// (avec sa progression). La lecture continue sur le serveur de la maison si on quitte l'écran.
// Un fichier reçu quitte cette liste : son état à jour (lu, à vérifier, publié) est dans « Derniers dépôts ».
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'

let compteur = 0
import { Icone } from './ui'

type Envoi = { cle: number; nom: string; pct: number; etat: 'envoi' | 'recu' | 'deja' | 'erreur'; message?: string }

function envoyer(f: File, progres: (pct: number) => void): Promise<{ recus?: { id?: string; deja?: boolean; erreur?: string }[]; erreur?: string }> {
  return new Promise((ok, ko) => {
    const x = new XMLHttpRequest()
    x.open('POST', '/api/depot')
    x.upload.onprogress = (e) => e.lengthComputable && progres(Math.round((e.loaded / e.total) * 100))
    x.onload = () => {
      try {
        ok(JSON.parse(x.responseText))
      } catch {
        ko(new Error(`Réponse inattendue (${x.status})`))
      }
    }
    x.onerror = () => ko(new Error('Connexion perdue'))
    const fd = new FormData()
    fd.append('fichiers', f, f.name)
    x.send(fd)
  })
}

export function ZoneDepot() {
  const router = useRouter()
  const entree = useRef<HTMLInputElement>(null)
  const [dessus, setDessus] = useState(false)
  const [envois, setEnvois] = useState<Envoi[]>([])

  async function deposer(fichiers: FileList | File[]) {
    const liste = [...fichiers]
    if (!liste.length) return
    const cles = liste.map(() => ++compteur)
    setEnvois((e) => [...e, ...liste.map((f, i) => ({ cle: cles[i], nom: f.name, pct: 0, etat: 'envoi' as const }))])
    const maj = (i: number, v: Partial<Envoi>) => setEnvois((e) => e.map((x) => (x.cle === cles[i] ? { ...x, ...v } : x)))
    const enlever = (i: number) => setEnvois((e) => e.filter((x) => x.cle !== cles[i]))
    for (const [i, f] of liste.entries()) {
      try {
        const r = await envoyer(f, (pct) => maj(i, { pct }))
        const recu = r.recus?.[0]
        if (r.erreur || recu?.erreur) maj(i, { etat: 'erreur', message: r.erreur ?? recu?.erreur })
        else if (recu?.deja) maj(i, { etat: 'deja', pct: 100 })
        else {
          maj(i, { etat: 'recu', pct: 100 })
          setTimeout(() => enlever(i), 1500)
        }
      } catch (e) {
        maj(i, { etat: 'erreur', message: (e as Error).message })
      }
      router.refresh()
    }
  }

  return (
    <div>
      <div
        className={`b-drop${dessus ? ' is-over' : ''}`}
        style={{ padding: 16 }}
        onDragOver={(e) => {
          e.preventDefault()
          setDessus(true)
        }}
        onDragLeave={() => setDessus(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDessus(false)
          void deposer(e.dataTransfer.files)
        }}
      >
        <div className="note b-muted">Relevés, factures, reçus, polices : PDF, captures, Excel ou CSV, plusieurs à la fois. Glissez-les ici ou :</div>
        <button type="button" className="b-btn b-btn--pri b-btn--block" onClick={() => entree.current?.click()}>
          <Icone nom="fichier" />
          Choisir des fichiers
        </button>
        <input
          ref={entree}
          type="file"
          multiple
          hidden
          accept=".pdf,.csv,.xlsx,.xls,image/*,application/pdf,text/csv"
          onChange={(e) => {
            if (e.target.files) void deposer(e.target.files)
            e.target.value = ''
          }}
        />
        <div className="note b-muted">Pixel : Partager › Boussole depuis la banque, Fichiers ou Gmail. iPhone : Choisir des fichiers, puis Photos ou Fichiers.</div>
      </div>
      {envois.length > 0 && (
        <ul className="b-card" style={{ listStyle: 'none', margin: '12px 0 0', padding: '4px 16px' }} aria-live="polite">
          {envois.map((e) => (
            <li key={e.cle} className={`b-file${e.etat === 'recu' || e.etat === 'deja' ? ' is-done' : e.etat === 'erreur' ? ' is-error' : ''}`}>
              <span className="b-ic">
                <Icone nom={e.etat === 'erreur' ? 'alerte' : e.etat === 'deja' ? 'egal' : e.etat === 'recu' ? 'check' : 'fichier'} />
              </span>
              <div>
                <div className="b-name">{e.nom}</div>
                {e.etat === 'envoi' ? (
                  <div className="b-prog" role="progressbar" aria-label="Envoi" aria-valuenow={e.pct} aria-valuemin={0} aria-valuemax={100}>
                    <i style={{ width: `${e.pct}%` }} />
                  </div>
                ) : (
                  <div className="b-what">{e.etat === 'recu' ? 'Reçu : suivez sa lecture dans « Derniers dépôts »' : e.etat === 'deja' ? 'Déjà reçu : ignoré' : `Non envoyé : ${e.message}`}</div>
                )}
              </div>
              <span className="note b-muted b-num">{e.etat === 'envoi' ? `${e.pct} %` : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
