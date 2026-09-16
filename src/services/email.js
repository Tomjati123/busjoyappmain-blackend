const nodemailer = require('nodemailer');

let transporter;

const getTransporter = () => {
  if (transporter) return transporter;

  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    const error = new Error('SMTP is not configured');
    error.code = 'SMTP_NOT_CONFIGURED';
    throw error;
  }

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: String(SMTP_PORT || 587) === '465',
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });

  return transporter;
};

exports.sendPasswordResetEmail = async ({ to, resetUrl }) => {
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  await getTransporter().sendMail({
    from,
    to,
    subject: 'เปลี่ยนรหัสผ่าน Bus Joy',
    text: `มีการขอเปลี่ยนรหัสผ่านบัญชี Bus Joy\n\nเปิดลิงก์นี้เพื่อสร้างรหัสผ่านใหม่ (ลิงก์ใช้ได้ 15 นาที):\n${resetUrl}\n\nหากคุณไม่ได้เป็นผู้ขอ สามารถละเว้นอีเมลนี้ได้`,
    html: `<p>มีการขอเปลี่ยนรหัสผ่านบัญชี Bus Joy</p><p><a href="${resetUrl}">คลิกเพื่อสร้างรหัสผ่านใหม่</a></p><p>ลิงก์นี้ใช้ได้ 15 นาที หากคุณไม่ได้เป็นผู้ขอ สามารถละเว้นอีเมลนี้ได้</p>`,
  });
};
