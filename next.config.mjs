/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
  poweredByHeader: false,
  async headers() {
    return [
      // E4N aday ekranı takvimi kendi sayfasında açar. Yalnız bu yollar, yalnız E4N'den çerçevelenebilir.
      ...['/e4n/:path*', '/randevu/:path*'].map((source) => ({
        source,
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self' https://event4network.com https://www.event4network.com" },
        ],
      })),
      { source: '/((?!e4n$|e4n/|randevu/).*)', headers: [{ key: 'X-Frame-Options', value: 'DENY' }] },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Randevu yönetim linklerindeki gizli anahtar başka siteye sızmasın.
          { key: 'Referrer-Policy', value: 'same-origin' },
        ],
      },
    ];
  },
};

export default nextConfig;
