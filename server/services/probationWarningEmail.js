const nodemailer = require('nodemailer');

async function sendProbationWarningEmail({ email, studentName, termCode }) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_FROM) {
    console.warn('Probation warning email not sent: SMTP is not configured.');
    return false;
  }

  try {
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER
        ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS
          }
        : undefined,
      connectionTimeout: 10000,
      socketTimeout: 15000
    });

    await transport.sendMail({
      from: process.env.SMTP_FROM,
      to: email,
      subject: 'GUC Advising System — Academic Probation Warning',
      text: `Dear ${studentName},

Our academic records indicate that you have been placed on academic probation for two consecutive semesters, including ${termCode}.

Please contact your academic advisor as soon as possible to discuss your academic progress and the steps needed to improve your standing.

If you have questions, please contact the GUC Advising Administration.

Best regards,
GUC Advising Administration`
    });

    console.log(`Probation warning email sent to ${email} for ${termCode}.`);
    return true;
  } catch (error) {
    console.error('Probation warning email failed:', error.message);
    return false;
  }
}

module.exports = { sendProbationWarningEmail };