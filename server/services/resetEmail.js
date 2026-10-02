const nodemailer = require('nodemailer');
async function sendResetEmail({ email, code }) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_FROM) {
    if (process.env.NODE_ENV !== 'production') {
      console.log(`\n========================================\n[DEV / LOCAL] Password Reset OTP for ${email}: ${code}\n========================================\n`);
      return;
    }
    throw new Error('Configure SMTP_HOST and SMTP_FROM');
  }
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    connectionTimeout: 10000, socketTimeout: 15000
  });
  await transport.sendMail({ from: process.env.SMTP_FROM, to: email, subject: 'GUC account password reset',
    text: `Your one-time password is ${code}. It expires in 10 minutes and can only be used once. If you did not request a reset, ignore this email.` });
}
module.exports = sendResetEmail;
