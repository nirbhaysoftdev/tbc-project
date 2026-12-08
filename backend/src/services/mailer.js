// src/services/mailer.js
// SMTP transport for portal@trillionbusinesscommunity.com
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { logActivity } = require('./activityLog');
const { getSignupNotifyRecipients } = require('./signupNotifySettings');

let cachedTransport = null;

// ── Company identity (appears on invoices and statements) ─────────────────────
// Legal name and address are confirmed by the business. The registration
// number is still outstanding. Each value can be overridden from .env without
// touching this file.
const COMPANY = {
  legalName: process.env.COMPANY_LEGAL_NAME || 'TBC GLOBAL MANAGEMENT LLC',
  address:   process.env.COMPANY_ADDRESS    || 'Sharjah Media City, Sharjah, UAE',
  regNumber: process.env.COMPANY_REG_NUMBER || '',
  vatNumber: process.env.COMPANY_VAT_NUMBER || '',
  vatNote:   process.env.COMPANY_VAT_NOTE   || '',
  email:     process.env.SMTP_FROM_EMAIL    || 'portal@trillionbusinesscommunity.com',
  website:   process.env.COMPANY_WEBSITE    || 'trillionbusinesscommunity.com',
};

// ── Brand logo ────────────────────────────────────────────────────────────────
// Embedded by Content-ID rather than linked, so it renders even where a client
// blocks remote images. Falls back to the wordmark when the asset is missing,
// so a missing file can never stop an email going out.
const LOGO_PATH = path.join(__dirname, '..', 'assets', 'tbc-logo.png');
const LOGO_CID = 'tbc-logo';

let logoExists = null;
function hasLogo() {
  if (logoExists === null) {
    try {
      logoExists = fs.existsSync(LOGO_PATH);
      if (!logoExists) console.warn(`mailer: logo not found at ${LOGO_PATH}, falling back to wordmark`);
    } catch {
      logoExists = false;
    }
  }
  return logoExists;
}

function logoAttachment() {
  return hasLogo()
    ? [{ filename: 'tbc-logo.png', path: LOGO_PATH, cid: LOGO_CID, contentDisposition: 'inline' }]
    : [];
}

const eur = (n) => `€ ${Number(n || 0).toLocaleString('en-IE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const longDate = (d) => new Date(d || Date.now()).toLocaleDateString('en-GB', {
  day: 'numeric', month: 'long', year: 'numeric',
});

/**
 * Document reference derived from the record it belongs to: unique without a
 * counter, and stable if the same email is ever resent.
 */
function documentNumber(prefix, recordId, date) {
  const year = new Date(date || Date.now()).getFullYear();
  const suffix = String(recordId || '').replace(/-/g, '').slice(0, 6).toUpperCase();
  return `TBC-${prefix}-${year}-${suffix || 'PENDING'}`;
}

function getTransport() {
  if (cachedTransport) return cachedTransport;
  const {
    SMTP_HOST,
    SMTP_PORT = '465',
    SMTP_SECURE = 'true',
    SMTP_USER,
    SMTP_PASSWORD,
  } = process.env;

  // A transport that renders the message and returns it instead of sending
  // it. Set SMTP_TRANSPORT=json to run the real templates - the attachments,
  // the escaping, the whole shell - with nothing leaving the machine. That is
  // what the announcement tests send through, so they assert on the actual
  // email rather than on a stub that could agree with a broken template.
  //
  // Absent in production, where SMTP_TRANSPORT is simply not set. It is also
  // useful locally: the API boots and queues mail with no credentials.
  if (process.env.SMTP_TRANSPORT === 'json') {
    cachedTransport = nodemailer.createTransport({ jsonTransport: true });
    return cachedTransport;
  }

  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD) {
    throw new Error('SMTP credentials missing. Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD in .env');
  }

  cachedTransport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: SMTP_SECURE === 'true',
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
    // The full SMTP conversation includes recipient addresses - keep it out of
    // production logs.
    logger: process.env.NODE_ENV !== 'production',
    debug: process.env.NODE_ENV !== 'production',
  });
  return cachedTransport;
}

// Every outbound email funnels through here, so this is also where the
// activity feed records it - both the sends and the failures.
async function sendMail({ to, subject, html, text, replyTo, attachments = [] }) {
  const from = `"${process.env.SMTP_FROM_NAME || 'TBC'}" <${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`;
  const recipients = Array.isArray(to) ? to.join(', ') : to;
  try {
    const info = await getTransport().sendMail({
      from, to, subject, html, text,
      // `from` always stays the portal address - sending as a member would be
      // a spoofed sender and would fail SPF/DMARC at the recipient. `replyTo`
      // is how a reply reaches the member instead. Omitted entirely when not
      // given, so every existing caller is unaffected.
      ...(replyTo ? { replyTo } : {}),
      attachments: [...logoAttachment(), ...attachments],
    });
    logActivity({
      type:        'EMAIL_SENT',
      title:       subject || '(no subject)',
      description: `To ${recipients}`,
      metadata:    { to: recipients, subject, messageId: info?.messageId || null,
                     attachments: attachments.length },
    });
    return info;
  } catch (err) {
    logActivity({
      type:        'EMAIL_FAILED',
      status:      'FAILED',
      title:       subject || '(no subject)',
      description: `To ${recipients} - ${err.message}`,
      metadata:    { to: recipients, subject, error: err.message },
    });
    throw err;
  }
}

// ── Shared brand shell ─────────────────────────
function shell({ title, intro, bodyHtml, footerNote }) {
  return `
  <!doctype html>
  <html>
    <body style="margin:0;padding:0;background:#0b0f19;font-family:'Helvetica Neue',Arial,sans-serif;color:#e6e8ee;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0f19;padding:40px 20px;">
        <tr>
          <td align="center">
            <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:linear-gradient(180deg,#12172a,#0b0f19);border:1px solid rgba(200,168,75,0.25);border-radius:16px;padding:36px 40px;">
              <tr>
                <td align="center" style="padding-bottom:20px;">
                  ${hasLogo()
                    ? `<img src="cid:${LOGO_CID}" width="84" height="84" alt="Trillion Business Community"
                         style="display:block;width:84px;height:84px;border:0;outline:none;margin:0 auto 12px;" />`
                    : ''}
                  <div style="font-size:12px;letter-spacing:3px;color:#c8a84b;font-weight:600;">TRILLION BUSINESS COMMUNITY</div>
                </td>
              </tr>
              <tr>
                <td style="font-family:Georgia,serif;font-size:24px;color:#fff;padding-bottom:8px;">${title}</td>
              </tr>
              <tr>
                <td style="font-size:14px;line-height:1.6;color:#aab0c0;padding-bottom:20px;">
                  ${intro}
                </td>
              </tr>
              <tr>
                <td style="padding:4px 0 20px;">${bodyHtml}</td>
              </tr>
              <tr>
                <td style="font-size:12px;color:#5c6479;padding-top:24px;border-top:1px solid rgba(255,255,255,0.05);">
                  ${footerNote || 'This is an automated message from Trillion Business Community.'}
                </td>
              </tr>
            </table>
            <div style="font-size:11px;color:#5c6479;padding-top:16px;">© ${new Date().getFullYear()} Trillion Business Community</div>
          </td>
        </tr>
      </table>
    </body>
  </html>`;
}

function goldButton(href, label) {
  return `
    <a href="${href}" style="display:inline-block;padding:12px 26px;border-radius:10px;background:#c8a84b;color:#0b0f19;font-weight:700;text-decoration:none;letter-spacing:0.5px;">
      ${label}
    </a>`;
}

function detailRow(label, value) {
  return `
    <tr>
      <td style="padding:6px 12px 6px 0;color:#7a819a;font-size:13px;">${label}</td>
      <td style="padding:6px 0;color:#e6e8ee;font-size:13px;">${value}</td>
    </tr>`;
}

// ── Free-form broadcast email (admin-written) ──
// Lets an admin send anything in the house style with no code change - the
// admin panel's "Email Communication" composer is the only caller. Body
// paragraphs are split on blank lines so the sender can write plain text.
function customEmailHtml({ name, heading, intro, bodyText, ctaLabel, ctaUrl }) {
  const paragraphs = String(bodyText || '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<div style="font-size:14px;line-height:1.6;color:#aab0c0;padding-top:12px;">${p.replace(/\n/g, '<br/>')}</div>`)
    .join('');

  const greeting = `
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;">
      Hi ${name || 'there'},
    </div>`;

  const cta = ctaUrl
    ? `<div style="text-align:center;padding-top:22px;">${goldButton(ctaUrl, ctaLabel || 'Open')}</div>`
    : '';

  return shell({
    title: heading || 'A message from TBC',
    intro: intro || 'A message from the Trillion Business Community team.',
    bodyHtml: `${greeting}${paragraphs}${cta}`,
    footerNote: `Sent by ${COMPANY.legalName}.`,
  });
}

