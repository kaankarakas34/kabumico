// Posta kutusunu denemek için:  node scripts/deneme-posta.mjs alici@ornek.com
// Şifre ekrana yazılmaz, hiçbir yere kaydedilmez.
import readline from 'node:readline';
import nodemailer from 'nodemailer';

const to = process.argv[2];
const user = process.env.SMTP_USER || 'randevu@kabumi.co';
if (!to) {
  console.log('Kullanım: node scripts/deneme-posta.mjs alici@ornek.com');
  process.exit(1);
}

const prompt = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
const pass = await new Promise((resolve) => {
  prompt.question(`${user} şifresi (yazarken görünmez), sonra Enter: `, resolve);
  prompt._writeToOutput = () => {};
});
prompt.close();
console.log('\nGönderiliyor...');

try {
  await nodemailer
    .createTransport({ host: 'mail.spacemail.com', port: 465, secure: true, auth: { user, pass: pass.trim() } })
    .sendMail({
      from: { name: 'E4N', address: user },
      to,
      subject: 'Deneme: kabumi.co randevu e-postası',
      text: 'Merhaba,\n\nBu bir deneme postasıdır. Geldiyse randevu@kabumi.co gönderimi çalışıyor.\n',
    });
  console.log(`Gönderildi: ${to}. Gelen kutusunda yoksa spam klasörüne bak.`);
} catch (error) {
  console.log(`Gönderilemedi: ${error.message}`);
  process.exitCode = 1;
}
