// src/services/stockTrading.js
//
// How a member's money moves through the stock market. Three accounts, kept
// apart on purpose:
//
//   buy            a REQUEST. The member's balance is deliberately NOT checked and
//                  nothing is reserved: the request always reaches a super admin,
//                  who sees the member's balance and decides. Approval prices it
//                  at the share price in force THEN, and the cost is recorded
//                  against the member's profit (walletService.stockNetFor).
//   stock wallet   SELL is instant and pays here, never back into profit. Its
//                  balance is SUM(stock_ledger_entries.walletDelta).
//   withdrawal     taking money out of the stock wallet is a second request a
//                  super admin approves; PENDING reserves it, approval debits it.
//
// Every one of those writes a row in stock_ledger_entries, which is the stock
// ledger and is NOT the `transactions` table, so stock activity never appears
// in a member's ordinary transaction list.
const prisma = require('../utils/prismaClient');
const walletService = require('./walletService');
const notifier = require('./notifier');
const { logActivity } = require('./activityLog');
const { StockError, bad, posInt, posNum, need, str, lock, price4 } = require('./stockMarket');

const { money } = walletService;

const note = (v) => {
  const s = str(v);
  if (s.length > 500) throw bad('The note is too long (500 characters at most).');
  return s || null;
};

/** The stock wallet, derived from the stock ledger. Pass a tx to read inside one. */
async function stockWalletFor(userId, client = prisma) {
  const [ledger, pending, sold, withdrawn] = await Promise.all([
    client.stockLedgerEntry.aggregate({ where: { userId }, _sum: { walletDelta: true } }),
    client.stockWithdrawal.aggregate({ where: { userId, status: 'PENDING' }, _sum: { amount: true } }),
    client.stockLedgerEntry.aggregate({ where: { userId, kind: 'SELL' }, _sum: { amount: true } }),
    client.stockLedgerEntry.aggregate({ where: { userId, kind: 'WITHDRAWAL' }, _sum: { amount: true } }),
  ]);
  const balance = money(ledger._sum.walletDelta || 0);
  const pendingWithdrawal = money(pending._sum.amount || 0);
  return {
    balance, pendingWithdrawal, available: money(balance - pendingWithdrawal),
    totalSold: money(sold._sum.amount || 0), totalWithdrawn: money(withdrawn._sum.amount || 0), currency: 'EUR',
  };
}

const requireMember = (user) => {
  if (user.role !== 'MEMBER') throw new StockError(403, 'Only members can trade shares.');
};

const heldOf = async (tx, listingId) => (await tx.stockHolding.aggregate({ where: { listingId }, _sum: { shares: true } }))._sum.shares || 0;
const leftOnMarket = (n) => (n > 0 ? `Only ${n} share${n === 1 ? '' : 's'} left on the market.` : 'No shares are left on the market.');

async function frozenCheck(tx, userId) {
  const wallet = await tx.wallet.findUnique({ where: { userId } });
  if (!wallet) throw new StockError(404, 'Wallet not found.');
  if (wallet.frozen) throw new StockError(403, 'This wallet is frozen.');
}

const toSupers = (payload, exclude) => notifier.notifyAdmins({ ...payload, link: '/admin/stocks#requests' }, { superOnly: true, exclude });

// ── member: buy request ────────────────────────
async function requestBuy(user, listingId, sharesRaw, noteRaw) {
  requireMember(user);
  const shares = posInt(sharesRaw, 'Number of shares');
  const memo = note(noteRaw);

  const out = await prisma.$transaction(async (tx) => {
    await lock(tx, `stock-user:${user.id}`);
    const l = await tx.stockListing.findUnique({ where: { id: listingId } });
    if (!l || !['LISTED', 'HALTED'].includes(l.status)) throw new StockError(404, 'Stock not found.');
    if (l.status === 'HALTED') throw bad(`Trading in ${l.symbol} is halted.`);
    await frozenCheck(tx, user.id);

    // The market only shrinks on approval, but a member cannot ask for more than is left
    // after what they have already asked for.
    const left = l.marketShares - await heldOf(tx, listingId);
    const mine = (await tx.stockBuyRequest.aggregate({ where: { userId: user.id, listingId, status: 'PENDING' }, _sum: { shares: true } }))._sum.shares || 0;
    if (shares > left - mine) {
      throw bad(mine > 0 && left > mine
        ? `You already have ${mine} pending; only ${left - mine} more can be requested (${left} left on the market).`
        : leftOnMarket(Math.max(0, left - mine)));
    }

    const amount = money(shares * l.sharePrice);
    const request = await tx.stockBuyRequest.create({
      data: { userId: user.id, listingId, shares, quotedPrice: l.sharePrice, quotedAmount: amount, note: memo },
    });
    return { request, symbol: l.symbol };
  });

  logActivity({
    type: 'STOCK_BUY_REQUESTED', title: `${user.name} requested ${shares} × ${out.symbol}`,
    actorId: user.id, actorName: user.name, targetId: user.id, targetName: user.name, amount: out.request.quotedAmount,
    metadata: { requestId: out.request.id, listingId },
  });
  toSupers({ type: 'STOCK_REQUEST', title: 'Share purchase awaiting approval', message: `${user.name} requested ${shares} × ${out.symbol}.`, data: { requestId: out.request.id } }, [user.id]);
  return { request: out.request };
}

