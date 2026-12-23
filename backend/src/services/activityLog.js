// src/services/activityLog.js
//
// One append-only feed of everything notable the system does: emails sent,
// member requests and approvals, investment requests, profit, withdrawals.
//
// Logging must NEVER break the thing being logged, so `logActivity` swallows
// its own errors and is always called without awaiting the caller's result.
const prisma = require('../utils/prismaClient');

// The catalogue. Adding a type here is all that is needed - the admin Logs
// page builds its filters from this same list (served by /admin/logs/types).
const ACTIVITY = {
  // ── Email ──
  EMAIL_SENT:                 { category: 'EMAIL',      label: 'Email sent' },
  EMAIL_FAILED:               { category: 'EMAIL',      label: 'Email failed' },
  EMAIL_BROADCAST_SENT:       { category: 'EMAIL',      label: 'Email broadcast sent' },
  EMAIL_BROADCAST_RETRIED:    { category: 'EMAIL',      label: 'Email broadcast delivery retried' },

  // ── Membership ──
  MEMBER_REGISTERED:          { category: 'MEMBER',     label: 'Member request (signup)' },
  MEMBER_APPROVED:            { category: 'MEMBER',     label: 'Member approved' },
  MEMBER_REJECTED:            { category: 'MEMBER',     label: 'Member rejected' },
  MEMBER_CREATED:             { category: 'MEMBER',     label: 'Member created by admin' },
  MEMBER_UPDATED:             { category: 'MEMBER',     label: 'Member updated' },
  MEMBER_DELETED:             { category: 'MEMBER',     label: 'Member deleted' },
  MEMBER_FROZEN:              { category: 'MEMBER',     label: 'Member frozen' },
  MEMBER_UNFROZEN:            { category: 'MEMBER',     label: 'Member unfrozen' },
  KYC_SUBMITTED:              { category: 'MEMBER',     label: 'KYC submitted' },

  // ── Investment ──
  INVESTMENT_REQUESTED:       { category: 'INVESTMENT', label: 'Investment request raised' },
  INVESTMENT_PAYMENT_RECEIVED:{ category: 'INVESTMENT', label: 'Investment payment received' },
  INVESTMENT_REQUEST_REJECTED:{ category: 'INVESTMENT', label: 'Investment request rejected' },
  INVESTMENT_COMPLETED:       { category: 'INVESTMENT', label: 'Investment completed' },
  INVESTMENT_CREATED:         { category: 'INVESTMENT', label: 'Capital booked by admin' },
  INVESTMENT_NOTE_CHANGED:    { category: 'INVESTMENT', label: 'Investment note changed' },
  CAPITAL_RETURNED:           { category: 'INVESTMENT', label: 'Capital returned' },
  PROJECT_CREATED:            { category: 'INVESTMENT', label: 'Project created' },

  // ── Project lifecycle ──
  // The official launch and every announcement that follows it. Kept in the
  // PROJECT category rather than INVESTMENT: these are communication events
  // about a project, not movements of capital, and an admin asking "when did
  // we announce this and who did it?" wants them on their own.
  PROJECT_LAUNCHED:           { category: 'PROJECT',    label: 'Project launched' },
  PROJECT_MAJOR_UPDATE:       { category: 'PROJECT',    label: 'Project major update announced' },
  PROJECT_PROMO_RESTARTED:    { category: 'PROJECT',    label: 'Newly Launched period restarted' },
  PROJECT_LAUNCH_CLASSIFIED:  { category: 'PROJECT',    label: 'Project launch history recorded' },
  PROJECT_ANNOUNCEMENT_RETRIED:{ category: 'PROJECT',   label: 'Announcement delivery retried' },

  // ── Profit ──
  PROFIT_GIVEN:               { category: 'PROFIT',     label: 'Profit given (one-time)' },
  PROFIT_CONFIG_SET:          { category: 'PROFIT',     label: 'Monthly profit configured' },
  PROFIT_MONTHLY_GENERATED:   { category: 'PROFIT',     label: 'Monthly profit generated' },
  INSURANCE_SET:              { category: 'PROFIT',     label: 'Insurance set up' },
  INSURANCE_UPDATED:          { category: 'PROFIT',     label: 'Insurance updated' },
  INSURANCE_DISABLED:         { category: 'PROFIT',     label: 'Insurance disabled' },
  INSURANCE_ENABLED:          { category: 'PROFIT',     label: 'Insurance enabled' },
  MEMBER_CARD_SET:            { category: 'SUPER_ADMIN', label: 'Member card assigned' },
  MEMBER_CARD_UPDATED:        { category: 'SUPER_ADMIN', label: 'Member card updated' },
  MEMBER_CARD_ENABLED:        { category: 'SUPER_ADMIN', label: 'Member card enabled' },
  MEMBER_CARD_DISABLED:       { category: 'SUPER_ADMIN', label: 'Member card disabled' },
  INSURANCE_CREDITED:         { category: 'PROFIT',     label: 'Insurance return credited' },
  INSURANCE_SKIPPED:          { category: 'PROFIT',     label: 'Insurance renewal skipped' },

  // ── Withdrawal ──
  WITHDRAWAL_REQUESTED:       { category: 'WITHDRAWAL', label: 'Withdrawal requested' },
  WITHDRAWAL_APPROVED:        { category: 'WITHDRAWAL', label: 'Withdrawal done (approved)' },
  WITHDRAWAL_REJECTED:        { category: 'WITHDRAWAL', label: 'Withdrawal rejected' },

  // ── Wallet / ledger ──
  WALLET_UPDATED:             { category: 'WALLET',     label: 'Wallet updated' },
  WALLET_ACTIVATED:           { category: 'WALLET',     label: 'Wallet activated' },
  TRANSACTION_ADDED:          { category: 'WALLET',     label: 'Transaction added' },
  TRANSACTION_EDITED:         { category: 'WALLET',     label: 'Transaction edited' },
  TRANSACTION_UNDONE:         { category: 'WALLET',     label: 'Transaction undone' },

  // ── System ──
  STATEMENT_SENT:             { category: 'SYSTEM',     label: 'Statement sent' },
  DATA_EXPORTED:              { category: 'SYSTEM',     label: 'Data exported' },
  // All three are written by code that predates them being catalogued here, so
  // the rows already exist with category SYSTEM. Listing them is what gives
  // the Logs page a filter for "who enquired?" and "who changed where our mail
  // goes?".
  ENQUIRY_SENT:               { category: 'SYSTEM',     label: 'Enquiry sent' },
  ENQUIRY_RECIPIENT_CHANGED:  { category: 'SYSTEM',     label: 'Enquiry recipients changed' },
  SIGNUP_NOTIFY_CHANGED:      { category: 'SYSTEM',     label: 'New-signup recipients changed' },
  PROFIT_REPORT_EMAIL_CHANGED:{ category: 'SYSTEM',     label: 'Monthly report recipients changed' },
  PROFIT_REPORT_SENT:         { category: 'SYSTEM',     label: 'Monthly members report sent' },
  REPORT_DOWNLOADED:          { category: 'SYSTEM',     label: 'Report downloaded' },

  // ── Super admin ──
  // Everything only a SUPER_ADMIN can do. Kept in its own category so the
  // Logs page can show the privileged actions on their own, which is the
  // view you want when answering "who changed this account?".
  MEMBER_RESTORED:            { category: 'SUPER_ADMIN', label: 'Member restored' },
  MEMBER_PURGED:              { category: 'SUPER_ADMIN', label: 'Member permanently purged' },
  MEMBER_PROFILE_EDITED:      { category: 'SUPER_ADMIN', label: 'Member record edited' },
  ROLE_CHANGED:               { category: 'SUPER_ADMIN', label: 'Role changed' },
  STAFF_ACCOUNT_CREATED:      { category: 'SUPER_ADMIN', label: 'Admin or staff account created' },
  PARTNER_LOGO_CHANGED:       { category: 'SYSTEM',      label: 'Partner logo changed' },
  EMAIL_CHANGED:              { category: 'SUPER_ADMIN', label: 'Member email changed' },
  PASSWORD_RESET_BY_ADMIN:    { category: 'SUPER_ADMIN', label: 'Password reset by super admin' },
  DOCUMENT_UPLOADED:          { category: 'SUPER_ADMIN', label: 'Identity document uploaded' },
  DOCUMENT_DELETED:           { category: 'SUPER_ADMIN', label: 'Identity document deleted' },
  KYC_DOCUMENT_REVIEWED:      { category: 'SUPER_ADMIN', label: 'KYC document reviewed' },
  IMPERSONATION_STARTED:      { category: 'SUPER_ADMIN', label: 'Impersonation started' },
  PROJECT_DELETED:            { category: 'SUPER_ADMIN', label: 'Project deleted' },
  PROJECT_TRANSFERRED:        { category: 'SUPER_ADMIN', label: 'Project ownership transferred' },
  COMPANY_DELETED:            { category: 'SUPER_ADMIN', label: 'Company deleted' },
  COMPANY_TRANSFERRED:        { category: 'SUPER_ADMIN', label: 'Company ownership transferred' },
  POST_DELETED:               { category: 'SUPER_ADMIN', label: 'Post deleted by super admin' },
  COMMENT_DELETED:            { category: 'SUPER_ADMIN', label: 'Comment deleted by super admin' },
  ENQUIRY_DELETED:            { category: 'SUPER_ADMIN', label: 'Enquiry deleted' },
  TRANSACTION_REVERSED:       { category: 'SUPER_ADMIN', label: 'Transaction reversed' },
  // Machine credentials. In the SUPER_ADMIN category because issuing one is a
  // standing grant to read member data without a session, and "who gave out
  // that key?" is exactly the question this category exists to answer.
  API_KEY_CREATED:            { category: 'SUPER_ADMIN', label: 'API key issued' },
  ZOHO_SETTINGS_UPDATED:      { category: 'SUPER_ADMIN', label: 'Zoho Books settings changed' },
  ZOHO_CONNECTION_TESTED:     { category: 'SUPER_ADMIN', label: 'Zoho Books connection tested' },
  API_KEY_UPDATED:            { category: 'SUPER_ADMIN', label: 'API key changed' },
  API_KEY_ROTATED:            { category: 'SUPER_ADMIN', label: 'API key rotated' },
  API_KEY_REVOKED:            { category: 'SUPER_ADMIN', label: 'API key revoked' },

  // ── Stock market ──
  STOCK_LISTING_SUBMITTED:    { category: 'INVESTMENT', label: 'Stock listing submitted' },
  STOCK_LISTING_APPROVED:     { category: 'INVESTMENT', label: 'Stock listing approved' },
  STOCK_LISTING_REJECTED:     { category: 'INVESTMENT', label: 'Stock listing rejected' },
  STOCK_TRADING_HALTED:       { category: 'INVESTMENT', label: 'Stock trading halted' },
  STOCK_TRADING_RESUMED:      { category: 'INVESTMENT', label: 'Stock trading resumed' },
  STOCK_VALUATION_UPDATED:    { category: 'INVESTMENT', label: 'Stock valuation updated' },
  STOCK_BOUGHT:               { category: 'INVESTMENT', label: 'Shares bought' },
  STOCK_ASSIGNED:             { category: 'INVESTMENT', label: 'Shares assigned' },
  STOCK_HOLDING_ADJUSTED:     { category: 'INVESTMENT', label: 'Share holding adjusted' },
  STOCK_SOLD:                 { category: 'INVESTMENT', label: 'Shares sold' },
  STOCK_BUY_REQUESTED:        { category: 'INVESTMENT', label: 'Share purchase requested' },
  STOCK_BUY_REJECTED:         { category: 'INVESTMENT', label: 'Share purchase rejected' },
  STOCK_WITHDRAWAL_REQUESTED: { category: 'INVESTMENT', label: 'Stock wallet withdrawal requested' },
  STOCK_WITHDRAWAL_APPROVED:  { category: 'INVESTMENT', label: 'Stock wallet withdrawal approved' },
  STOCK_WITHDRAWAL_REJECTED:  { category: 'INVESTMENT', label: 'Stock wallet withdrawal rejected' },
};

