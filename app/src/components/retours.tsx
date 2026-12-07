'use client'
// Retours de l'interface, pour tous les écrans à la fois (audit UI du 7 déc. 2026, lot 1) :
// - un bouton qui envoie un formulaire montre qu'il travaille (data-envoi) et refuse le deuxième toucher ;
// - le message d'une action (?ok= / ?erreur=) devient un bandeau flottant, en bas, qui ne pousse rien ;
// - après une action, la page reprend la position qu'elle avait ; le message quitte l'adresse ;
// - « Annuler » défait tout de suite ce que l'action vient d'inscrire au journal.
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { annulerDerniereAction } from '@/app/reglages/actions'

const CLE = 'boussole-envoi'
const DUREE_OK = 6000

type Envoi = { chemin: string; y: number; journal: number; t: number }
type Bandeau = { type: 'ok' | 'erreur'; texte: string; annulable: boolean; depuis: number }

function lireEnvoi(): Envoi | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(CLE) ?? 'null') as Envoi | null
    return v && Date.now() - v.t < 60_000 ? v : null
  } catch {
    return null
  }
}

function libererBoutons() {
  for (const el of document.querySelectorAll('[data-envoi]')) {
    el.removeAttribute('data-envoi')
    el.removeAttribute('aria-busy')
  }
}

/** Tient la page à la hauteur notée pendant 1,5 s : le routeur remonte parfois en haut et le contenu arrive par
 * morceaux (squelette, puis page). Un geste de la personne (molette, toucher, touche) arrête tout de suite. */
function garderPosition(y: number) {
  const fin = performance.now() + 1500
  let fini = false
  const arreter = () => {
    fini = true
    for (const t of ['wheel', 'touchstart', 'keydown']) removeEventListener(t, arreter)
  }
  for (const t of ['wheel', 'touchstart', 'keydown']) addEventListener(t, arreter, { passive: true })
  const pas = () => {
    if (fini) return
    if (Math.abs(scrollY - y) > 2) scrollTo({ top: y })
    if (performance.now() < fin) requestAnimationFrame(pas)
    else arreter()
  }
  requestAnimationFrame(pas)
}

export function Retours({ dernierJournal }: { dernierJournal: number }) {
  const chemin = usePathname()
  const sp = useSearchParams()
  const [bandeau, setBandeau] = useState<Bandeau | null>(null)
  const journal = useRef(dernierJournal)
  journal.current = dernierJournal

  // Envoi d'un formulaire : bouton en cours, deuxième envoi bloqué, position et journal notés.
  useEffect(() => {
    const avant = (ev: SubmitEvent) => {
      const form = ev.target as HTMLFormElement
      if (form.hasAttribute('data-sans-envoi')) return
      if (form.hasAttribute('data-envoi')) {
        ev.preventDefault()
        ev.stopImmediatePropagation()
        return
      }
      form.setAttribute('data-envoi', '')
      const bouton = (ev.submitter as HTMLElement | null) ?? form.querySelector<HTMLElement>('button[type=submit],button:not([type])')
      bouton?.setAttribute('data-envoi', '')
      bouton?.setAttribute('aria-busy', 'true')
      try {
        sessionStorage.setItem(CLE, JSON.stringify({ chemin: location.pathname, y: scrollY, journal: journal.current, t: Date.now() } satisfies Envoi))
      } catch {}
      // Filet : un envoi qui ne change pas d'adresse libère son bouton après 15 s.
      window.setTimeout(libererBoutons, 15_000)
    }
    document.addEventListener('submit', avant, true)
    return () => document.removeEventListener('submit', avant, true)
  }, [])

  // Nouvelle adresse : les boutons sont libérés ; un message d'action devient un bandeau.
  const cle = `${chemin}?${sp.toString()}`
  useEffect(() => {
    libererBoutons()
    const ok = sp.get('ok')
    const erreur = sp.get('erreur')
    if (!ok && !erreur) return
    const envoi = lireEnvoi()
    setBandeau({
      type: erreur ? 'erreur' : 'ok',
      texte: (erreur ?? ok)!,
      annulable: !erreur && !sp.get('annule') && !!envoi && journal.current > envoi.journal,
      depuis: envoi?.journal ?? journal.current,
    })
    // Le message quitte l'adresse : il ne revient pas si on rafraîchit ou si on partage le lien.
    const u = new URL(location.href)
    u.searchParams.delete('ok')
    u.searchParams.delete('erreur')
    u.searchParams.delete('annule')
    history.replaceState(history.state, '', u.pathname + u.search + u.hash)
    // La page reprend sa position quand l'action ramène au même écran, sans ancre.
    if (envoi && envoi.chemin === chemin && !location.hash) garderPosition(envoi.y)
    try {
      sessionStorage.removeItem(CLE)
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cle])

  useEffect(() => {
    if (bandeau?.type !== 'ok') return
    const t = window.setTimeout(() => setBandeau(null), bandeau.annulable ? DUREE_OK + 2000 : DUREE_OK)
    return () => window.clearTimeout(t)
  }, [bandeau])

  return (
    <div className="b-bandeau-zone" aria-live="polite">
      {bandeau && (
        <div className={`b-bandeau${bandeau.type === 'erreur' ? ' is-erreur' : ''}`} role={bandeau.type === 'erreur' ? 'alert' : 'status'} data-bandeau={bandeau.type}>
          <span className="b-bandeau-icone" aria-hidden="true">{bandeau.type === 'erreur' ? '!' : '✓'}</span>
          <p className="b-bandeau-texte">{bandeau.texte}</p>
          {bandeau.annulable && (
            <form action={annulerDerniereAction}>
              <input type="hidden" name="depuis" value={bandeau.depuis} />
              <input type="hidden" name="retour" value={chemin} />
              <button className="b-bandeau-btn" type="submit">Annuler</button>
            </form>
          )}
          <button className="b-bandeau-fermer" type="button" onClick={() => setBandeau(null)} aria-label="Fermer le message">
            ×
          </button>
        </div>
      )}
    </div>
  )
}