async function cancelRequest(user, id, kind) {
  const model = kind === 'withdrawal' ? 'stockWithdrawal' : 'stockBuyRequest';
  await prisma.$transaction(async (tx) => {
    await lock(tx, `stock-user:${user.id}`);
    const r = await tx[model].findUnique({ where: { id } });
    if (!r || r.userId !== user.id) throw new StockError(404, 'Request not found.');
    if (r.status !== 'PENDING') throw bad('Only a pending request can be cancelled.');
    await tx[model].update({ where: { id }, data: { status: 'CANCELLED' } });
    await walletService.syncWallet(user.id, tx);
  });
  return { ok: true };
}

// ── member: sell (instant, pays the stock wallet) ──
async function sell(user, listingId, sharesRaw) {
  requireMember(user);
  const shares = posInt(sharesRaw, 'Number of shares');

  const result = await prisma.$transaction(async (tx) => {
    await lock(tx, `stock-user:${user.id}`);
    await lock(tx, `stock-listing:${listingId}`);
    const l = await tx.stockListing.findUnique({ where: { id: listingId } });
    if (!l || !['LISTED', 'HALTED'].includes(l.status)) throw new StockError(404, 'Stock not found.');
    if (l.status === 'HALTED') throw bad(`Trading in ${l.symbol} is halted.`);
    await frozenCheck(tx, user.id);

    const holding = await tx.stockHolding.findUnique({ where: { userId_listingId: { userId: user.id, listingId } } });
    if (!holding || holding.shares < shares) throw bad(`You hold ${holding?.shares || 0} share${holding?.shares === 1 ? '' : 's'} of ${l.symbol}.`);
    const left = holding.shares - shares;
    if (left === 0) await tx.stockHolding.delete({ where: { id: holding.id } });
    else await tx.stockHolding.update({ where: { id: holding.id }, data: { shares: left, costBasis: money(holding.costBasis * (left / holding.shares)) } });

    const amount = money(shares * l.sharePrice);
    const order = await tx.stockOrder.create({ data: { userId: user.id, listingId, side: 'SELL', shares, price: l.sharePrice, amount } });
    const before = await stockWalletFor(user.id, tx);
    await tx.stockLedgerEntry.create({
      data: {
        userId: user.id, kind: 'SELL', listingId, symbol: l.symbol, shares, price: l.sharePrice, amount,
        walletDelta: amount, balanceAfter: money(before.balance + amount),
        description: `Sold ${shares} × ${l.symbol} @ €${l.sharePrice}`, reference: order.id,
      },
    });
    return { order, symbol: l.symbol, amount, wallet: await stockWalletFor(user.id, tx) };
  });

  logActivity({
    type: 'STOCK_SOLD', title: `${user.name} sold ${shares} × ${result.symbol}`,
    actorId: user.id, actorName: user.name, targetId: user.id, targetName: user.name, amount: result.amount,
    metadata: { orderId: result.order.id, listingId },
  });
  return { order: result.order, stockWallet: result.wallet };
}