const CATEGORIES = ['EMAIL', 'MEMBER', 'INVESTMENT', 'PROJECT', 'PROFIT', 'WITHDRAWAL', 'WALLET', 'SYSTEM', 'SUPER_ADMIN'];

/**
 * Append one line to the activity feed. Fire and forget - callers must not
 * await it in a way that can fail their own request.
 *
 * @param {object}  entry
 * @param {string}  entry.type        a key of ACTIVITY
 * @param {string}  entry.title       one-line human summary
 * @param {string} [entry.description]
 * @param {string} [entry.actorId]    who did it (null = system)
 * @param {string} [entry.actorName]
 * @param {string} [entry.targetId]   which member it is about
 * @param {string} [entry.targetName]
 * @param {number} [entry.amount]
 * @param {string} [entry.status]     SUCCESS (default) | FAILED
 * @param {object} [entry.metadata]
 */
async function logActivity(entry) {
  try {
    const def = ACTIVITY[entry.type];
    if (!def) {
      console.warn(`activityLog: unknown type "${entry.type}" - logged as SYSTEM`);
    }
    await prisma.activityLog.create({
      data: {
        type:        entry.type,
        category:    def?.category || 'SYSTEM',
        title:       entry.title || def?.label || entry.type,
        description: entry.description ?? null,
        actorId:     entry.actorId ?? null,
        actorName:   entry.actorName ?? null,
        targetId:    entry.targetId ?? null,
        targetName:  entry.targetName ?? null,
        amount:      entry.amount == null ? null : Number(entry.amount),
        status:      entry.status || 'SUCCESS',
        metadata:    entry.metadata ?? undefined,
      },
    });
    alertForActivity(entry, def);
  } catch (err) {
    // Logging is best-effort by design: never surface this to the caller.
    console.error('activityLog failed:', err.message);
  }
}

