// src/services/stockAssignments.js
//
// The super admin's hand on the share register: grant shares to a member,
// correct a holding, and see who holds what.
//
// An assignment is NOT a purchase. Nothing is charged against the member's
// profit (walletService.stockNetFor reads stock_orders, and these write none)
// and nothing moves in the stock wallet; the grant is recorded in the stock
// ledger as ASSIGN / ADJUST with walletDelta 0. It still counts against the
// market: held shares come out of `marketShares`, so an assignment cannot
// create shares that do not exist.
//
// Same lock order as stockTrading: member first, then listing.
const prisma = require('../utils/prismaClient');
const walletService = require('./walletService');
const notifier = require('./notifier');
const { logActivity } = require('./activityLog');
const { StockError, bad, posInt, posNum, str, lock, price4 } = require('./stockMarket');
const { stockWalletFor, portfolio, myLedger, myRequests } = require('./stockTrading');

const { money } = walletService;

const note = (v) => {
  const s = str(v);
  if (s.length > 500) throw bad('The note is too long (500 characters at most).');
  return s || null;
};

const heldOf = async (tx, listingId) => (await tx.stockHolding.aggregate({ where: { listingId }, _sum: { shares: true } }))._sum.shares || 0;
const tradable = (l) => l && ['LISTED', 'HALTED'].includes(l.status);

async function memberOrThrow(client, userId) {
  const u = await client.user.findFirst({ where: { id: userId, deletedAt: null, role: 'MEMBER' }, select: { id: true, name: true, email: true, status: true } });
  if (!u) throw new StockError(404, 'Member not found.');
  return u;
}

// ── write ──────────────────────────────────────
async function assignShares(admin, body) {
  const userId = str(body.userId);
  const listingId = str(body.listingId);
  const shares = posInt(body.shares, 'Number of shares');
  const memo = note(body.note);
  if (!userId || !listingId) throw bad('Choose a member and a stock.');

  const out = await prisma.$transaction(async (tx) => {
    await lock(tx, `stock-user:${userId}`);
    await lock(tx, `stock-listing:${listingId}`);
    const member = await memberOrThrow(tx, userId);
    const l = await tx.stockListing.findUnique({ where: { id: listingId } });
    if (!tradable(l)) throw new StockError(404, 'Only a listed stock can be assigned.');

    const left = l.marketShares - await heldOf(tx, listingId);
    if (shares > left) throw bad(left > 0 ? `Only ${left} share${left === 1 ? '' : 's'} left on the market.` : 'No shares are left on the market.');

    const price = body.price === undefined || body.price === null || body.price === '' ? l.sharePrice : price4(posNum(body.price, 'Price per share'));
    const amount = money(shares * price);
    await tx.stockHolding.upsert({
      where: { userId_listingId: { userId, listingId } },
      create: { userId, listingId, shares, costBasis: amount },
      update: { shares: { increment: shares }, costBasis: { increment: amount } },
    });
    const wallet = await stockWalletFor(userId, tx);
    await tx.stockLedgerEntry.create({
      data: {
        userId, kind: 'ASSIGN', listingId, symbol: l.symbol, shares, price, amount, walletDelta: 0, balanceAfter: wallet.balance,
        description: `Assigned ${shares} × ${l.symbol} @ €${price} by ${admin.name}${memo ? ` – ${memo}` : ''}`, reference: null,
      },
    });
    return { member, symbol: l.symbol, amount, price };
  });

  logActivity({
    type: 'STOCK_ASSIGNED', title: `${admin.name} assigned ${shares} × ${out.symbol} to ${out.member.name}`,
    actorId: admin.id, actorName: admin.name, targetId: out.member.id, targetName: out.member.name, amount: out.amount,
    metadata: { listingId, shares, price: out.price },
  });
  notifier.notify([userId], { type: 'STOCK_REQUEST', title: 'Shares added to your portfolio', message: `${shares} × ${out.symbol} was added to your stock investment.`, link: '/my-stocks' });
  return { ok: true };
}

