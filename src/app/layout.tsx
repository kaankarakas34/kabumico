import './globals.css';
import { ThemeToggle } from '../components/client.tsx';
import type { Metadata } from 'next';
import { Bitcount_Prop_Double, Geist_Mono, Space_Grotesk } from 'next/font/google';

// Kayıtlı seçim yoksa cihazın teması kullanılır. Boyamadan önce çalıştığı için açılışta renk sıçraması olmaz.
const themeScript = `(function(){var t;try{t=localStorage.getItem("theme")}catch(e){}if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.setAttribute("data-theme",t)})()`;

const sans = Space_Grotesk({ subsets: ['latin', 'latin-ext'], variable: '--font-space' });
const mono = Geist_Mono({ subsets: ['latin', 'latin-ext'], variable: '--font-geist-mono' });
const logo = Bitcount_Prop_Double({ subsets: ['latin'], variable: '--font-bitcount', adjustFontFallback: false });

export const metadata: Metadata = {
  title: 'kabumi.co',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" className={`${sans.variable} ${mono.variable} ${logo.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="relative">
        <ThemeToggle />
        {children}
      </body>
    </html>
  );
}
