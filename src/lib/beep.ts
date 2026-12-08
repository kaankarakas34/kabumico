// Dijital saatin kısa "dit" sesi. Ses dosyası yok; tarayıcıda üretilir.
let context: AudioContext | undefined;

export function beep() {
  try {
    context ??= new AudioContext();
    void context.resume();
    const start = context.currentTime;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.type = 'square';
    tone.frequency.value = 4096;
    volume.gain.setValueAtTime(0.05, start);
    volume.gain.setValueAtTime(0.05, start + 0.06);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.075);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + 0.08);
  } catch {
    // Ses kapalı ya da desteklenmiyorsa buton yine çalışır.
  }
}