// Activity types that also page a human. Super-admin-only matters go to super
// admins; the actor is never told about their own action.
const SUPER_ADMIN_ALERTS = new Set([
  'ZOHO_SETTINGS_UPDATED',
  'API_KEY_CREATED', 'API_KEY_ROTATED', 'API_KEY_REVOKED', 'API_KEY_UPDATED',
  'ENQUIRY_RECIPIENT_CHANGED', 'SIGNUP_NOTIFY_CHANGED', 'PROFIT_REPORT_EMAIL_CHANGED',
  'INSURANCE_UPDATED', 'INSURANCE_DISABLED', 'INSURANCE_ENABLED',
  'IMPERSONATION_STARTED', 'ROLE_CHANGED', 'STAFF_ACCOUNT_CREATED', 'PASSWORD_RESET_BY_ADMIN',
  'TRANSACTION_REVERSED', 'TRANSACTION_EDITED', 'TRANSACTION_UNDONE', 'WALLET_UPDATED', 'MEMBER_PURGED',
]);
const ADMIN_ALERTS = new Set(['EMAIL_FAILED', 'DOCUMENT_UPLOADED']);

function alertForActivity(entry, def) {
  const notifier = require('./notifier'); // lazy: notifier -> prisma only, but keep logging dependency-free
  const exclude = entry.actorId ? [entry.actorId] : [];
  const payload = {
    type: `ACTIVITY_${entry.type}`, title: entry.title || def?.label || entry.type,
    message: (entry.description || def?.label || entry.type), link: '/admin/super',
  };
  if (SUPER_ADMIN_ALERTS.has(entry.type)) return notifier.notifyAdmins(payload, { superOnly: true, exclude });
  if (ADMIN_ALERTS.has(entry.type)) return notifier.notifyAdmins({ ...payload, link: '/admin' }, { exclude });
  return null;
}

module.exports = { logActivity, ACTIVITY, CATEGORIES };
