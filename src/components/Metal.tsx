// Saat düğmeleri (metal). Görünüm globals.css içindeki .metal-* sınıflarındadır.

/** Kasanın üstündeki basmalı düğme; <button className="metal-top"> içine konur. */
export function TopPusher() {
  return (
    <>
      <span aria-hidden="true" className="metal-cap" />
      <span aria-hidden="true" className="metal-collar" />
    </>
  );
}

/** Kasanın yanındaki düğme; className="metal-side metal-left|metal-right" taşıyan düğme ya da linkin içine konur. */
export function SidePusher({ side }: { side: 'left' | 'right' }) {
  const cap = <span aria-hidden="true" className="metal-cap" />;
  const collar = <span aria-hidden="true" className="metal-collar" />;
  return side === 'left' ? <>{cap}{collar}</> : <>{collar}{cap}</>;
}

/** Düğmenin içindeki yuvarlak tuş. */
export function Knob({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`metal-knob ${className}`} />;
}
