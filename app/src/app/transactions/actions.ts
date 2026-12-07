'use server'
// Transactions : corriger une ligne (et ses semblables, ou la règle de son marchand), la marquer comme transfert, la séparer.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { bd } from '@/lib/db'
import { idMembreCourant } from '@/lib/identite'
import { corriger, marquerTransfert, separer, type Portee } from '@/lib/transactions'

/** Revient au journal avec les mêmes filtres ; seuls des paramètres connus sont gardés. */
function retour(f: FormData, o: { ok?: string; erreur?: string }, garderOp = true): never {
  const garde = new URLSearchParams()
  const avant = new URLSearchParams(String(f.get('retour') ?? ''))
  for (const k of ['q', 'mois', 'compte', 'nature', 'categorie', 'bien', 'marchand', 'du', 'au', 'n', ...(garderOp ? ['op'] : [])]) {
    const v = avant.get(k)
    if (v) garde.set(k, v)
  }
  for (const [k, v] of Object.entries(o)) if (v) garde.set(k, v)
  revalidatePath('/', 'layout')
  redirect(`/transactions?${garde}${garderOp ? '#op' : ''}`)
}

async function qui(): Promise<string> {
  const id = await idMembreCourant()
  if (!id) throw new Error('Membre non reconnu.')
  return id
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Échec de l’enregistrement.')

export async function corrigerAction(f: FormData) {
  const membre = await qui()
  const portee = String(f.get('portee') ?? 'une') as Portee
  let n = 0
  try {
    n = corriger(
      bd(),
      { id: String(f.get('id') ?? ''), categorieId: String(f.get('categorie') ?? '') || null, bienId: String(f.get('bien') ?? '') || null, portee: ['une', 'semblables', 'regle'].includes(portee) ? portee : 'une' },
      membre,
    )
  } catch (e) {
    retour(f, { erreur: message(e) })
  }
  retour(f, { ok: portee === 'regle' ? `Enregistré : ${n} opération(s), et les prochaines de ce marchand aussi.` : `Enregistré : ${n} opération(s) corrigée(s).` })
}

export async function transfertAction(f: FormData) {
  const membre = await qui()
  try {
    marquerTransfert(bd(), String(f.get('id') ?? ''), membre)
  } catch (e) {
    retour(f, { erreur: message(e) })
  }
  retour(f, { ok: 'Marquée comme transfert : elle ne compte plus ni en revenu ni en dépense.' })
}

const cents = (v: FormDataEntryValue | null) => {
  const t = String(v ?? '').replace(/\s/g, '').replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  return Math.round(Number(t) * 100)
}

export async function separerAction(f: FormData) {
  const membre = await qui()
  const parts: { montantCents: number; categorieId: string }[] = []
  for (let i = 1; i <= 4; i++) {
    const c = String(f.get(`cat${i}`) ?? '')
    const m = String(f.get(`montant${i}`) ?? '').trim()
    if (!m && !c) continue
    const v = cents(m)
    if (v == null || v <= 0 || !c) retour(f, { erreur: `Part ${i} : un montant positif (par exemple 52,30) et une catégorie.` })
    parts.push({ montantCents: v, categorieId: c })
  }
  try {
    separer(bd(), String(f.get('id') ?? ''), parts, membre)
  } catch (e) {
    retour(f, { erreur: message(e) })
  }
  retour(f, { ok: `Séparée en ${parts.length} parts. L’original reste visible dans le journal des modifications.` }, false)
}
