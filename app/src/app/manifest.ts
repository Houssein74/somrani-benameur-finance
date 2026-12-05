import type { MetadataRoute } from 'next'

// Application installable (Pixel : « Ajouter à l'écran d'accueil ») et cible du partage Android :
// Partager › Boussole envoie les fichiers à /partage.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Boussole',
    short_name: 'Boussole',
    description: 'Les finances de la famille, à deux.',
    lang: 'fr-CA',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f4f6f5',
    theme_color: '#0d1410',
    icons: [
      { src: '/icones/boussole-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icones/boussole-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icones/boussole-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    share_target: {
      action: '/partage',
      method: 'POST',
      enctype: 'multipart/form-data',
      params: {
        title: 'titre',
        files: [{ name: 'fichiers', accept: ['application/pdf', 'image/*', 'text/csv', '.csv', '.xlsx', '.xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] }],
      },
    },
  } as MetadataRoute.Manifest
}