/** One recipient of a broadcast. The worker calls this once per row. */
async function sendCustomBroadcastEmail({ to, name, subject, heading, intro, bodyText, ctaLabel, ctaUrl }) {
  return sendMail({
    to,
    subject,
    html: customEmailHtml({ name, heading, intro, bodyText, ctaLabel, ctaUrl }),
    text: `Hi ${name || 'there'},\n\n${bodyText}${ctaUrl ? `\n\n${ctaLabel || 'Open'}: ${ctaUrl}` : ''}`,
  });
}

// ── OTP (existing) ─────────────────────────────
function otpEmailHtml({ code, expiresMinutes }) {
  const body = `
    <div style="text-align:center;">
      <div style="display:inline-block;padding:18px 28px;border-radius:14px;background:rgba(200,168,75,0.12);border:1px solid rgba(200,168,75,0.35);font-family:'Courier New',monospace;font-size:34px;letter-spacing:12px;color:#c8a84b;font-weight:700;">
        ${code}
      </div>
    </div>
    <div style="font-size:13px;color:#7a819a;padding-top:20px;">
      This code expires in <strong style="color:#c8a84b;">${expiresMinutes} minutes</strong>.
    </div>`;
  return shell({
    title: 'Verify your email',
    intro: 'Use the one-time code below to confirm your email address and continue your membership application.',
    bodyHtml: body,
    footerNote: "If you didn't request this code, you can safely ignore this email.",
  });
}

async function sendOtpEmail(email, code, expiresMinutes = 10) {
  return sendMail({
    to: email,
    subject: `Your TBC verification code: ${code}`,
    text: `Your TBC email verification code is ${code}. It expires in ${expiresMinutes} minutes.`,
    html: otpEmailHtml({ code, expiresMinutes }),
  });
}

// ── Welcome / pending review (to the user) ─────
function welcomePendingHtml({ name }) {
  const body = `
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;">
      Hi ${name || 'there'}, thank you for applying to join <strong style="color:#c8a84b;">Trillion Business Community</strong>.
    </div>
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;padding-top:12px;">
      Your membership is now in <strong style="color:#c8a84b;">pending review</strong>. Our team will verify your details and notify you by email as soon as your membership is approved. You won't have full portal access until then.
    </div>`;
  return shell({
    title: 'Application received',
    intro: 'We have received your membership application and it is now under review.',
    bodyHtml: body,
    footerNote: "You will receive another email as soon as our team completes the review.",
  });
}

async function sendWelcomePendingEmail(user) {
  return sendMail({
    to: user.email,
    subject: 'Your TBC membership application is under review',
    text: `Hi ${user.name || ''}, thank you for applying to join Trillion Business Community. Your membership is pending admin review - we will email you as soon as it is approved.`,
    html: welcomePendingHtml({ name: user.name }),
  });
}

// ── Approval (to the user) ─────────────────────
function accountApprovedHtml({ name, loginUrl, walletEnabled = true }) {
  const walletLine = walletEnabled
    ? 'Your wallet is now active and you have full access to the member portal, community, and deal room.'
    : 'You now have access to the member portal and community. Your wallet has not been enabled yet - your account manager can activate it when ready.';
  const body = `
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;">
      Hi ${name || 'there'}, congratulations - your membership at Trillion Business Community has been <strong style="color:#c8a84b;">approved</strong>.
    </div>
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;padding-top:12px;">
      Your membership has been approved. You can now log in using your registered email and password.
    </div>
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;padding-top:12px;">
      ${walletLine}
    </div>
    <div style="text-align:center;padding-top:22px;">
      ${goldButton(loginUrl, 'Sign in to your membership')}
    </div>`;
  return shell({
    title: 'Your membership has been activated',
    intro: 'Welcome to Trillion Business Community - your membership is now active.',
    bodyHtml: body,
    footerNote: 'Need help getting started? Reply to this email and our team will be in touch.',
  });
}

async function sendAccountApprovedEmail(user, walletEnabled = true) {
  const loginUrl = `${process.env.FRONTEND_URL || 'https://trillionbusinesscommunity.com'}/login`;
  return sendMail({
    to: user.email,
    subject: 'Your Community Membership Has Been Activated',
    text: `Hi ${user.name || ''}, your membership at Trillion Business Community has been approved. You can now log in using your registered email and password. ${walletEnabled ? 'Your wallet is now active.' : 'Your wallet has not been enabled yet.'} Sign in at ${loginUrl}`,
    html: accountApprovedHtml({ name: user.name, loginUrl, walletEnabled }),
  });
}

// ── New member welcome (admin-created, to the member) ──
function memberWelcomeHtml({ name, email, tempPassword, loginUrl, walletEnabled }) {
  const details = `
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">
      ${detailRow('Login email', email)}
      ${detailRow('Temporary password', `<span style="font-family:'Courier New',monospace;letter-spacing:1px;color:#c8a84b;font-weight:700;">${tempPassword}</span>`)}
      ${detailRow('Wallet', walletEnabled ? 'Enabled' : 'Not enabled yet')}
    </table>`;
  const body = `
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;">
      Hi ${name || 'there'}, congratulations - you have successfully joined <strong style="color:#c8a84b;">Trillion Business Community</strong>!
    </div>
    <div style="padding-top:16px;">${details}</div>
    <div style="text-align:center;padding-top:22px;">
      ${goldButton(loginUrl, 'Sign in to your membership')}
    </div>
    <div style="font-size:13px;line-height:1.6;color:#7a819a;padding-top:20px;">
      For your security, please sign in and change your password from <strong style="color:#c8a84b;">Settings</strong> as soon as possible.
    </div>`;
  return shell({
    title: 'Welcome to the community',
    intro: 'Your membership has been created by our team.',
    bodyHtml: body,
    footerNote: "If you weren't expecting this email, please contact our team.",
  });
}

async function sendMemberWelcomeEmail(user, tempPassword, walletEnabled) {
  const loginUrl = `${process.env.FRONTEND_URL || 'https://trillionbusinesscommunity.com'}/login`;
  return sendMail({
    to: user.email,
    subject: 'Congratulations! Welcome to the Community',
    text: `Hi ${user.name || ''}, congratulations - you have successfully joined Trillion Business Community.\n\nLogin email: ${user.email}\nTemporary password: ${tempPassword}\nWallet: ${walletEnabled ? 'Enabled' : 'Not enabled yet'}\n\nSign in at ${loginUrl} and change your password from Settings after your first login.`,
    html: memberWelcomeHtml({ name: user.name, email: user.email, tempPassword, loginUrl, walletEnabled }),
  });
}

// ── Rejection (to the user) ────────────────────
function accountRejectedHtml({ name, reason }) {
  const reasonBlock = reason
    ? `<div style="margin-top:14px;padding:14px 16px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.06);font-size:13px;color:#c9cddb;">
         <div style="color:#7a819a;font-size:11px;letter-spacing:1px;padding-bottom:6px;">REASON</div>
         ${reason}
       </div>`
    : '';
  const body = `
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;">
      Hi ${name || 'there'}, thank you for your interest in Trillion Business Community. After reviewing your application, we're unable to approve it at this time.
    </div>
    ${reasonBlock}
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;padding-top:12px;">
      If you believe this was in error or would like to provide additional information, please reply to this email.
    </div>`;
  return shell({
    title: 'Application update',
    intro: 'Your membership application status has been updated.',
    bodyHtml: body,
    footerNote: 'This decision was made by our membership review team.',
  });
}

async function sendAccountRejectedEmail(user, reason) {
  return sendMail({
    to: user.email,
    subject: 'Your TBC membership application',
    text: `Hi ${user.name || ''}, after reviewing your application to Trillion Business Community, we are unable to approve it at this time.${reason ? `\n\nReason: ${reason}` : ''}`,
    html: accountRejectedHtml({ name: user.name, reason }),
  });
}

// ── Financial documents (invoice / statements) ────────────────────────────────
// Shared chrome for anything that functions as a record the member may keep,
// forward to an accountant or print: a document header with its reference and
// date, a line-item table, a total, and the issuing company block.

