import nodemailer from 'nodemailer';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatEventDateShort(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    try {
      return new Date(y, m - 1, d).toLocaleDateString('id-ID', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return s;
    }
  }
  return s;
}

export function isValidEmail(raw) {
  const clean = String(raw || '').trim();
  return !/[\r\n]/.test(clean) && EMAIL_RE.test(clean);
}

export function getMailerStatus() {
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  const resendKey = String(process.env.RESEND_API_KEY || '').trim();
  const mailFrom = String(process.env.MAIL_FROM || '').trim();

  if (resendKey && mailFrom) {
    return { configured: true, provider: 'resend', sender: mailFrom };
  }
  if (smtpUser && smtpPass) {
    return { configured: true, provider: 'smtp', sender: mailFrom || smtpUser };
  }
  if (resendKey) {
    return { configured: true, provider: 'resend', sender: 'onboarding@resend.dev' };
  }
  return { configured: false, provider: null, sender: null };
}

function buildBrandedHtml({ subject, body, inquiry }) {
  const safeSubject = escapeHtml(subject);
  const safeTopic = escapeHtml(inquiry?.topic_label || 'Permintaan & Reservasi');
  const safeDate = inquiry?.event_date ? escapeHtml(formatEventDateShort(inquiry.event_date)) : '';
  const safeGuests = inquiry?.guests
    ? escapeHtml(/^\d+$/.test(String(inquiry.guests).trim()) ? `${inquiry.guests} orang` : inquiry.guests)
    : '';
  const refId = inquiry?.id ? `#INQ-${String(inquiry.id).padStart(3, '0')}` : '';

  const paragraphs = String(body || '')
    .trim()
    .split(/\n{2,}/)
    .map(
      (block) =>
        `<p style="margin:0 0 14px;color:#1f2329;font-size:15px;line-height:1.65;">${escapeHtml(block).replace(/\n/g, '<br />')}</p>`
    )
    .join('');

  const metaBits = [
    safeTopic ? `<strong>Kategori:</strong> ${safeTopic}` : '',
    safeDate ? `<strong>Tanggal:</strong> ${safeDate}` : '',
    safeGuests ? `<strong>Estimasi:</strong> ${safeGuests}` : '',
  ]
    .filter(Boolean)
    .join(' &nbsp;·&nbsp; ');

  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${safeSubject}</title>
  </head>
  <body style="margin:0;padding:24px 12px;background:#f5f2ec;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e7e2d9;">
      <tr>
        <td style="background:#111114;padding:22px 28px;border-bottom:4px solid #ea580c;">
          <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#fdba74;font-weight:700;">Semampire Coffee · Jakarta Selatan</div>
          <div style="margin-top:6px;font-size:20px;font-weight:800;color:#ffffff;letter-spacing:-0.02em;">${safeSubject}</div>
          ${refId ? `<div style="margin-top:6px;font-size:12px;color:#a1a1aa;">Referensi Tiket: ${escapeHtml(refId)}</div>` : ''}
        </td>
      </tr>
      ${
        metaBits
          ? `<tr>
        <td style="background:#faf8f4;padding:12px 28px;border-bottom:1px solid #eee9df;font-size:12.5px;color:#57534e;">
          ${metaBits}
        </td>
      </tr>`
          : ''
      }
      <tr>
        <td style="padding:26px 28px 18px;">
          ${paragraphs}
        </td>
      </tr>
      <tr>
        <td style="background:#faf8f4;padding:16px 28px;border-top:1px solid #eee9df;font-size:12px;color:#78716c;line-height:1.5;">
          <strong style="color:#111114;">Semampire Coffee</strong><br />
          Blok M Coffee Trailer (Jl. Palatehan II) · Wisma Subud Cilandak<br />
          Balas langsung email ini untuk melanjutkan percakapan dengan tim kami.
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendInquiryReplyEmail({ to, subject, body, inquiry }) {
  const cleanTo = String(to || '').trim();
  const cleanSubject = String(subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
  const cleanBody = String(body || '').trim().slice(0, 5000);

  if (!isValidEmail(cleanTo)) {
    const err = new Error('Alamat email penerima tidak valid.');
    err.statusCode = 400;
    throw err;
  }
  if (!cleanSubject || !cleanBody) {
    const err = new Error('Subjek dan isi balasan wajib diisi.');
    err.statusCode = 400;
    throw err;
  }

  const status = getMailerStatus();
  if (!status.configured) {
    const err = new Error(
      'Pengiriman email langsung belum dikonfigurasi. Tambahkan SMTP_USER & SMTP_PASS (Gmail App Password) di Vercel Environment Variables.'
    );
    err.statusCode = 503;
    err.code = 'EMAIL_NOT_CONFIGURED';
    throw err;
  }

  const html = buildBrandedHtml({ subject: cleanSubject, body: cleanBody, inquiry });
  const fromName = String(process.env.MAIL_FROM_NAME || 'Semampire Coffee').replace(/[\r\n"<>]+/g, '').trim();

  if (status.provider === 'resend') {
    const resendKey = String(process.env.RESEND_API_KEY || '').trim();
    const fromHeader = status.sender.includes('<') ? status.sender : `${fromName} <${status.sender}>`;
    const replyTo = String(process.env.MAIL_REPLY_TO || '').trim() || undefined;
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [cleanTo],
        reply_to: replyTo,
        subject: cleanSubject,
        text: cleanBody,
        html,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data.message || `Gagal mengirim email lewat Resend (HTTP ${response.status}).`);
      err.statusCode = 502;
      throw err;
    }
    return { provider: 'resend', messageId: data.id || null, sender: status.sender };
  }

  // SMTP (defaults to Gmail SSL port 465)
  const host = String(process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || 465);
  const secure = process.env.SMTP_SECURE !== undefined ? process.env.SMTP_SECURE === 'true' : port === 465;
  const user = String(process.env.SMTP_USER || '').trim();
  const rawPass = String(process.env.SMTP_PASS || '').trim();
  const pass = host.toLowerCase().includes('gmail.com') ? rawPass.replace(/\s+/g, '') : rawPass;
  const fromEmail = String(process.env.MAIL_FROM || user).trim();
  const fromHeader = fromEmail.includes('<') ? fromEmail : `"${fromName}" <${fromEmail}>`;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  const info = await transporter.sendMail({
    from: fromHeader,
    to: cleanTo,
    replyTo: String(process.env.MAIL_REPLY_TO || user).trim(),
    subject: cleanSubject,
    text: cleanBody,
    html,
  });

  return { provider: 'smtp', messageId: info.messageId || null, sender: fromEmail };
}
