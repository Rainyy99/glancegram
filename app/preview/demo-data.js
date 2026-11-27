/**
 * Offline demo data for the browser preview — used ONLY when the real
 * backend is not reachable, so the preview always shows something.
 * Mirrors exactly what GET /api/digest returns for backend/fixtures.
 * In the preview UI this mode is clearly labeled "offline demo data".
 */
export const DEMO_ITEMS = [
  {
    id: 'demo:101',
    chatId: -1001234567890,
    chatTitle: 'GlanceGram Demo',
    senderName: 'Sari',
    text: 'Invoice kemarin gimana? Udah dikirim ke klien?',
    preview: 'Invoice kemarin gimana? Udah dikirim ke klien?',
    date: '2026-11-27T03:00:00.000Z',
    needsReply: true,
    draft: 'Baik, saya cek dulu ya. Saya kabari lagi sebentar lagi dengan jawabannya.',
  },
  {
    id: 'demo:103',
    chatId: -1001234567890,
    chatTitle: 'GlanceGram Demo',
    senderName: 'Rina',
    text: 'Meeting besok pindah ke jam 10 ya, jangan lupa',
    preview: 'Meeting besok pindah ke jam 10 ya, jangan lupa',
    date: '2026-11-27T03:10:00.000Z',
    needsReply: false,
    draft: 'Siap, noted — jam 10.00 saya usahakan hadir/cek. Makasih infonya, Rina.',
  },
  {
    id: 'demo:102',
    chatId: -1001234567890,
    chatTitle: 'GlanceGram Demo',
    senderName: 'Budi',
    text: 'PR udah gw merge, deploy jam 3 sore ini ya',
    preview: 'PR udah gw merge, deploy jam 3 sore ini ya',
    date: '2026-11-27T03:05:00.000Z',
    needsReply: false,
    draft: 'Siap, noted — jam 3 saya usahakan hadir/cek. Makasih infonya, Budi.',
  },
  {
    id: 'demo:104',
    chatId: -1001234567890,
    chatTitle: 'GlanceGram Demo',
    senderName: 'Budi',
    text: 'Makasih banyak buat bantuannya kemarin!',
    preview: 'Makasih banyak buat bantuannya kemarin!',
    date: '2026-11-27T03:15:00.000Z',
    needsReply: false,
    draft: 'Sama-sama! Senang bisa membantu.',
  },
];