// ── member: stock wallet withdrawal ────────────
async function requestWithdrawal(user, body) {
  requireMember(user);
  const amount = money(posNum(body.amount, 'Amount'));
  const memo = note(body.note);

  const w = await prisma.$transaction(async (tx) => {
    await lock(tx, `stock-user:${user.id}`);
    await frozenCheck(tx, user.id);
    const wallet = await stockWalletFor(user.id, tx);
    if (amount > wallet.available) {
      throw bad(`Your stock wallet has €${wallet.available.toLocaleString()} available to withdraw.`);
    }
    return tx.stockWithdrawal.create({ data: { userId: user.id, amount, note: memo } });
  });

  logActivity({
    type: 'STOCK_WITHDRAWAL_REQUESTED', title: `${user.name} requested a stock wallet withdrawal`,
    actorId: user.id, actorName: user.name, targetId: user.id, targetName: user.name, amount, metadata: { withdrawalId: w.id },
  });
  toSupers({ type: 'STOCK_REQUEST', title: 'Stock wallet withdrawal awaiting approval', message: `${user.name} requested a withdrawal.`, data: { withdrawalId: w.id } }, [user.id]);
  return { withdrawal: w };
}

// ── member reads ───────────────────────────────
async function portfolio(userId) {
  const [holdings, pendingBuys, wallet, breakdown] = await Promise.all([
    prisma.stockHolding.findMany({ where: { userId }, include: { listing: true } }),
    prisma.stockBuyRequest.findMany({ where: { userId, status: 'PENDING' }, orderBy: { createdAt: 'desc' }, include: { listing: { select: { symbol: true, shortName: true, sharePrice: true } } } }),
    stockWalletFor(userId),
    walletService.getWalletBreakdown(userId),
  ]);
  const rows = holdings.map((h) => {
    const value = money(h.shares * h.listing.sharePrice);
    return {
      listingId: h.listingId, symbol: h.listing.symbol, shortName: h.listing.shortName, status: h.listing.status,
      shares: h.shares, avgPrice: price4(h.costBasis / h.shares), price: h.listing.sharePrice,
      invested: money(h.costBasis), value, returns: money(value - h.costBasis),
      returnsPct: h.costBasis ? Math.round(((value - h.costBasis) / h.costBasis) * 10000) / 100 : 0,
    };
  });
  const invested = money(rows.reduce((s, r) => s + r.invested, 0));
  const value = money(rows.reduce((s, r) => s + r.value, 0));
  return {
    holdings: rows,
    summary: {
      invested, value, returns: money(value - invested),
      returnsPct: invested ? Math.round(((value - invested) / invested) * 10000) / 100 : 0,
      shares: rows.reduce((s, r) => s + r.shares, 0),
    },
    stockWallet: wallet,
    pendingBuys: pendingBuys.map((r) => ({
      id: r.id, listingId: r.listingId, symbol: r.listing.symbol, shortName: r.listing.shortName,
      shares: r.shares, quotedPrice: r.quotedPrice, quotedAmount: r.quotedAmount, currentPrice: r.listing.sharePrice, createdAt: r.createdAt,
    })),
    availableProfit: breakdown.availableProfit,
  };
}

async function myRequests(userId) {
  const [buys, withdrawals] = await Promise.all([
    prisma.stockBuyRequest.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100, include: { listing: { select: { symbol: true, shortName: true } } } }),
    prisma.stockWithdrawal.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100 }),
  ]);
  return {
    buyRequests: buys.map((r) => ({
      id: r.id, symbol: r.listing.symbol, shortName: r.listing.shortName, shares: r.shares, quotedPrice: r.quotedPrice,
      quotedAmount: r.quotedAmount, note: r.note, status: r.status, rejectReason: r.rejectReason, createdAt: r.createdAt, reviewedAt: r.reviewedAt,
    })),
    withdrawals: withdrawals.map((w) => ({ id: w.id, amount: w.amount, note: w.note, status: w.status, rejectReason: w.rejectReason, createdAt: w.createdAt, reviewedAt: w.reviewedAt })),
  };
}

async function myLedger(userId, { page = 1, limit = 50 } = {}) {
  const take = Math.min(100, Math.max(1, Number(limit) || 50));
  const skip = (Math.max(1, Number(page) || 1) - 1) * take;
  const [rows, total, wallet] = await Promise.all([
    prisma.stockLedgerEntry.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take, skip }),
    prisma.stockLedgerEntry.count({ where: { userId } }),
    stockWalletFor(userId),
  ]);
  return { entries: rows, total, pages: Math.max(1, Math.ceil(total / take)), stockWallet: wallet };
}

