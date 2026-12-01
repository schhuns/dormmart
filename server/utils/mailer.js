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
    connectionTimeout: 7000,
    greetingTimeout: 7000,
    socketTimeout: 10000,
  });
};

export const isEmailConfigured = () => {
  if (process.env.BREVO_API_KEY?.trim()) return true;
  if (process.env.RESEND_API_KEY?.trim()) return true;
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const host = process.env.SMTP_HOST?.trim() || (user?.endsWith("@gmail.com") ? "smtp.gmail.com" : "");
  return Boolean(host && user && pass);
};

export const sendPasswordResetEmail = async (toEmail, fullName, code) => {
  const htmlContent = `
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
  `;

  // 1. Prefer HTTPS Email API (Brevo — sends to any email using your Gmail without needing a custom domain)
  const brevoApiKey = process.env.BREVO_API_KEY?.trim();
  if (brevoApiKey) {
    const senderEmail = process.env.BREVO_FROM?.trim() || process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim();
    if (!senderEmail) {
      throw new Error("BREVO_FROM or SMTP_FROM email address is required");
    }
    const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": brevoApiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: { name: "DormMart", email: senderEmail },
        to: [{ email: toEmail, name: fullName || "DormMart User" }],
        subject: "DormMart Password Reset Code",
        htmlContent,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Brevo API error (${resp.status}): ${errText}`);
    }
    return { sent: true, configured: true, provider: "brevo" };
  }

  // 2. HTTPS Email API (Resend)
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  if (resendApiKey) {
    const fromEmail = process.env.RESEND_FROM?.trim() || process.env.SMTP_FROM?.trim() || "DormMart <onboarding@resend.dev>";
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject: "DormMart Password Reset Code",
        html: htmlContent,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Resend API error (${resp.status}): ${errText}`);
    }
    return { sent: true, configured: true, provider: "resend" };
  }

  // 2. Fallback to SMTP (with fast timeouts so proxy never hits 504)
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
    html: htmlContent,
  });

  return { sent: true, configured: true, provider: "smtp" };
};