async function updateHolding(admin, holdingId, body) {
  const first = await prisma.stockHolding.findUnique({ where: { id: holdingId } });
  if (!first) throw new StockError(404, 'Holding not found.');
  const n = Number(body.shares);
  if (!Number.isInteger(n) || n < 0) throw bad('Shares must be a whole number, zero or more.');
  const memo = note(body.note);
  const hasPrice = body.avgPrice !== undefined && body.avgPrice !== null && body.avgPrice !== '';
  const avg = hasPrice ? price4(posNum(body.avgPrice, 'Average price')) : null;

  const out = await prisma.$transaction(async (tx) => {
    await lock(tx, `stock-user:${first.userId}`);
    await lock(tx, `stock-listing:${first.listingId}`);
    const h = await tx.stockHolding.findUnique({ where: { id: holdingId } });
    if (!h) throw new StockError(404, 'Holding not found.');
    const l = await tx.stockListing.findUnique({ where: { id: h.listingId } });

    if (n > h.shares) {
      const left = l.marketShares - await heldOf(tx, h.listingId);
      if (n - h.shares > left) throw bad(`Only ${left} more share${left === 1 ? '' : 's'} can be added; the rest are held by other members.`);
    }
    const basis = n === 0 ? 0 : avg !== null ? money(n * avg) : money(h.costBasis * (n / h.shares));
    if (n === 0) await tx.stockHolding.delete({ where: { id: h.id } });
    else await tx.stockHolding.update({ where: { id: h.id }, data: { shares: n, costBasis: basis } });

    const wallet = await stockWalletFor(h.userId, tx);
    await tx.stockLedgerEntry.create({
      data: {
        userId: h.userId, kind: 'ADJUST', listingId: h.listingId, symbol: l.symbol, shares: n, price: n ? price4(basis / n) : null,
        amount: basis, walletDelta: 0, balanceAfter: wallet.balance,
        description: `${admin.name} changed ${l.symbol} from ${h.shares} to ${n} share${n === 1 ? '' : 's'}${n ? ` (average €${price4(basis / n)})` : ' (removed)'}${memo ? ` – ${memo}` : ''}`,
        reference: null,
      },
    });
    return { h, symbol: l.symbol, basis };
  });

  logActivity({
    type: 'STOCK_HOLDING_ADJUSTED', title: `${admin.name} changed a ${out.symbol} holding from ${out.h.shares} to ${n} shares`,
    actorId: admin.id, actorName: admin.name, targetId: out.h.userId, amount: out.basis,
    metadata: { holdingId, listingId: out.h.listingId, from: out.h.shares, to: n },
  });
  notifier.notify([out.h.userId], { type: 'STOCK_REQUEST', title: 'Your share holding was updated', message: `${out.symbol}: you now hold ${n} share${n === 1 ? '' : 's'}.`, link: '/my-stocks' });
  return { ok: true };
}

// ── read ───────────────────────────────────────
/** Every member with what they hold: the super admin's register. */
async function holders({ q } = {}) {
  const term = str(q);
  const [members, holdings] = await Promise.all([
    prisma.user.findMany({
      where: {
        deletedAt: null, role: 'MEMBER',
        ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { email: { contains: term, mode: 'insensitive' } }] } : {}),
      },
      select: { id: true, name: true, email: true, status: true },
      orderBy: { name: 'asc' },
    }),
    prisma.stockHolding.findMany({ include: { listing: { select: { sharePrice: true } } } }),
  ]);
  const byUser = new Map();
  for (const h of holdings) {
    const a = byUser.get(h.userId) || { shares: 0, value: 0, invested: 0, stocks: 0 };
    a.shares += h.shares; a.value += h.shares * h.listing.sharePrice; a.invested += h.costBasis; a.stocks += 1;
    byUser.set(h.userId, a);
  }
  const rows = members.map((m) => {
    const a = byUser.get(m.id) || { shares: 0, value: 0, invested: 0, stocks: 0 };
    return { ...m, shares: a.shares, stocks: a.stocks, invested: money(a.invested), value: money(a.value) };
  }).sort((x, y) => y.value - x.value || x.name.localeCompare(y.name));
  return {
    members: rows,
    totals: { members: rows.length, holders: rows.filter((r) => r.shares > 0).length, shares: rows.reduce((s, r) => s + r.shares, 0), value: money(rows.reduce((s, r) => s + r.value, 0)) },
  };
}

/** One member's whole stock picture, for their profile page. */
async function memberStocks(userId) {
  const member = await memberOrThrow(prisma, userId);
  const [pf, ledger, requests, holdings] = await Promise.all([
    portfolio(userId), myLedger(userId, { limit: 100 }), myRequests(userId),
    prisma.stockHolding.findMany({ where: { userId }, select: { id: true, listingId: true } }),
  ]);
  const idOf = new Map(holdings.map((h) => [h.listingId, h.id]));
  return { member, ...pf, holdings: pf.holdings.map((h) => ({ ...h, holdingId: idOf.get(h.listingId) })), ledger: ledger.entries, requests };
}

module.exports = { assignShares, updateHolding, holders, memberStocks };