function documentShell({ docLabel, docNumber, issuedOn, billTo, partyLabel = 'BILLED TO', rows, totalLabel, totalValue, note }) {
  const party = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
      <tr>
        <td width="50%" valign="top" style="font-size:12px;color:#7a819a;line-height:1.6;">
          <div style="font-size:10px;letter-spacing:1.5px;color:#5c6479;padding-bottom:6px;">FROM</div>
          <div style="color:#e6e8ee;font-weight:600;">${COMPANY.legalName}</div>
          <div>${COMPANY.address}</div>
          ${COMPANY.regNumber ? `<div>Reg. no: ${COMPANY.regNumber}</div>` : ''}
          ${COMPANY.vatNumber ? `<div>VAT no: ${COMPANY.vatNumber}</div>` : ''}
        </td>
        <td width="50%" valign="top" style="font-size:12px;color:#7a819a;line-height:1.6;">
          <div style="font-size:10px;letter-spacing:1.5px;color:#5c6479;padding-bottom:6px;">${partyLabel}</div>
          <div style="color:#e6e8ee;font-weight:600;">${billTo.name || '-'}</div>
          <div>${billTo.email || ''}</div>
          ${billTo.address ? `<div>${billTo.address}</div>` : ''}
          ${billTo.vatNumber ? `<div>VAT no: ${billTo.vatNumber}</div>` : ''}
        </td>
      </tr>
    </table>`;

  const lineItems = rows.map(({ label, value, muted }) => `
    <tr>
      <td style="padding:10px 12px;border-top:1px solid rgba(255,255,255,0.06);font-size:13px;color:${muted ? '#7a819a' : '#c9cddb'};">${label}</td>
      <td align="right" style="padding:10px 12px;border-top:1px solid rgba(255,255,255,0.06);font-size:13px;color:${muted ? '#7a819a' : '#e6e8ee'};font-weight:${muted ? '400' : '600'};">${value}</td>
    </tr>`).join('');

  return `
    <div style="padding:16px 18px;border-radius:12px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        <tr>
          <td style="font-size:11px;letter-spacing:2px;color:#c8a84b;font-weight:700;">${docLabel}</td>
          <td align="right" style="font-size:12px;color:#7a819a;">${longDate(issuedOn)}</td>
        </tr>
        <tr>
          <td colspan="2" style="font-family:'Courier New',monospace;font-size:14px;color:#e6e8ee;padding-top:4px;">${docNumber}</td>
        </tr>
      </table>
      <div style="padding:18px 0 4px;">${party}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:14px;">
        ${lineItems}
        <tr>
          <td style="padding:14px 12px;border-top:1px solid rgba(200,168,75,0.35);font-size:13px;color:#c8a84b;font-weight:700;letter-spacing:0.5px;">${totalLabel}</td>
          <td align="right" style="padding:14px 12px;border-top:1px solid rgba(200,168,75,0.35);font-size:18px;color:#c8a84b;font-weight:700;">${totalValue}</td>
        </tr>
      </table>
      ${note ? `<div style="font-size:11px;color:#5c6479;line-height:1.6;padding-top:12px;">${note}</div>` : ''}
    </div>`;
}

const projectLine = (projectTitle) => projectTitle || 'General investment (no project)';

function billToFrom(user) {
  const p = user.profile || {};
  return {
    name: user.name,
    email: user.email,
    address: p.billingAddress || p.businessAddress || [p.city, p.country].filter(Boolean).join(', '),
    vatNumber: p.vatNumber || '',
  };
}

// ── Investment invoice ─────────────────────────
function investmentInvoiceHtml({ user, amount, projectTitle, investedAt, docNumber, reference }) {
  const rows = [
    { label: 'Description', value: 'Capital investment' },
    { label: 'Project', value: projectLine(projectTitle) },
    { label: 'Investment date', value: longDate(investedAt) },
  ];
  if (reference) rows.push({ label: 'Reference', value: reference, muted: true });
  rows.push({ label: 'Amount received', value: eur(amount) });

  const body = `
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;padding-bottom:18px;">
      Hi ${user.name || 'there'}, we confirm receipt of your investment. Your capital has been recorded
      against ${projectTitle ? `<strong style="color:#c8a84b;">${projectTitle}</strong>` : 'your membership'}
      and is now visible in your member portal.
    </div>
    ${documentShell({
      docLabel: 'INVESTMENT INVOICE',
      docNumber,
      issuedOn: investedAt,
      billTo: billToFrom(user),
      rows,
      totalLabel: 'TOTAL INVESTED',
      totalValue: eur(amount),
      note: COMPANY.vatNote || 'Invested capital remains your principal and is not withdrawable as profit.',
    })}
    <div style="text-align:center;padding-top:22px;">
      ${goldButton(`${process.env.FRONTEND_URL || 'https://trillionbusinesscommunity.com'}/dashboard`, 'View in your portal')}
    </div>`;

  return shell({
    title: 'Investment confirmed',
    intro: 'This is your official confirmation and invoice for the investment recorded below.',
    bodyHtml: body,
    footerNote: `Issued by ${COMPANY.legalName}. Please retain this document for your records.`,
  });
}

async function sendInvestmentInvoiceEmail({ user, amount, projectTitle, investedAt, investmentId, reference }) {
  const docNumber = documentNumber('INV', investmentId, investedAt);
  return sendMail({
    to: user.email,
    subject: `Investment confirmation ${docNumber} - ${eur(amount)}`,
    text: `Hi ${user.name || ''}, we confirm receipt of your investment of ${eur(amount)}.\n\n`
        + `Invoice: ${docNumber}\nProject: ${projectLine(projectTitle)}\nInvestment date: ${longDate(investedAt)}\n\n`
        + `Issued by ${COMPANY.legalName}. Please retain this for your records.`,
    html: investmentInvoiceHtml({ user, amount, projectTitle, investedAt, docNumber, reference }),
  });
}

// Sent once the Zoho Books invoice exists and is paid, with Zoho's own PDF attached, so the
// number the member quotes is the one in the accounts.
async function sendReceiptEmail({ user, amount, projectTitle, investedAt, receiptNumber, pdf }) {
  const body = `
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;padding-bottom:18px;">
      Hi ${user.name || 'there'}, your invoice for the investment of
      <strong style="color:#c8a84b;">${eur(amount)}</strong>
      ${projectTitle ? `in <strong style="color:#c8a84b;">${projectTitle}</strong> ` : ''}is attached as a PDF.
      You can also open it any time from Transactions in your portal.
    </div>
    <div style="font-size:13px;color:#e6e8ee;">Invoice <span style="font-family:'Courier New',monospace;">${receiptNumber || ''}</span> · ${longDate(investedAt)}</div>
    <div style="text-align:center;padding-top:22px;">
      ${goldButton(`${process.env.FRONTEND_URL || 'https://trillionbusinesscommunity.com'}/transactions`, 'View in your portal')}
    </div>`;
  return sendMail({
    to: user.email,
    subject: `Your invoice ${receiptNumber || ''} - ${eur(amount)}`.replace('  ', ' '),
    text: `Hi ${user.name || ''}, your invoice ${receiptNumber || ''} for ${eur(amount)} is attached.\n\n`
        + `Issued by ${COMPANY.legalName}.`,
    html: shell({
      title: 'Your invoice',
      intro: 'Invoice for your investment, marked paid.',
      bodyHtml: body,
      footerNote: `Issued by ${COMPANY.legalName}. Please retain this document for your records.`,
    }),
    attachments: pdf ? [{ filename: `${receiptNumber || 'receipt'}.pdf`, content: pdf, contentType: 'application/pdf' }] : [],
  });
}

// ── Profit statement ───────────────────────────
function profitStatementHtml({ user, amount, projectTitle, rate, capitalBase, period, generatedAt, docNumber, isMonthly, label }) {
  const rows = [
    { label: 'Description', value: label || (isMonthly ? 'Monthly profit distribution' : 'One-time profit distribution') },
    { label: 'Project', value: projectLine(projectTitle) },
  ];
  if (rate != null) rows.push({ label: 'Profit rate', value: `${rate}%`, muted: true });
  if (capitalBase != null) rows.push({ label: 'Calculated on capital', value: eur(capitalBase), muted: true });
  if (isMonthly && period) rows.push({ label: 'Period', value: period, muted: true });
  rows.push({ label: 'Amount', value: eur(amount) });

  const body = `
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;padding-bottom:18px;">
      Hi ${user.name || 'there'}, profit has been credited to your membership
      ${projectTitle ? `from <strong style="color:#c8a84b;">${projectTitle}</strong>` : ''}.
      It has been added to your available profit and can be withdrawn.
    </div>
    ${documentShell({
      docLabel: 'PROFIT STATEMENT',
      docNumber,
      issuedOn: generatedAt,
      billTo: billToFrom(user),
      partyLabel: 'CREDITED TO',
      rows,
      totalLabel: 'TOTAL CREDITED',
      totalValue: eur(amount),
      note: 'Profit is calculated on your invested capital only and is never added to that capital.',
    })}
    <div style="text-align:center;padding-top:22px;">
      ${goldButton(`${process.env.FRONTEND_URL || 'https://trillionbusinesscommunity.com'}/dashboard`, 'View in your portal')}
    </div>`;

  return shell({
    title: 'Profit credited',
    intro: 'A profit distribution has been added to your membership.',
    bodyHtml: body,
    footerNote: `Issued by ${COMPANY.legalName}. Please retain this document for your records.`,
  });
}

async function sendProfitStatementEmail({ user, amount, projectTitle, rate, capitalBase, period, generatedAt, profitRecordId, isMonthly, label }) {
  const docNumber = documentNumber('PRF', profitRecordId, generatedAt);
  return sendMail({
    to: user.email,
    subject: `Profit credited ${docNumber} - ${eur(amount)}`,
    text: `Hi ${user.name || ''}, profit of ${eur(amount)} has been credited to your membership.\n\n`
        + `Statement: ${docNumber}\nProject: ${projectLine(projectTitle)}\n`
        + `${rate != null ? `Rate: ${rate}%\n` : ''}${capitalBase != null ? `Calculated on capital: ${eur(capitalBase)}\n` : ''}`
        + `\nIssued by ${COMPANY.legalName}.`,
    html: profitStatementHtml({ user, amount, projectTitle, rate, capitalBase, period, generatedAt, docNumber, isMonthly, label }),
  });
}

// ── Monthly members' profit report (sent on the 7th) ─────────────────────────
async function sendMonthlyProfitReportEmail({ to, financials, forecast, now, attachments }) {
  const month = new Date(now).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const t = forecast.totals || {};
  const f = financials.totals || {};
  const cell = 'padding:8px 10px;border-top:1px solid rgba(255,255,255,0.06);font-size:12px;color:#c9cddb;';
  const lines = forecast.rows.map((r) => `
    <tr>
      <td style="${cell}">${r[0]}</td>
      <td style="${cell}">${r[3]}</td>
      <td align="right" style="${cell}">${r[5]}%</td>
      <td align="right" style="${cell}font-weight:600;color:#e6e8ee;">${eur(r[6])}</td>
    </tr>`).join('');
  const body = `
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;padding-bottom:14px;">
      ${financials.rows.length} active members hold ${eur(f[2])} of capital and ${eur(f[6])} in total balances.
      ${forecast.rows.length} monthly credits totalling <strong style="color:#c8a84b;">${eur(t[6])}</strong> are due next.
      The full member list (investment, profit, balance and fix %) is attached as CSV.
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
      <tr>
        <td style="padding:8px 10px;font-size:11px;color:#c8a84b;letter-spacing:1px;">MEMBER</td>
        <td style="padding:8px 10px;font-size:11px;color:#c8a84b;letter-spacing:1px;">DATE</td>
        <td align="right" style="padding:8px 10px;font-size:11px;color:#c8a84b;letter-spacing:1px;">%</td>
        <td align="right" style="padding:8px 10px;font-size:11px;color:#c8a84b;letter-spacing:1px;">AMOUNT</td>
      </tr>${lines || `<tr><td colspan="4" style="${cell}">No monthly profit is configured for any member.</td></tr>`}
    </table>`;
  return sendMail({
    to,
    subject: `TBC members report - ${month}`,
    text: `Members report for ${month}.\n${financials.rows.length} active members; ${forecast.rows.length} monthly credits totalling ${eur(t[6])} are due next.\nFull lists are attached as CSV.`,
    html: shell({ title: `Members report — ${month}`, intro: 'Monthly investment, profit and upcoming credits for all members.', bodyHtml: body, footerNote: 'Confidential: contains member balances. Sent on the 7th of each month.' }),
    attachments,
  });
}

// ── Withdrawal confirmation ────────────────────
const maskIban = (iban) => {
  const v = String(iban || '').replace(/\s/g, '');
  return v.length > 4 ? `${'•'.repeat(Math.max(0, v.length - 4))}${v.slice(-4)}` : v;
};

function withdrawalConfirmationHtml({ user, amount, bankName, iban, approvedAt, docNumber, availableProfit }) {
  const rows = [
    { label: 'Description', value: 'Profit withdrawal' },
    { label: 'Bank', value: bankName || '-', muted: true },
    { label: 'Account', value: maskIban(iban), muted: true },
    { label: 'Approved on', value: longDate(approvedAt), muted: true },
    { label: 'Amount', value: eur(amount) },
  ];

  const body = `
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;padding-bottom:18px;">
      Hi ${user.name || 'there'}, your withdrawal request has been approved and is being processed
      to the account below. Your invested capital is unaffected.
    </div>
    ${documentShell({
      docLabel: 'WITHDRAWAL CONFIRMATION',
      docNumber,
      issuedOn: approvedAt,
      billTo: billToFrom(user),
      partyLabel: 'PAID TO',
      rows,
      totalLabel: 'AMOUNT WITHDRAWN',
      totalValue: eur(amount),
      note: availableProfit != null
        ? `Remaining available profit after this withdrawal: ${eur(availableProfit)}.`
        : null,
    })}`;

  return shell({
    title: 'Withdrawal approved',
    intro: 'Your withdrawal has been approved and is on its way to your bank.',
    bodyHtml: body,
    footerNote: `Issued by ${COMPANY.legalName}. Bank transfers may take several working days to arrive.`,
  });
}

async function sendWithdrawalConfirmationEmail({ user, amount, bankName, iban, approvedAt, requestId, availableProfit }) {
  const docNumber = documentNumber('WDR', requestId, approvedAt);
  return sendMail({
    to: user.email,
    subject: `Withdrawal approved ${docNumber} - ${eur(amount)}`,
    text: `Hi ${user.name || ''}, your withdrawal of ${eur(amount)} has been approved and is being processed.\n\n`
        + `Reference: ${docNumber}\nBank: ${bankName || '-'}\nAccount: ${maskIban(iban)}\n\n`
        + `Issued by ${COMPANY.legalName}.`,
    html: withdrawalConfirmationHtml({ user, amount, bankName, iban, approvedAt, docNumber, availableProfit }),
  });
}

// ── Admin notification (new signup) ────────────
function adminNewSignupHtml({ user, adminUrl }) {
  const details = `
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">
      ${detailRow('Name',         user.name || '-')}
      ${detailRow('Email',        user.email)}
      ${detailRow('Membership type', user.accountType || '-')}
      ${detailRow('Signup via',   user.signupMethod || 'email')}
      ${detailRow('Received',     new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC')}
    </table>`;
  const body = `
    ${details}
    <div style="text-align:center;padding-top:24px;">
      ${goldButton(adminUrl, 'Open admin portal')}
    </div>`;
  return shell({
    title: 'New membership application',
    intro: 'A new user has submitted a membership application and is awaiting your review.',
    bodyHtml: body,
    footerNote: 'You are receiving this because your address is a new-signup recipient in Admin → Super Admin.',
  });
}

// Recipients come from the portal setting, with ADMIN_NOTIFY_EMAIL as the
// fallback — see signupNotifySettings.js. Resolved here rather than at the two
// call sites in authController so neither signup path can be left behind when
// the setting changes shape again.
//
// An empty list is a configured state, not an error: a portal with nobody
// watching applications sends nothing. The caller already treats a failure as
// non-fatal, because a signup must never fail over a notification.
async function sendAdminNewSignupNotification(user) {
  const { emails } = await getSignupNotifyRecipients();
  if (emails.length === 0) return;
  // An array: nodemailer addresses all of them on one message, which is what
  // the enquiry recipients do too.
  const to = emails;
  const adminUrl = `${process.env.FRONTEND_URL || 'https://trillionbusinesscommunity.com'}/admin`;
  return sendMail({
    to,
    subject: `New TBC application: ${user.name || user.email}`,
    text: `New membership application received.\n\nName: ${user.name || '-'}\nEmail: ${user.email}\nMembership type: ${user.accountType || '-'}\nSignup via: ${user.signupMethod || 'email'}\n\nOpen admin portal: ${adminUrl}`,
    html: adminNewSignupHtml({ user, adminUrl }),
  });
}

// ── Wallet activated (admin enabled a member's wallet) ───────────────────────
//
// Sent the moment a member's wallet goes live, so they learn the opening
// balance from us rather than discovering it on the dashboard. The figures are
// the derived breakdown, not the raw opening-balance columns, so a member who
// already had project capital sees their real total.
function walletActivatedHtml({ name, breakdown, loginUrl }) {
  const rows = [
    { label: 'Opening capital', value: eur(breakdown.openingCapital) },
    { label: 'Opening profit', value: eur(breakdown.openingProfit) },
  ];
  if (breakdown.projectCapital > 0) rows.push({ label: 'Capital from projects', value: eur(breakdown.projectCapital) });
  if (breakdown.projectProfit > 0) rows.push({ label: 'Profit from projects', value: eur(breakdown.projectProfit) });

  const lines = rows.map(({ label, value }) => `
    <tr>
      <td style="padding:10px 12px;border-top:1px solid rgba(255,255,255,0.06);font-size:13px;color:#c9cddb;">${label}</td>
      <td align="right" style="padding:10px 12px;border-top:1px solid rgba(255,255,255,0.06);font-size:13px;color:#e6e8ee;font-weight:600;">${value}</td>
    </tr>`).join('');

  const statement = `
    <div style="padding:16px 18px;border-radius:12px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);">
      <div style="font-size:11px;letter-spacing:2px;color:#c8a84b;font-weight:700;">OPENING POSITION</div>
      <div style="font-size:12px;color:#7a819a;padding-top:4px;">As at ${longDate(Date.now())}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:12px;">
        ${lines}
        <tr>
          <td style="padding:14px 12px;border-top:1px solid rgba(200,168,75,0.35);font-size:13px;color:#c8a84b;font-weight:700;letter-spacing:0.5px;">TOTAL BALANCE</td>
          <td align="right" style="padding:14px 12px;border-top:1px solid rgba(200,168,75,0.35);font-size:18px;color:#c8a84b;font-weight:700;">${eur(breakdown.totalBalance)}</td>
        </tr>
      </table>
    </div>`;

  const body = `
    <div style="font-size:14px;line-height:1.6;color:#aab0c0;">
      Hi ${name || 'there'}, your TBC wallet is now <strong style="color:#c8a84b;">active</strong>.
      Here is the balance it has been activated with.
    </div>
    <div style="padding-top:18px;">${statement}</div>
    <div style="text-align:center;padding-top:22px;">
      ${goldButton(loginUrl, 'View your wallet')}
    </div>
    <div style="font-size:13px;line-height:1.6;color:#7a819a;padding-top:20px;">
      Invested capital is not withdrawable - only available profit is. You can follow every movement
      on your balance from the dashboard at any time.
    </div>`;

  return shell({
    title: 'Your wallet is now active',
    intro: 'Your account manager has enabled your TBC wallet.',
    bodyHtml: body,
    footerNote: `Questions about these figures? Reply to this email or write to ${COMPANY.email}.`,
  });
}

async function sendWalletActivatedEmail({ user, breakdown }) {
  const loginUrl = `${process.env.FRONTEND_URL || 'https://trillionbusinesscommunity.com'}/dashboard`;
  return sendMail({
    to: user.email,
    subject: `Your TBC wallet is active - ${eur(breakdown.totalBalance)}`,
    text: `Hi ${user.name || ''}, your TBC wallet is now active.\n\n`
      + `Opening capital: ${eur(breakdown.openingCapital)}\n`
      + `Opening profit:  ${eur(breakdown.openingProfit)}\n`
      + (breakdown.projectCapital > 0 ? `Capital from projects: ${eur(breakdown.projectCapital)}\n` : '')
      + (breakdown.projectProfit > 0 ? `Profit from projects:  ${eur(breakdown.projectProfit)}\n` : '')
      + `Total balance:   ${eur(breakdown.totalBalance)}\n\n`
      + `View your wallet at ${loginUrl}`,
    html: walletActivatedHtml({ name: user.name, breakdown, loginUrl }),
  });
}

// ── Member statement (full portfolio, sent from the admin detail page) ────────
//
// The admin presses "Email Now" on a member's detail page and the member
// receives what the admin is looking at. Everything is rendered as tables and
// table-cell bars: an email client will not run a canvas or an SVG chart, so
// the "charts" here are proportional bars built out of nested tables, which
// render identically everywhere including Outlook.

const monthLabel = (key) => {
  const [y, m] = String(key).split('-');
  return new Date(Number(y), Number(m) - 1, 1)
    .toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
};

/** Summary tiles, two per row, so they stack cleanly on a phone. */
function statGrid(tiles) {
  const cell = ({ label, value, accent }) => `
    <td width="50%" valign="top" style="padding:6px;">
      <div style="padding:14px 16px;border-radius:12px;background:rgba(255,255,255,0.035);border:1px solid rgba(255,255,255,0.07);">
        <div style="font-size:10px;letter-spacing:1.5px;color:#5c6479;padding-bottom:6px;">${label}</div>
        <div style="font-size:19px;font-weight:700;color:${accent || '#e6e8ee'};">${value}</div>
      </div>
    </td>`;

  const rows = [];
  for (let i = 0; i < tiles.length; i += 2) {
    rows.push(`<tr>${cell(tiles[i])}${tiles[i + 1] ? cell(tiles[i + 1]) : '<td width="50%"></td>'}</tr>`);
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${rows.join('')}</table>`;
}

/** A data table. `align` marks which columns are numeric and right-aligned. */
function dataTable({ title, head, rows, align = [], empty = 'Nothing recorded yet.' }) {
  const body = rows.length
    ? rows.map((cells) => `
      <tr>${cells.map((c, i) => `
        <td align="${align[i] ? 'right' : 'left'}" style="padding:9px 10px;border-top:1px solid rgba(255,255,255,0.06);font-size:12px;color:${i === 0 ? '#e6e8ee' : '#aab0c0'};">${c}</td>`).join('')}
      </tr>`).join('')
    : `<tr><td colspan="${head.length}" style="padding:14px 10px;border-top:1px solid rgba(255,255,255,0.06);font-size:12px;color:#5c6479;">${empty}</td></tr>`;

  return `
    <div style="padding-top:26px;">
      <div style="font-size:11px;letter-spacing:2px;color:#c8a84b;font-weight:700;padding-bottom:10px;">${title}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-radius:12px;background:rgba(255,255,255,0.03);">
        <tr>${head.map((h, i) => `
          <th align="${align[i] ? 'right' : 'left'}" style="padding:9px 10px;font-size:10px;letter-spacing:1px;color:#5c6479;font-weight:600;text-transform:uppercase;">${h}</th>`).join('')}
        </tr>
        ${body}
      </table>
    </div>`;
}

/** Proportional bar "chart" — one row per month, width as a percentage of the peak. */
function barChart({ title, points, caption }) {
  if (!points.length) return '';
  const peak = Math.max(...points.map((p) => p.value), 0);
  const rows = points.map((p) => {
    const pct = peak > 0 ? Math.max(2, Math.round((p.value / peak) * 100)) : 2;
    return `
      <tr>
        <td width="64" style="padding:4px 8px 4px 0;font-size:11px;color:#7a819a;white-space:nowrap;">${p.label}</td>
        <td style="padding:4px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
            <tr>
              <td width="${pct}%" style="height:12px;border-radius:6px;background:${p.color || '#c8a84b'};"></td>
              <td width="${100 - pct}%"></td>
            </tr>
          </table>
        </td>
        <td width="92" align="right" style="padding:4px 0 4px 8px;font-size:11px;color:#c9cddb;white-space:nowrap;">${eur(p.value)}</td>
      </tr>`;
  }).join('');

  return `
    <div style="padding-top:26px;">
      <div style="font-size:11px;letter-spacing:2px;color:#c8a84b;font-weight:700;padding-bottom:10px;">${title}</div>
      <div style="padding:14px 16px;border-radius:12px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${rows}</table>
        ${caption ? `<div style="font-size:11px;color:#5c6479;padding-top:10px;">${caption}</div>` : ''}
      </div>
    </div>`;
}

function memberStatementHtml({ overview, docNumber, note }) {
  const { member, breakdown, byProject, investments, profitRecords, transactions, withdrawRequests, profitConfigs, kpis, series } = overview;

  const tiles = statGrid([
    { label: 'INVESTED CAPITAL',   value: eur(kpis.investedCapital) },
    { label: 'TOTAL BALANCE',      value: eur(kpis.totalBalance), accent: '#c8a84b' },
    { label: 'PROFIT EARNED',      value: eur(kpis.grossProfit), accent: '#4cd98a' },
    { label: 'AVAILABLE PROFIT',   value: eur(kpis.availableProfit), accent: '#4cd98a' },
    { label: 'WITHDRAWN',          value: eur(kpis.withdrawnProfit) },
    { label: 'RETURN ON CAPITAL',  value: `${kpis.roi}%` },
  ]);

  // The last 12 cycles keep the email short while still showing a trend.
  const recentSeries = series.slice(-12);

  const balanceChart = barChart({
    title: 'BALANCE OVER TIME',
    points: recentSeries.map((p) => ({ label: monthLabel(p.month), value: p.balance, color: '#5090ff' })),
    caption: 'Invested capital plus available profit at the end of each month.',
  });

  const profitChart = barChart({
    title: 'PROFIT PER MONTH',
    points: recentSeries.map((p) => ({ label: monthLabel(p.month), value: p.profitEarned, color: '#4cd98a' })),
    caption: 'Profit credited in each monthly cycle.',
  });

  // The opening balance predates the project ledger and has no project behind
  // it, so it is shown as its own row rather than being silently left out of a
  // table whose total would then not match the summary above.
  const projectRows = byProject.map((p) => [p.projectTitle, eur(p.capital), eur(p.profit)]);
  if (breakdown.openingCapital > 0 || breakdown.openingProfit > 0) {
    projectRows.push(['Opening balance', eur(breakdown.openingCapital), eur(breakdown.openingProfit)]);
  }
  const projectTable = dataTable({
    title: 'BY PROJECT',
    head: ['Project', 'Capital', 'Profit'],
    align: [false, true, true],
    rows: projectRows,
    empty: 'No capital booked against a project yet.',
  });

  const investmentTable = dataTable({
    title: 'INVESTMENTS',
    head: ['Project', 'Date', 'Amount', 'Outstanding', 'Status'],
    align: [false, false, true, true, false],
    rows: investments.map((i) => [
      projectLine(i.project?.title),
      longDate(i.investedAt),
      eur(i.amount),
      eur(Math.max(0, i.amount - (i.returnedAmount || 0))),
      i.status,
    ]),
  });

  const profitTable = dataTable({
    title: 'PROFIT RECORDS',
    head: ['Project', 'Period', 'Rate', 'Capital base', 'Profit'],
    align: [false, false, true, true, true],
    rows: profitRecords.slice(0, 24).map((r) => [
      projectLine(r.project?.title),
      // A one-time period is an internal uniqueness token, not something to
      // show a member; the date it was credited is what they recognise.
      r.period.startsWith('ONE_TIME') ? `One-time · ${longDate(r.generatedAt)}` : r.period,
      r.rate != null ? `${r.rate}%` : '—',
      eur(r.capitalSnapshot),
      eur(r.amount),
    ]),
  });

  const rateTable = dataTable({
    title: 'MONTHLY PROFIT RATES IN FORCE',
    head: ['Project', 'Rate', 'Cycle day', 'Effective from'],
    align: [false, true, true, false],
    rows: profitConfigs.map((c) => [
      projectLine(c.project?.title),
      `${c.rate}%`,
      String(c.monthlyProfitDay),
      longDate(c.effectiveFrom),
    ]),
    empty: 'No monthly profit rate configured.',
  });

  const txTable = dataTable({
    title: 'RECENT TRANSACTIONS',
    head: ['Date', 'Description', 'Category', 'Amount'],
    align: [false, false, false, true],
    rows: transactions.slice(0, 25).map((t) => [
      longDate(t.createdAt),
      t.description || '—',
      t.category || '—',
      `${t.type === 'DEBIT' ? '-' : '+'} ${eur(t.amount)}`,
    ]),
  });

  const withdrawTable = dataTable({
    title: 'WITHDRAWAL REQUESTS',
    head: ['Date', 'Bank', 'Amount', 'Status'],
    align: [false, false, true, false],
    rows: withdrawRequests.map((w) => [
      longDate(w.createdAt),
      w.bankName || '—',
      eur(w.amount),
      w.status,
    ]),
    empty: 'No withdrawal requests.',
  });

  const header = `
    <div style="padding:16px 18px;border-radius:12px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        <tr>
          <td style="font-size:11px;letter-spacing:2px;color:#c8a84b;font-weight:700;">PORTFOLIO STATEMENT</td>
          <td align="right" style="font-size:12px;color:#7a819a;">${longDate(overview.generatedAt)}</td>
        </tr>
        <tr>
          <td colspan="2" style="font-family:'Courier New',monospace;font-size:14px;color:#e6e8ee;padding-top:4px;">${docNumber}</td>
        </tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;padding-top:14px;">
        <tr>
          <td width="50%" valign="top" style="font-size:12px;color:#7a819a;line-height:1.6;padding-top:16px;">
            <div style="font-size:10px;letter-spacing:1.5px;color:#5c6479;padding-bottom:6px;">FROM</div>
            <div style="color:#e6e8ee;font-weight:600;">${COMPANY.legalName}</div>
            <div>${COMPANY.address}</div>
          </td>
          <td width="50%" valign="top" style="font-size:12px;color:#7a819a;line-height:1.6;padding-top:16px;">
            <div style="font-size:10px;letter-spacing:1.5px;color:#5c6479;padding-bottom:6px;">MEMBER</div>
            <div style="color:#e6e8ee;font-weight:600;">${member.name || '-'}</div>
            <div>${member.email}</div>
            <div>Member since ${longDate(kpis.joinedAt)}</div>
            <div>${member.status}</div>
          </td>
        </tr>
      </table>
    </div>`;

  const body = `
    ${header}
    ${note ? `<div style="font-size:13px;line-height:1.6;color:#c9cddb;padding:20px 0 0;">${String(note).replace(/</g, '&lt;')}</div>` : ''}
    <div style="padding-top:20px;">${tiles}</div>
    ${balanceChart}
    ${profitChart}
    ${projectTable}
    ${investmentTable}
    ${profitTable}
    ${rateTable}
    ${txTable}
    ${withdrawTable}`;

  return shell({
    title: 'Your portfolio statement',
    intro: `Hi ${member.name || 'there'}, here is the complete picture of your capital, profit and membership
            activity with Trillion Business Community as at ${longDate(overview.generatedAt)}.`,
    bodyHtml: body,
    footerNote: `Invested capital is not withdrawable — only available profit is.
                 Questions about this statement? Reply to this email or write to ${COMPANY.email}.`,
  });
}

function memberStatementText({ overview }) {
  const { member, kpis, byProject } = overview;
  const lines = [
    `Portfolio statement - ${member.name || member.email}`,
    `As at ${longDate(overview.generatedAt)}`,
    '',
    `Invested capital:  ${eur(kpis.investedCapital)}`,
    `Profit earned:     ${eur(kpis.grossProfit)}`,
    `Available profit:  ${eur(kpis.availableProfit)}`,
    `Withdrawn:         ${eur(kpis.withdrawnProfit)}`,
    `Total balance:     ${eur(kpis.totalBalance)}`,
    `Return on capital: ${kpis.roi}%`,
    '',
    'By project:',
    ...byProject.map((p) => `  - ${p.projectTitle}: capital ${eur(p.capital)}, profit ${eur(p.profit)}`),
    ...(overview.breakdown.openingCapital > 0 || overview.breakdown.openingProfit > 0
      ? [`  - Opening balance: capital ${eur(overview.breakdown.openingCapital)}, profit ${eur(overview.breakdown.openingProfit)}`]
      : []),
    '',
    `${COMPANY.legalName} · ${COMPANY.address}`,
  ];
  return lines.join('\n');
}

async function sendMemberStatementEmail({ overview, note }) {
  const { member } = overview;
  const docNumber = documentNumber('STM', member.id, overview.generatedAt);
  return sendMail({
    to: member.email,
    subject: `Your TBC portfolio statement — ${longDate(overview.generatedAt)}`,
    text: memberStatementText({ overview }),
    html: memberStatementHtml({ overview, docNumber, note }),
  });
}


// ── Connect Now / Enquire Now ──────────────────
// A member's enquiry about a project or a company, delivered to the recipient
// configured for that target (or DEFAULT_ENQUIRY_EMAIL).
//
// Everything interpolated below comes from a member - their name, their email
// and their free-text message - and lands in an HTML document, so every value
// is escaped. The backend already length-caps and strips markup from the
// message (enquiryController); this is the second half of that, because "it
// was sanitised upstream" is not something an email template should assume.
function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function enquiryEmailHtml({ memberName, memberEmail, subjectName, kindLabel, message, submittedAt }) {
  const name  = escapeHtml(memberName);
  const email = escapeHtml(memberEmail);
  const target = escapeHtml(subjectName);

  const body = `
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
      ${detailRow('Member', name)}
      ${detailRow('Email', `<a href="mailto:${email}" style="color:#c8a84b;text-decoration:none;">${email}</a>`)}
      ${detailRow(kindLabel, target)}
      ${detailRow('Submitted', escapeHtml(submittedAt))}
    </table>

    <div style="margin-top:22px;padding:16px 18px;border-radius:12px;background:rgba(58,111,255,0.08);border:1px solid rgba(58,111,255,0.22);">
      <div style="font-size:11px;letter-spacing:1.5px;color:#7a819a;font-weight:600;margin-bottom:8px;">MESSAGE</div>
      <div style="font-size:14px;line-height:1.7;color:#e6e8ee;white-space:pre-wrap;">${escapeHtml(message)}</div>
    </div>`;

  return shell({
    title: 'New connection enquiry',
    intro: `<strong style="color:#e6e8ee;">${name}</strong> (${email}) is interested in connecting regarding `
         + `<strong style="color:#c8a84b;">${target}</strong>.`,
    bodyHtml: body,
    footerNote: 'Reply directly to this email to reach the member — their address is set as the reply-to.',
  });
}

/**
 * Deliver one enquiry.
 *
 * `replyTo` is the member, so whoever handles the enquiry can simply hit reply.
 * The `from` stays the portal address: sending as the member would be a
 * spoofed sender and would fail SPF/DMARC at the recipient.
 *
 * Throws on failure. The caller records the outcome on the enquiry row rather
 * than swallowing it here, so a failed delivery is visible in the database.
 */
async function sendEnquiryEmail({ to, member, subjectName, kind, message, submittedAt }) {
  const kindLabel = kind === 'COMPANY' ? 'Company' : 'Project';
  const when = submittedAt instanceof Date ? submittedAt : new Date(submittedAt || Date.now());
  const whenText = when.toUTCString();

  return sendMail({
    to,
    subject: `New Connection Enquiry \u2014 ${subjectName}`,
    replyTo: member.email,
    html: enquiryEmailHtml({
      memberName:  member.name,
      memberEmail: member.email,
      subjectName,
      kindLabel,
      message,
      submittedAt: whenText,
    }),
    // A plain-text alternative, for clients that will not render HTML.
    text: [
      `${member.name} (${member.email}) is interested in connecting regarding ${subjectName}.`,
      '',
      `${kindLabel}: ${subjectName}`,
      `Member:  ${member.name}`,
      `Email:   ${member.email}`,
      `Sent:    ${whenText}`,
      '',
      'Message:',
      message,
      '',
      '— Trillion Business Community',
    ].join('\n'),
  });
}


// ── Enquiry recipient hand-over ────────────────
// When an admin changes the portal-wide enquiry recipients, both ends are told:
// an address that has been dropped learns it will stop receiving enquiries, and
// a newly added one learns it has started. Without the first of those, a mailbox
// simply goes quiet and nobody notices for weeks that enquiries moved.
//
// Addresses that appear in both the old and the new list are left alone —
// nothing changed for them, and a notification would be noise.
//
// Each message is sent independently. One failing must not stop the others, and
// none of them must fail the save: the setting is already stored by the time
// these go out.

/** "a@x.com, b@x.com", or "none" when the list is empty. */
const listForDisplay = (emails) =>
  (emails && emails.length > 0 ? emails.join(', ') : 'none');

function recipientRemovedHtml({ currentEmails, actorName, changedAt }) {
  const body = `
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
      ${detailRow('Changed by', escapeHtml(actorName || 'An administrator'))}
      ${detailRow('Changed on', escapeHtml(changedAt))}
      ${detailRow('Now delivered to', escapeHtml(listForDisplay(currentEmails)))}
    </table>
    <div style="margin-top:20px;font-size:13px;color:#7a819a;line-height:1.7;">
      No action is needed. Enquiries already sent to this address are unaffected —
      only new ones are redirected.
    </div>`;

  return shell({
    title: 'This address no longer receives enquiries',
    intro: 'This mailbox has been removed as a recipient for project and company '
         + 'enquiries from the TBC portal.',
    bodyHtml: body,
    footerNote: 'If you did not expect this change, contact your portal administrator.',
  });
}

function recipientAddedHtml({ currentEmails, actorName, changedAt }) {
  // Only worth mentioning the others when there ARE others.
  const others = (currentEmails || []).length > 1
    ? detailRow('All recipients', escapeHtml(listForDisplay(currentEmails)))
    : '';

  const body = `
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
      ${detailRow('Changed by', escapeHtml(actorName || 'An administrator'))}
      ${detailRow('Changed on', escapeHtml(changedAt))}
      ${others}
    </table>
    <div style="margin-top:20px;font-size:13px;color:#7a819a;line-height:1.7;">
      Every "Connect Now" and "Enquire Now" message a member sends about any project or
      company now arrives here. Each one carries the member's name and email as the
      reply-to, so you can answer by replying.
    </div>`;

  return shell({
    title: 'This address now receives enquiries',
    intro: 'This mailbox has been set as a recipient for all project and company '
         + 'enquiries from the TBC portal.',
    bodyHtml: body,
    footerNote: 'If you did not expect this change, contact your portal administrator.',
  });
}

/**
 * Notify the addresses affected by a recipient change.
 *
 * Never throws: the setting is saved before this runs, and an admin's change
 * must not appear to fail because a notification could not be delivered. The
 * counts are returned so the caller can report what actually happened.
 */
async function sendEnquiryRecipientChangedEmails({ added = [], removed = [], currentEmails = [], actorName }) {
  const changedAt = new Date().toUTCString();
  const results = { notifiedAdded: [], notifiedRemoved: [], failed: [] };

  for (const email of removed) {
    try {
      await sendMail({
        to: email,
        subject: 'TBC portal \u2014 this address no longer receives enquiries',
        html: recipientRemovedHtml({ currentEmails, actorName, changedAt }),
        text: [
          'This address has been removed as a recipient for project and company',
          'enquiries from the TBC portal.',
          '',
          `Now delivered to: ${listForDisplay(currentEmails)}`,
          `Changed by:       ${actorName || 'An administrator'}`,
          `Changed on:       ${changedAt}`,
          '',
          'Enquiries already sent here are unaffected; only new ones are redirected.',
        ].join('\n'),
      });
      results.notifiedRemoved.push(email);
    } catch (err) {
      console.error('could not notify removed enquiry recipient', email, err.message);
      results.failed.push(email);
    }
  }

  for (const email of added) {
    try {
      await sendMail({
        to: email,
        subject: 'TBC portal \u2014 this address now receives enquiries',
        html: recipientAddedHtml({ currentEmails, actorName, changedAt }),
        text: [
          'This address is now a recipient for all project and company enquiries',
          'from the TBC portal.',
          '',
          currentEmails.length > 1 ? `All recipients: ${listForDisplay(currentEmails)}` : '',
          `Changed by: ${actorName || 'An administrator'}`,
          `Changed on: ${changedAt}`,
        ].filter(Boolean).join('\n'),
      });
      results.notifiedAdded.push(email);
    } catch (err) {
      console.error('could not notify new enquiry recipient', email, err.message);
      results.failed.push(email);
    }
  }

  return results;
}

// ── Project lifecycle announcements ────────────
// Two announcements share one template: a project's initial launch, and a
// major update to a project that has already launched. They differ in the
// subject, the heading and one block, so building them separately would mean
// two copies of the same responsive table drifting apart.
//
// SAFETY. Every value interpolated below is admin-typed free text, so all of
// it goes through escapeHtml. The announcement body is a plain-text textarea,
// which is why newlines become <br> AFTER escaping - doing it before would let
// a typed "<br>" through as markup (§13).
const BANNER_MAX_BYTES = 2 * 1024 * 1024;

/**
 * The project banner, as an inline CID attachment.
 *
 * It CANNOT be a stream URL. Media URLs carry a ticket scoped to one viewer
 * and valid for an hour, so a member opening the mail tomorrow would see a
 * broken image, and putting a ticket in an email body would leak it through
 * every mail server on the way. An attachment renders offline and leaks
 * nothing.
 *
 * Skipped above BANNER_MAX_BYTES: the same bytes are attached once per
 * recipient, and a 10 MB banner to a few thousand members is not an email, it
 * is an outage. The rest of the announcement sends unchanged without it.
 */
function bannerAttachment(bannerPath) {
  if (!bannerPath) return { attachments: [], cid: null };
  try {
    const stat = fs.statSync(bannerPath);
    if (!stat.isFile() || stat.size > BANNER_MAX_BYTES) return { attachments: [], cid: null };
    const cid = 'tbc-project-banner';
    return {
      attachments: [{ filename: path.basename(bannerPath), path: bannerPath, cid }],
      cid,
    };
  } catch {
    // A missing or unreadable file is not a reason to fail the announcement.
    return { attachments: [], cid: null };
  }
}

/** Plain text -> escaped HTML paragraphs, safe for an email body. */
const asParagraphs = (text) =>
  escapeHtml(String(text || '').trim())
    .split(/\n{2,}/)
    .filter(Boolean)
    .map((para) => `<div style="margin:0 0 14px;">${para.replace(/\n/g, '<br />')}</div>`)
    .join('');

function projectAnnouncementHtml({
  kind, memberName, project, announcement, projectUrl, bannerCid, launchedAt,
}) {
  const name = escapeHtml(project.title);
  const greeting = memberName
    ? `Hello ${escapeHtml(String(memberName).split(/\s+/)[0])},`
    : 'Hello,';

  const isUpdate = kind === 'MAJOR_UPDATE';
  const heading = isUpdate ? `Project update – ${name}` : `New project launched – ${name}`;

  // max-width + width:100% is the whole responsiveness story for the banner:
  // it fills a phone and stops at the shell's 560px on a desktop client.
  const bannerHtml = bannerCid
    ? `<img src="cid:${bannerCid}" alt="" width="480"
          style="display:block;width:100%;max-width:480px;height:auto;border-radius:12px;border:0;outline:none;margin:0 auto 20px;" />`
    : '';

  const factRows = [
    detailRow('Project', name),
    project.category ? detailRow('Category', escapeHtml(String(project.category).replace(/_/g, ' '))) : '',
    project.location ? detailRow('Location', escapeHtml(project.location)) : '',
    launchedAt ? detailRow('Official launch date', escapeHtml(longDate(launchedAt))) : '',
    isUpdate && announcement.updateCategory
      ? detailRow('Update type', escapeHtml(announcement.updateCategory))
      : '',
  ].filter(Boolean).join('');

  // "What's New?" is the admin-provided summary and the whole point of a major
  // update, so it gets its own framed block rather than reading as body copy.
  const whatsNew = isUpdate
    ? `<div style="margin:4px 0 20px;padding:16px 18px;border-radius:12px;background:rgba(200,168,75,0.08);border:1px solid rgba(200,168,75,0.25);">
         <div style="font-size:11px;letter-spacing:1.5px;color:#c8a84b;font-weight:700;margin-bottom:10px;">WHAT'S NEW?</div>
         <div style="font-size:14px;line-height:1.7;color:#e6e8ee;">${asParagraphs(announcement.message)}</div>
       </div>
       ${announcement.detail
         ? `<div style="font-size:14px;line-height:1.7;color:#aab0c0;margin-bottom:20px;">${asParagraphs(announcement.detail)}</div>`
         : ''}`
    : `<div style="font-size:14px;line-height:1.7;color:#e6e8ee;margin-bottom:20px;">${asParagraphs(announcement.message)}</div>`;

  const body = `
    ${bannerHtml}
    ${whatsNew}
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:24px;">
      ${factRows}
    </table>
    <div style="text-align:center;">
      ${goldButton(projectUrl, isUpdate ? 'View Updated Project' : 'View Project')}
    </div>`;

  return shell({
    title: heading,
    intro: `${greeting} ${isUpdate
      ? `There is an important update to <strong style="color:#e6e8ee;">${name}</strong> on the TBC Portal.`
      : `<strong style="color:#e6e8ee;">${name}</strong> has been launched on the TBC Portal.`}`,
    bodyHtml: body,
    footerNote: 'You are receiving this because you are an active member of the Trillion Business Community.',
  });
}

/** The plain-text alternative. Some clients show it; all of them index it. */
function projectAnnouncementText({ memberName, project, announcement, projectUrl, kind }) {
  const lines = [
    memberName ? `Hello ${String(memberName).split(/\s+/)[0]},` : 'Hello,',
    '',
    kind === 'MAJOR_UPDATE' ? `What's New? ${announcement.title}` : announcement.title,
    '',
    String(announcement.message || '').trim(),
  ];
  if (announcement.detail) lines.push('', String(announcement.detail).trim());
  lines.push('', `View the project: ${projectUrl}`, '', 'Trillion Business Community Team');
  return lines.join('\n');
}

/**
 * Send one announcement to ONE member.
 *
 * Deliberately per-recipient and not a bcc blast: §3 asks for the member's own
 * name in the greeting, and §10 forbids exposing one member's address to
 * another. One address per message is also what makes a recipient-level
 * delivery record meaningful - a bcc list has one outcome for everybody.
 */
async function sendProjectAnnouncementEmail({
  kind, to, memberName, project, announcement, projectUrl, bannerPath, launchedAt,
}) {
  const { attachments, cid } = bannerAttachment(bannerPath);

  const subject = kind === 'MAJOR_UPDATE'
    ? `Project Update – ${project.title}: ${announcement.title}`
    : `New Project Launched – ${project.title}`;

  return sendMail({
    to,
    subject,
    html: projectAnnouncementHtml({
      kind, memberName, project, announcement, projectUrl, bannerCid: cid, launchedAt,
    }),
    text: projectAnnouncementText({ memberName, project, announcement, projectUrl, kind }),
    attachments,
  });
}

// ── New stock listing ──────────────────────────
// Sent once to every active member when a super admin approves a listing.
// Share prices carry up to four decimals, so they are not run through eur().
const sharePriceEur = (n) => `€ ${Number(n || 0).toLocaleString('en-IE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;

function stockListedHtml({ memberName, listing, availableShares, stockUrl }) {
  const name = escapeHtml(listing.shortName);
  const symbol = escapeHtml(listing.symbol);
  const kind = listing.sourceType === 'COMPANY' ? 'company' : 'project';
  const greeting = memberName
    ? `Dear ${escapeHtml(String(memberName).split(/\s+/)[0])},`
    : 'Dear Member,';
  const pct = listing.marketShares > 0
    ? Math.round((availableShares / listing.marketShares) * 100)
    : 0;

  const body = `
    <div style="font-size:14px;line-height:1.7;color:#e6e8ee;margin-bottom:20px;">
      We are pleased to announce that <strong>${name}</strong> (${symbol}) is now listed on the
      TBC Stock Market. Shares are available to request today, at the price shown below.
    </div>
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:20px;">
      ${detailRow('Listed ' + kind, name)}
      ${detailRow('Symbol', symbol)}
      ${listing.industry ? detailRow('Industry', escapeHtml(listing.industry)) : ''}
      ${detailRow('Share price', `<strong style="color:#c8a84b;">${sharePriceEur(listing.sharePrice)}</strong>`)}
      ${detailRow('Shares available', `<strong>${Number(availableShares).toLocaleString('en-IE')}</strong> of ${Number(listing.marketShares).toLocaleString('en-IE')} (${pct}%)`)}
    </table>
    <div style="margin:0 0 24px;padding:14px 18px;border-radius:12px;background:rgba(200,168,75,0.08);border:1px solid rgba(200,168,75,0.25);font-size:14px;line-height:1.7;color:#e6e8ee;">
      <strong style="color:#c8a84b;">Availability is limited.</strong>
      The number of shares offered to members is fixed, and once they have been allocated
      no more can be requested. We recommend reviewing the details soon, so that you do
      not miss the opportunity.
    </div>
    <div style="text-align:center;">
      ${goldButton(stockUrl, 'View Shares &amp; Buy')}
    </div>
    <div style="font-size:12px;line-height:1.6;color:#7a819a;padding-top:20px;">
      A purchase is submitted as a request and is confirmed by our team, at the share price
      in effect on the day of approval. The value of shares may rise or fall.
    </div>`;

  return shell({
    title: `Now Listed: ${name}`,
    intro: `${greeting} a new ${kind} has just been listed on the TBC Stock Market.`,
    bodyHtml: body,
    footerNote: 'You are receiving this because you are an active member of the Trillion Business Community.',
  });
}

function stockListedText({ memberName, listing, availableShares, stockUrl }) {
  return [
    memberName ? `Dear ${String(memberName).split(/\s+/)[0]},` : 'Dear Member,',
    '',
    `${listing.shortName} (${listing.symbol}) is now listed on the TBC Stock Market.`,
    '',
    `Share price: ${sharePriceEur(listing.sharePrice)}`,
    `Shares available: ${Number(availableShares).toLocaleString('en-IE')} of ${Number(listing.marketShares).toLocaleString('en-IE')}`,
    '',
    'Availability is limited. Once the shares offered to members have been allocated, no more can be requested.',
    '',
    `View the shares and place a request: ${stockUrl}`,
    '',
    'A purchase is submitted as a request and is confirmed by our team. The value of shares may rise or fall.',
    '',
    'Trillion Business Community Team',
  ].join('\n');
}

/** One member. The caller loops; one address per message keeps emails private. */
async function sendStockListedEmail({ to, memberName, listing, availableShares, stockUrl }) {
  return sendMail({
    to,
    subject: `Now Listed on the TBC Stock Market – ${listing.shortName} (${listing.symbol})`,
    html: stockListedHtml({ memberName, listing, availableShares, stockUrl }),
    text: stockListedText({ memberName, listing, availableShares, stockUrl }),
  });
}

module.exports = {
  sendMail,
  sendStockListedEmail,
  customEmailHtml,
  sendCustomBroadcastEmail,
  sendProjectAnnouncementEmail,
  sendEnquiryEmail,
  sendEnquiryRecipientChangedEmails,
  sendOtpEmail,
  sendWelcomePendingEmail,
  sendAccountApprovedEmail,
  sendAccountRejectedEmail,
  sendAdminNewSignupNotification,
  sendMemberWelcomeEmail,
  sendInvestmentInvoiceEmail,
  sendReceiptEmail,
  sendProfitStatementEmail,
  sendMonthlyProfitReportEmail,
  sendWithdrawalConfirmationEmail,
  sendMemberStatementEmail,
  sendWalletActivatedEmail,
  documentNumber,
  COMPANY,
};
