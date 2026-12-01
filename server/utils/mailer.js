import nodemailer from "nodemailer";

const getTransporter = () => {
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const host = process.env.SMTP_HOST?.trim() || (user?.endsWith("@gmail.com") ? "smtp.gmail.com" : "");
  const port = Number(process.env.SMTP_PORT) || 587;

  if (!host || !user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
};

export const isEmailConfigured = () => {
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const host = process.env.SMTP_HOST?.trim() || (user?.endsWith("@gmail.com") ? "smtp.gmail.com" : "");
  return Boolean(host && user && pass);
};

export const sendPasswordResetEmail = async (toEmail, fullName, code) => {
  const transporter = getTransporter();

  if (!transporter) {
    if (process.env.NODE_ENV !== "production") {
      console.log(`📧 [DEV] Password reset code for ${toEmail}: ${code}`);
      return { sent: true, devFallback: true };
    }
    return { sent: false, configured: false };
  }

  const fromAddress = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim();

  await transporter.sendMail({
    from: `"DormMart" <${fromAddress}>`,
    to: toEmail,
    subject: "DormMart Password Reset Code",
    text: `Hi ${fullName || "there"},\n\nYour DormMart password reset code is: ${code}\n\nThis code expires in 15 minutes. If you did not request a password reset, you can safely ignore this email.`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px;">
        <h2 style="color: #0f2744; margin: 0 0 12px;">DormMart Password Reset</h2>
        <p style="color: #475569; font-size: 14px; line-height: 1.5;">
          Hi ${fullName || "there"},<br/>
          Use the 6-digit verification code below to set a new password for your DormMart account:
        </p>
        <div style="background: #f1f5f9; border-radius: 12px; padding: 16px; text-align: center; margin: 20px 0;">
          <span style="font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #0f2744;">${code}</span>
        </div>
        <p style="color: #64748b; font-size: 12px; line-height: 1.5;">
          This code expires in <strong>15 minutes</strong>. If you did not request this, please ignore this email.
        </p>
      </div>
    `,
  });

  return { sent: true, configured: true };
};