// ── super admin: decide ────────────────────────
async function approveBuy(admin, id) {
  const first = await prisma.stockBuyRequest.findUnique({ where: { id } });
  if (!first) throw new StockError(404, 'Request not found.');

  const out = await prisma.$transaction(async (tx) => {
    await lock(tx, `stock-user:${first.userId}`);
    await lock(tx, `stock-listing:${first.listingId}`);
    const r = await tx.stockBuyRequest.findUnique({ where: { id } });
    if (r.status !== 'PENDING') throw bad('This request has already been decided.');
    const l = await tx.stockListing.findUnique({ where: { id: r.listingId } });
    if (!l || l.status !== 'LISTED') throw bad(`${l ? l.symbol : 'This stock'} is not open for trading, so the purchase cannot be approved.`);
    await frozenCheck(tx, r.userId);

    const left = l.marketShares - await heldOf(tx, r.listingId);
    if (r.shares > left) throw bad(leftOnMarket(left));

    const price = l.sharePrice;
    const amount = money(r.shares * price);
    const order = await tx.stockOrder.create({ data: { userId: r.userId, listingId: r.listingId, side: 'BUY', shares: r.shares, price, amount } });
    await tx.stockHolding.upsert({
      where: { userId_listingId: { userId: r.userId, listingId: r.listingId } },
      create: { userId: r.userId, listingId: r.listingId, shares: r.shares, costBasis: amount },
      update: { shares: { increment: r.shares }, costBasis: { increment: amount } },
    });
    await tx.stockBuyRequest.update({ where: { id }, data: { status: 'APPROVED', reviewedById: admin.id, reviewedAt: new Date(), orderId: order.id } });
    await walletService.syncWallet(r.userId, tx);
    const wallet = await stockWalletFor(r.userId, tx);
    await tx.stockLedgerEntry.create({
      data: {
        userId: r.userId, kind: 'BUY', listingId: r.listingId, symbol: l.symbol, shares: r.shares, price, amount,
        walletDelta: 0, balanceAfter: wallet.balance,
        description: `Bought ${r.shares} × ${l.symbol} @ €${price} (paid from profit)`, reference: order.id,
      },
    });
    return { r, symbol: l.symbol, amount, orderId: order.id };
  });

  logActivity({
    type: 'STOCK_BOUGHT', title: `${admin.name} approved ${out.r.shares} × ${out.symbol} for a member`,
    actorId: admin.id, actorName: admin.name, targetId: out.r.userId, amount: out.amount,
    metadata: { requestId: id, orderId: out.orderId, listingId: out.r.listingId },
  });
  notifier.notify([out.r.userId], { type: 'STOCK_REQUEST', title: 'Share purchase approved', message: `You now hold ${out.r.shares} more × ${out.symbol}.`, link: '/stocks#portfolio' });
  return { ok: true };
}

async function rejectBuy(admin, id, reason) {
  const why = need(reason, 'A reason', 500);
  const first = await prisma.stockBuyRequest.findUnique({ where: { id }, include: { listing: { select: { symbol: true } } } });
  if (!first) throw new StockError(404, 'Request not found.');
  await prisma.$transaction(async (tx) => {
    await lock(tx, `stock-user:${first.userId}`);
    const r = await tx.stockBuyRequest.findUnique({ where: { id } });
    if (r.status !== 'PENDING') throw bad('This request has already been decided.');
    await tx.stockBuyRequest.update({ where: { id }, data: { status: 'REJECTED', rejectReason: why, reviewedById: admin.id, reviewedAt: new Date() } });
    await walletService.syncWallet(r.userId, tx);
  });
  logActivity({ type: 'STOCK_BUY_REJECTED', title: `${admin.name} rejected a purchase of ${first.listing.symbol}`, actorId: admin.id, actorName: admin.name, targetId: first.userId, metadata: { requestId: id } });
  notifier.notify([first.userId], { type: 'STOCK_REQUEST', title: 'Share purchase rejected', message: `${first.listing.symbol}: ${why}`, link: '/stocks#portfolio' });
  return { ok: true };
}

