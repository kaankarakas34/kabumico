import './globals.css';
import { ThemeToggle } from '../components/client.tsx';
import type { Metadata } from 'next';
import { Bitcount_Prop_Double, Geist_Mono, Space_Grotesk } from 'next/font/google';

// Kayıtlı seçim yoksa cihazın teması kullanılır. Boyamadan önce çalıştığı için açılışta renk sıçraması olmaz.
const themeScript = `(function(){var t;try{t=localStorage.getItem("theme")}catch(e){}if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.setAttribute("data-theme",t)})()`;

const sans = Space_Grotesk({ subsets: ['latin', 'latin-ext'], variable: '--font-space' });
const mono = Geist_Mono({ subsets: ['latin', 'latin-ext'], variable: '--font-geist-mono' });
const logo = Bitcount_Prop_Double({ subsets: ['latin'], variable: '--font-bitcount', adjustFontFallback: false });

// Başka bir sitenin içinde açıldığında açık tema kullanılır ve sayfa yüksekliği dışarı bildirilir (globals.css: data-embed).
const embedScript = `(function(){if(window.self===window.top)return;var d=document.documentElement;d.setAttribute("data-embed","");d.setAttribute("data-theme","light");addEventListener("DOMContentLoaded",function(){new ResizeObserver(function(){parent.postMessage({kabumiHeight:Math.ceil(document.body.getBoundingClientRect().height)},"*")}).observe(document.body)})})()`;

export const metadata: Metadata = {
  title: 'kabumi.co',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" className={`${sans.variable} ${mono.variable} ${logo.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script dangerouslySetInnerHTML={{ __html: embedScript }} />
      </head>
      <body className="relative">
        <ThemeToggle />
        {children}
      </body>
    </html>
  );
}
