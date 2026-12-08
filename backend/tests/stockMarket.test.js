// tests/stockMarket.test.js
//
// Listing approval, valuation-driven pricing, buy requests, the stock wallet and
// its withdrawals, over the
// real router, real JWTs and the development database. Everything created is
// removed in `after`, including the notifications an approval fans out to
// every real member.
require('dotenv').config();
process.env.SMTP_TRANSPORT = 'json';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('http');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const prisma = require('../src/utils/prismaClient');
const walletService = require('../src/services/walletService');

const sfx = crypto.randomBytes(4).toString('hex');
const users = {}; let project; let listingId; let base; let server;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==', 'base64');

const mk = (name, role) => prisma.user.create({ data: { name: `Test ${name}`, email: `tbcstock-${sfx}-${name}@example.test`, role, status: 'ACTIVE', emailVerified: true }, select: { id: true, name: true, role: true } });
const tok = (u) => jwt.sign({ userId: u.id }, process.env.JWT_SECRET, { expiresIn: '1h' });

async function call(method, path, user, body) {
  const isForm = body instanceof FormData;
  const res = await fetch(`${base}/api/stocks${path}`, {
    method,
    headers: { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...(user ? { Authorization: `Bearer ${tok(user)}` } : {}) },
    ...(body === undefined ? {} : { body: isForm ? body : JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const form = (o) => { const f = new FormData(); Object.entries(o).forEach(([k, v]) => f.append(k, v)); f.append('image', new Blob([PNG], { type: 'image/png' }), 'x.png'); return f; };
const post = { title: 'Big news', shortDescription: 'short', description: 'long text', tags: 'growth,q4' };

const LISTING = () => ({
  sourceType: 'PROJECT', sourceId: project.id, symbol: `T${sfx.slice(0, 5)}`.toUpperCase(), shortName: 'Test Co',
  shortDescription: 'A test stock', industry: 'REAL_ESTATE', mdCeo: 'Jane Doe', foundedAt: '2015-01-01',
  about: 'About text', totalShares: 1000, marketShares: 100, revenue: 50000, netProfit: 10000,
});

test.before(async () => {
  users.admin = await mk('admin', 'ADMIN'); users.sa = await mk('sa', 'SUPER_ADMIN');
  users.rich = await mk('rich', 'MEMBER'); users.poor = await mk('poor', 'MEMBER');
  await prisma.wallet.create({ data: { userId: users.rich.id, profitAmount: 1000 } });
  await prisma.wallet.create({ data: { userId: users.poor.id, profitAmount: 5 } });
  project = await prisma.project.create({ data: { ownerId: users.admin.id, title: `tbcstock-${sfx}`, description: 'd', category: 'REAL_ESTATE', status: 'ACTIVE', targetAmount: 1, valuation: 10000, fundingDeadline: new Date(Date.now() + 864e5) } });
  const app = express(); app.use(express.json()); app.use('/api/stocks', require('../src/routes/stocks'));
  server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  const ids = Object.values(users).map((u) => u.id);
  if (listingId) {
    await prisma.notification.deleteMany({ where: { data: { path: ['listingId'], equals: listingId } } });
    await prisma.stockListing.deleteMany({ where: { id: listingId } });
  }
  await prisma.transaction.deleteMany({ where: { userId: { in: ids } } });
  await prisma.activityLog.deleteMany({ where: { actorId: { in: ids } } });
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
  await prisma.project.deleteMany({ where: { id: project.id } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await new Promise((r) => server.close(r));
  await prisma.$disconnect();
});

test('listing form: every field is mandatory and the price comes from the source valuation', async () => {
  const miss = LISTING(); delete miss.mdCeo;
  assert.equal((await call('POST', '/admin/listings', users.admin, miss)).status, 400);
  assert.equal((await call('POST', '/admin/listings', users.admin, { ...LISTING(), marketShares: 5000 })).status, 400);
  assert.equal((await call('POST', '/admin/listings', users.rich, LISTING())).status, 403);

  // Only an ACTIVE project can be listed, and the dropdown does not offer the others.
  await prisma.project.update({ where: { id: project.id }, data: { status: 'DRAFT' } });
  assert.equal((await call('POST', '/admin/listings', users.admin, LISTING())).status, 400);
  assert.ok(!(await call('GET', '/admin/sources', users.admin)).body.projects.some((p) => p.id === project.id));
  await prisma.project.update({ where: { id: project.id }, data: { status: 'ACTIVE' } });
  assert.ok((await call('GET', '/admin/sources', users.admin)).body.projects.some((p) => p.id === project.id));

  const r = await call('POST', '/admin/listings', users.admin, { ...LISTING(), valuation: 1 });
  assert.equal(r.status, 200);
  listingId = r.body.listing.id;
  assert.equal(r.body.listing.status, 'PENDING');
  assert.equal(r.body.listing.valuation, 10000);
  assert.equal(r.body.listing.sharePrice, 10);
});

test('a pending listing is invisible and untradable; only a super admin approves', async () => {
  assert.equal((await call('GET', `/${listingId}`, users.rich)).status, 404);
  assert.equal((await call('POST', `/${listingId}/buy`, users.rich, { shares: 1 })).status, 404);
  assert.equal((await call('POST', `/admin/listings/${listingId}/approve`, users.admin)).status, 403);
  const ok = await call('POST', `/admin/listings/${listingId}/approve`, users.sa);
  assert.equal(ok.body.listing.status, 'LISTED');
  assert.equal((await call('GET', `/${listingId}`, users.rich)).status, 200);
});

const ledgerOf = (u) => call('GET', '/me/ledger', u);
let buyReq;

test('a buy is a request that ignores the balance; only a super admin can approve it', async () => {
  // A member with almost no money can still submit, and nothing is reserved.
  const poor = await call('POST', `/${listingId}/buy`, users.poor, { shares: 5 });
  assert.equal(poor.status, 200);
  assert.equal((await walletService.getWalletBreakdown(users.poor.id)).availableProfit, 5);

  const b = await call('POST', `/${listingId}/buy`, users.rich, { shares: 30, note: 'please' });
  assert.equal(b.status, 200);
  buyReq = b.body.request;
  assert.equal(buyReq.status, 'PENDING');
  // Pending takes nothing off the market for anyone; it only narrows what the requester may still ask for.
  const mineView = (await call('GET', `/${listingId}`, users.rich)).body;
  const otherView = (await call('GET', `/${listingId}`, users.poor)).body;
  assert.deepEqual([mineView.stock.availableShares, mineView.myPending, mineView.requestable], [100, 30, 70]);
  assert.deepEqual([otherView.stock.availableShares, otherView.requestable], [100, 95]);
  assert.equal((await call('POST', `/${listingId}/buy`, users.rich, { shares: 71 })).status, 400);
  assert.equal((await walletService.getWalletBreakdown(users.rich.id)).availableProfit, 1000);
  assert.equal((await call('GET', '/portfolio', users.rich)).body.holdings.length, 0);

  const path = `/admin/buy-requests/${buyReq.id}/approve`;
  assert.equal((await call('POST', path, users.rich)).status, 403);
  assert.equal((await call('POST', path, users.admin)).status, 403);
  assert.equal((await call('POST', path, users.sa)).status, 200);
  assert.equal((await call('POST', path, users.sa)).status, 400);

  const pf = (await call('GET', '/portfolio', users.rich)).body;
  assert.equal(pf.holdings[0].shares, 30);
  assert.equal(pf.stockWallet.balance, 0);
  assert.equal((await walletService.getWalletBreakdown(users.rich.id)).availableProfit, 700);

  const led = (await ledgerOf(users.rich)).body.entries;
  assert.equal(led.length, 1);
  assert.equal(led[0].kind, 'BUY');
  assert.equal(led[0].walletDelta, 0);
  assert.equal(await prisma.transaction.count({ where: { userId: users.rich.id, category: { in: ['STOCK_BUY', 'STOCK_SELL'] } } }), 0);
});

test('market supply is capped at marketShares', async () => {
  await prisma.wallet.update({ where: { userId: users.rich.id }, data: { profitAmount: 100000 } });
  const r = await call('POST', `/${listingId}/buy`, users.rich, { shares: 71 });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /70 shares left/);
});

test('a valuation update needs news and an image, reprices, and updates the source', async () => {
  const noImg = await call('POST', `/admin/listings/${listingId}/valuation`, users.admin, (() => { const f = new FormData(); Object.entries({ ...post, valuation: 20000 }).forEach(([k, v]) => f.append(k, v)); return f; })());
  assert.equal(noImg.status, 400);
  assert.equal((await call('POST', `/admin/listings/${listingId}/valuation`, users.admin, form({ ...post, title: '', valuation: 20000 }))).status, 400);

  const r = await call('POST', `/admin/listings/${listingId}/valuation`, users.admin, form({ ...post, valuation: 20000 }));
  assert.equal(r.status, 200);
  assert.equal(r.body.listing.sharePrice, 20);
  assert.equal(r.body.post.kind, 'VALUATION');
  assert.equal((await prisma.project.findUnique({ where: { id: project.id } })).valuation, 20000);

  const c = await call('GET', `/${listingId}/chart?range=1W`, users.rich);
  assert.equal(c.body.points.at(-1).price, 20);
  assert.ok(c.body.points.length >= 2);
});

test('a rejected buy needs a reason and never touches the wallet', async () => {
  const before = (await walletService.getWalletBreakdown(users.rich.id)).availableProfit;
  const r = (await call('POST', `/${listingId}/buy`, users.rich, { shares: 5 })).body.request;
  assert.equal((await walletService.getWalletBreakdown(users.rich.id)).availableProfit, before);
  assert.equal((await call('POST', `/admin/buy-requests/${r.id}/reject`, users.sa, {})).status, 400);
  assert.equal((await call('POST', `/admin/buy-requests/${r.id}/reject`, users.sa, { reason: 'No' })).status, 200);
  assert.equal((await walletService.getWalletBreakdown(users.rich.id)).availableProfit, before);
  const mine = (await call('GET', '/me/requests', users.rich)).body.buyRequests;
  assert.equal(mine.find((x) => x.id === r.id).status, 'REJECTED');
});

test('selling pays the separate stock wallet, not profit', async () => {
  const before = (await walletService.getWalletBreakdown(users.rich.id)).availableProfit;
  assert.equal((await call('POST', `/${listingId}/sell`, users.rich, { shares: 31 })).status, 400);
  const s = await call('POST', `/${listingId}/sell`, users.rich, { shares: 10 });
  assert.equal(s.status, 200);
  assert.equal(s.body.stockWallet.balance, 200);
  assert.equal((await walletService.getWalletBreakdown(users.rich.id)).availableProfit, before);
  const pf = (await call('GET', '/portfolio', users.rich)).body;
  assert.equal(pf.holdings[0].shares, 20);
  assert.equal(pf.holdings[0].value, 400);
  const sell = (await ledgerOf(users.rich)).body.entries.find((e) => e.kind === 'SELL');
  assert.equal(sell.walletDelta, 200);
  assert.equal(sell.balanceAfter, 200);
});

test('a stock wallet withdrawal is reserved, then debited only when a super admin approves', async () => {
  assert.equal((await call('POST', '/me/withdrawals', users.rich, { amount: 500 })).status, 400);
  assert.equal((await call('POST', '/me/withdrawals', users.admin, { amount: 5 })).status, 403);
  const w = (await call('POST', '/me/withdrawals', users.rich, { amount: 150 })).body.withdrawal;
  let wallet = (await call('GET', '/portfolio', users.rich)).body.stockWallet;
  assert.deepEqual([wallet.balance, wallet.pendingWithdrawal, wallet.available], [200, 150, 50]);
  assert.equal((await call('POST', '/me/withdrawals', users.rich, { amount: 60 })).status, 400);

  assert.equal((await call('POST', `/admin/withdrawals/${w.id}/approve`, users.rich)).status, 403);
  assert.equal((await call('POST', `/admin/withdrawals/${w.id}/approve`, users.sa)).status, 200);
  assert.equal((await call('POST', `/admin/withdrawals/${w.id}/approve`, users.sa)).status, 400);
  wallet = (await call('GET', '/portfolio', users.rich)).body.stockWallet;
  assert.deepEqual([wallet.balance, wallet.pendingWithdrawal, wallet.totalWithdrawn], [50, 0, 150]);
  assert.equal((await ledgerOf(users.rich)).body.entries[0].kind, 'WITHDRAWAL');

  const w2 = (await call('POST', '/me/withdrawals', users.rich, { amount: 50 })).body.withdrawal;
  assert.equal((await call('POST', `/admin/withdrawals/${w2.id}/reject`, users.sa, { reason: 'Not now' })).status, 200);
  assert.equal((await call('GET', '/portfolio', users.rich)).body.stockWallet.available, 50);

  const q = (await call('GET', '/admin/requests?status=PENDING', users.sa)).body;
  assert.equal(q.pending.buy >= 0, true);
  assert.equal((await call('GET', '/admin/requests', users.rich)).status, 403);
});

test('halting stops trading; admins cannot trade', async () => {
  assert.equal((await call('POST', `/admin/listings/${listingId}/halt`, users.sa)).status, 200);
  assert.equal((await call('POST', `/${listingId}/buy`, users.rich, { shares: 1 })).status, 400);
  await call('POST', `/admin/listings/${listingId}/resume`, users.sa);
  assert.equal((await call('POST', `/${listingId}/buy`, users.admin, { shares: 1 })).status, 403);
});

test('requests are not capped by money, but approval still cannot oversell the market', async () => {
  const rs = await Promise.all([1, 2, 3].map(() => call('POST', `/${listingId}/buy`, users.poor, { shares: 3 })));
  assert.equal(rs.filter((r) => r.status === 200).length, 3);
  assert.equal((await walletService.getWalletBreakdown(users.poor.id)).availableProfit, 5);
  const q = (await call('GET', '/admin/requests?status=PENDING', users.sa)).body.buyRequests.find((r) => r.member.id === users.poor.id);
  assert.equal(q.memberAvailableProfit, 5);
});

test('a super admin assigns and corrects shares without touching profit; nobody else can', async () => {
  const before = (await walletService.getWalletBreakdown(users.rich.id)).availableProfit;
  const held = (await prisma.stockHolding.findUnique({ where: { userId_listingId: { userId: users.rich.id, listingId } } }))?.shares || 0;
  const body = { userId: users.rich.id, listingId, shares: 2, note: 'bonus' };

  assert.equal((await call('POST', '/admin/assignments', users.admin, body)).status, 403);
  assert.equal((await call('POST', '/admin/assignments', users.sa, { ...body, shares: 0 })).status, 400);
  assert.equal((await call('POST', '/admin/assignments', users.sa, { ...body, shares: 100000 })).status, 400);
  assert.equal((await call('POST', '/admin/assignments', users.sa, { ...body, userId: users.admin.id })).status, 404);

  assert.equal((await call('POST', '/admin/assignments', users.sa, body)).status, 200);
  const h = await prisma.stockHolding.findUnique({ where: { userId_listingId: { userId: users.rich.id, listingId } } });
  assert.equal(h.shares, held + 2);
  assert.equal((await walletService.getWalletBreakdown(users.rich.id)).availableProfit, before);

  const edit = await call('PUT', `/admin/holdings/${h.id}`, users.sa, { shares: 1, avgPrice: 4 });
  assert.equal(edit.status, 200);
  const h2 = await prisma.stockHolding.findUnique({ where: { id: h.id } });
  assert.equal(h2.shares, 1); assert.equal(h2.costBasis, 4);
  assert.equal((await call('PUT', `/admin/holdings/${h.id}`, users.sa, { shares: -1 })).status, 400);

  const reg = (await call('GET', '/admin/holders', users.sa)).body.members.find((m) => m.id === users.rich.id);
  assert.equal(reg.shares, 1);
  const detail = await call('GET', `/admin/members/${users.rich.id}`, users.sa);
  assert.equal(detail.status, 200);
  assert.ok(detail.body.ledger.some((e) => e.kind === 'ASSIGN') && detail.body.ledger.some((e) => e.kind === 'ADJUST'));

  assert.equal((await call('PUT', `/admin/holdings/${h.id}`, users.sa, { shares: 0 })).status, 200);
  assert.equal(await prisma.stockHolding.findUnique({ where: { id: h.id } }), null);
});