async function approveWithdrawal(admin, id) {
  const first = await prisma.stockWithdrawal.findUnique({ where: { id } });
  if (!first) throw new StockError(404, 'Request not found.');
  const out = await prisma.$transaction(async (tx) => {
    await lock(tx, `stock-user:${first.userId}`);
    const w = await tx.stockWithdrawal.findUnique({ where: { id } });
    if (w.status !== 'PENDING') throw bad('This request has already been decided.');
    await frozenCheck(tx, w.userId);
    const wallet = await stockWalletFor(w.userId, tx);
    if (w.amount > wallet.balance) throw bad(`The member's stock wallet holds only €${wallet.balance.toLocaleString()}.`);
    await tx.stockWithdrawal.update({ where: { id }, data: { status: 'APPROVED', reviewedById: admin.id, reviewedAt: new Date() } });
    await tx.stockLedgerEntry.create({
      data: {
        userId: w.userId, kind: 'WITHDRAWAL', amount: w.amount, walletDelta: -w.amount, balanceAfter: money(wallet.balance - w.amount),
        description: 'Withdrawal from stock wallet', reference: w.id,
      },
    });
    return w;
  });
  logActivity({ type: 'STOCK_WITHDRAWAL_APPROVED', title: `${admin.name} approved a stock wallet withdrawal`, actorId: admin.id, actorName: admin.name, targetId: out.userId, amount: out.amount, metadata: { withdrawalId: id } });
  notifier.notify([out.userId], { type: 'STOCK_REQUEST', title: 'Withdrawal approved', message: 'Your stock wallet withdrawal was approved.', link: '/stocks#portfolio' });
  return { ok: true };
}

async function rejectWithdrawal(admin, id, reason) {
  const why = need(reason, 'A reason', 500);
  const first = await prisma.stockWithdrawal.findUnique({ where: { id } });
  if (!first) throw new StockError(404, 'Request not found.');
  await prisma.$transaction(async (tx) => {
    await lock(tx, `stock-user:${first.userId}`);
    const w = await tx.stockWithdrawal.findUnique({ where: { id } });
    if (w.status !== 'PENDING') throw bad('This request has already been decided.');
    await tx.stockWithdrawal.update({ where: { id }, data: { status: 'REJECTED', rejectReason: why, reviewedById: admin.id, reviewedAt: new Date() } });
  });
  logActivity({ type: 'STOCK_WITHDRAWAL_REJECTED', title: `${admin.name} rejected a stock wallet withdrawal`, actorId: admin.id, actorName: admin.name, targetId: first.userId, amount: first.amount, metadata: { withdrawalId: id } });
  notifier.notify([first.userId], { type: 'STOCK_REQUEST', title: 'Withdrawal rejected', message: why, link: '/stocks#portfolio' });
  return { ok: true };
}

/** The super admin's queue: both kinds, with what the approver needs to decide. */
async function adminRequests({ status = 'PENDING' } = {}) {
  const where = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(status) ? { status } : {};
  const [buys, withdrawals] = await Promise.all([
    prisma.stockBuyRequest.findMany({
      where, orderBy: { createdAt: 'desc' }, take: 200,
      include: { user: { select: { id: true, name: true, email: true } }, listing: { select: { symbol: true, shortName: true, sharePrice: true, status: true } } },
    }),
    prisma.stockWithdrawal.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200, include: { user: { select: { id: true, name: true, email: true } } } }),
  ]);
  const ids = [...new Set([...buys, ...withdrawals].map((r) => r.userId))];
  const [profit, wallets] = await Promise.all([
    walletService.getWalletBreakdownsFor(ids),
    Promise.all(ids.map(async (id) => [id, await stockWalletFor(id)])),
  ]);
  const walletOf = new Map(wallets);
  return {
    buyRequests: buys.map((r) => ({
      id: r.id, status: r.status, createdAt: r.createdAt, reviewedAt: r.reviewedAt, rejectReason: r.rejectReason, note: r.note,
      member: r.user, symbol: r.listing.symbol, shortName: r.listing.shortName, listingStatus: r.listing.status,
      shares: r.shares, quotedPrice: r.quotedPrice, quotedAmount: r.quotedAmount,
      currentPrice: r.listing.sharePrice, currentAmount: money(r.shares * r.listing.sharePrice),
      memberAvailableProfit: r.status === 'PENDING' ? profit.get(r.userId)?.availableProfit ?? 0 : null,
    })),
    withdrawals: withdrawals.map((w) => ({
      id: w.id, status: w.status, createdAt: w.createdAt, reviewedAt: w.reviewedAt, rejectReason: w.rejectReason, note: w.note,
      member: w.user, amount: w.amount, memberStockBalance: walletOf.get(w.userId)?.balance ?? 0,
    })),
    pending: {
      buy: await prisma.stockBuyRequest.count({ where: { status: 'PENDING' } }),
      withdrawal: await prisma.stockWithdrawal.count({ where: { status: 'PENDING' } }),
    },
  };
}

module.exports = {
  stockWalletFor, requestBuy, cancelRequest, sell, requestWithdrawal,
  portfolio, myRequests, myLedger,
  approveBuy, rejectBuy, approveWithdrawal, rejectWithdrawal, adminRequests,
};
