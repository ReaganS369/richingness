import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Richingness — Give every rupee a purpose',
    short_name: 'Richingness',
    description: 'Local-first envelope budgeting. Plan every rupee, spend from categories, and sync across devices when you want to.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#11150F',
    theme_color: '#11150F',
    categories: ['finance', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ],
    shortcuts: [
      { name: 'History', url: '/?tab=transactions' },
      { name: 'Bills & recurring', url: '/?tab=recurring' }
    ]
  };
}
