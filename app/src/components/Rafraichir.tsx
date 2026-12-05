'use client'
// Tant que des documents sont en lecture, l'écran se met à jour seul toutes les 2 secondes.
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

export function Rafraichir({ actif }: { actif: boolean }) {
  const router = useRouter()
  useEffect(() => {
    if (!actif) return
    const t = setInterval(() => router.refresh(), 2000)
    return () => clearInterval(t)
  }, [actif, router])
  return null
}
