const nodemailer = require('nodemailer');

async function sendAppointmentEmail({ email, title, message, deliveryKey }) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_FROM) {
    throw Object.assign(new Error('Appointment email requires SMTP configuration.'), { deliveryCode: 'SMTP_NOT_CONFIGURED' });
  }
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    connectionTimeout: 10000, socketTimeout: 15000
  });
  const result = await transport.sendMail({
    from: process.env.SMTP_FROM, to: email, subject: `GUC Advising — ${title}`, text: message,
    messageId: `<${deliveryKey}@appointments.guc.edu.eg>`
  });
  if (!result.accepted?.length) throw new Error('The email was not accepted by the SMTP server.');
}

module.exports = { sendAppointmentEmail };
