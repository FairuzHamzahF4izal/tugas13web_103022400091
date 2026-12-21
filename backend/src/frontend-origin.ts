export function frontendOrigin(value: string | undefined, production: boolean) {
  // Tunggu domain frontend saat deploy pertama.
  if (!value?.trim()) return production ? false : 'http://localhost:5173';
  const url = new URL(value.trim());
  if (production && url.protocol !== 'https:') {
    throw new Error('FRONTEND_URL production harus menggunakan HTTPS');
  }
  return url.origin;
}
