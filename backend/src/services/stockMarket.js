// src/services/stockMarket.js
//
// The stock market: projects and companies listed as shares, priced by their
// valuation, traded by members with PROFIT only.
//
//   listing   admin drafts it (PENDING) -> super admin approves (LISTED)
//   price     valuation / totalShares. It moves ONLY when an admin posts a
//             valuation update, which must carry a news post. Trades never
//             move it: members buy and sell at the posted price.
//   supply    marketShares is what members may hold in total; what is left is
//             marketShares minus the shares members currently hold. A sell
//             returns shares to that pool.
//   money     buying, selling and the stock wallet live in stockTrading.js.
//             Approved buys net out of availableProfit in walletService, so
//             the profit check and the balance a member sees cannot disagree.
const prisma = require('../utils/prismaClient');
const walletService = require('./walletService');
const notifier = require('./notifier');
const mailer = require('./mailer');
const { logActivity } = require('./activityLog');

const { money } = walletService;
const price4 = (n) => Math.round((n + Number.EPSILON) * 10000) / 10000;

class StockError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new StockError(400, m);

const RANGES = {
  '1D': 864e5, '1W': 7 * 864e5, '1M': 30 * 864e5, '3M': 91 * 864e5,
  '6M': 182 * 864e5, '1Y': 365 * 864e5, '5Y': 5 * 365 * 864e5, ALL: null,
};

// ── helpers ────────────────────────────────────
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const posNum = (v, label) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw bad(`${label} must be a number greater than 0.`);
  return n;
};
const posInt = (v, label) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0 || n > 2e9) throw bad(`${label} must be a whole number greater than 0.`);
  return n;
};
const anyNum = (v, label) => {
  if (v === '' || v == null) throw bad(`${label} is required.`);
  const n = Number(v);
  if (!Number.isFinite(n)) throw bad(`${label} must be a number.`);
  return n;
};
const need = (v, label, max = 5000) => {
  const s = str(v);
  if (!s) throw bad(`${label} is required.`);
  if (s.length > max) throw bad(`${label} is too long.`);
  return s;
};
const needDate = (v, label) => {
  const d = new Date(v);
  if (!v || Number.isNaN(d.getTime())) throw bad(`${label} must be a valid date.`);
  return d;
};
const parseTags = (v) => {
  const list = (Array.isArray(v) ? v : String(v || '').split(','))
    .map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  const uniq = [...new Set(list)].slice(0, 10);
  if (!uniq.length) throw bad('At least one tag is required.');
  if (uniq.some((t) => t.length > 30)) throw bad('Tags must be 30 characters or fewer.');
  return uniq;
};

// Serialise per member and per listing. Always taken in this order (member,
// then listing) so two trades can never wait on each other.
const lock = (tx, key) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;

async function sourceFor(sourceType, sourceId) {
  if (sourceType === 'PROJECT') {
    const p = await prisma.project.findUnique({ where: { id: sourceId }, select: { id: true, title: true, category: true, valuation: true, establishedAt: true, description: true, status: true } });
    if (!p) throw bad('That project does not exist.');
    if (p.status !== 'ACTIVE') throw bad(`${p.title} is not an active project, so it cannot be listed on the stock market.`);
    return { name: p.title, industry: p.category, valuation: p.valuation, establishedAt: p.establishedAt, field: 'projectId' };
  }
  if (sourceType === 'COMPANY') {
    const c = await prisma.company.findUnique({ where: { id: sourceId }, select: { id: true, name: true, category: true, valuation: true, establishedAt: true, status: true } });
    if (!c) throw bad('That company does not exist.');
    if (c.status !== 'ACTIVE') throw bad(`${c.name} is not an active company, so it cannot be listed on the stock market.`);
    return { name: c.name, industry: c.category, valuation: c.valuation, establishedAt: c.establishedAt, field: 'companyId' };
  }
  throw bad('Choose a project or a company to list.');
}

/** Everything the listing form asks for, validated. Valuation comes from the source, never the client. */
async function parseListing(body) {
  const sourceType = str(body.sourceType).toUpperCase();
  const src = await sourceFor(sourceType, str(body.sourceId));
  if (!src.valuation || src.valuation <= 0) {
    throw bad(`${src.name} has no valuation yet. Set one on its page before listing it.`);
  }
  const symbol = need(body.symbol, 'Ticker symbol', 8).toUpperCase();
  if (!/^[A-Z0-9]{2,8}$/.test(symbol)) throw bad('Ticker symbol must be 2-8 letters or digits.');

  const totalShares = posInt(body.totalShares, 'Total shares');
  const marketShares = posInt(body.marketShares, 'Market shares');
  if (marketShares > totalShares) throw bad('Market shares cannot exceed total shares.');

  return {
    data: {
      symbol,
      shortName: need(body.shortName, 'Short name', 60),
      shortDescription: need(body.shortDescription, 'Short description', 300),
      sourceType,
      [src.field]: str(body.sourceId),
      industry: need(body.industry, 'Industry', 80),
      mdCeo: need(body.mdCeo, 'MD / CEO', 120),
      foundedAt: needDate(body.foundedAt, 'Founded'),
      about: need(body.about, 'About', 8000),
      totalShares,
      marketShares,
      valuation: money(src.valuation),
      sharePrice: price4(src.valuation / totalShares),
      revenue: anyNum(body.revenue, 'Annual revenue'),
      netProfit: anyNum(body.netProfit, 'Annual net profit'),
    },
    field: src.field,
  };
}

const mapUnique = (e) => {
  if (e.code === 'P2002') {
    const t = String(e.meta?.target || '');
    if (t.includes('symbol')) return bad('That ticker symbol is already in use.');
    return bad('That project or company already has a listing.');
  }
  return e;
};

// ── serialisation ──────────────────────────────
async function soldByListing(ids) {
  if (!ids.length) return new Map();
  const rows = await prisma.stockHolding.groupBy({ by: ['listingId'], where: { listingId: { in: ids } }, _sum: { shares: true } });
  return new Map(rows.map((r) => [r.listingId, r._sum.shares || 0]));
}

/** Price 24h ago (last point before the cutoff), for the day-change figure. */
async function dayAgoPrices(ids) {
  const cutoff = new Date(Date.now() - 864e5);
  const out = new Map();
  await Promise.all(ids.map(async (id) => {
    const p = await prisma.stockPricePoint.findFirst({ where: { listingId: id, createdAt: { lte: cutoff } }, orderBy: { createdAt: 'desc' }, select: { price: true } });
    if (p) out.set(id, p.price);
  }));
  return out;
}

function present(l, sold = 0, prev = null) {
  const availableShares = Math.max(0, l.marketShares - sold);
  const ref = prev ?? l.sharePrice;
  return {
    id: l.id, symbol: l.symbol, shortName: l.shortName, shortDescription: l.shortDescription,
    sourceType: l.sourceType, projectId: l.projectId, companyId: l.companyId,
    industry: l.industry, mdCeo: l.mdCeo, foundedAt: l.foundedAt, about: l.about,
    totalShares: l.totalShares, marketShares: l.marketShares, soldShares: sold, availableShares,
    valuation: l.valuation, sharePrice: l.sharePrice,
    dayChange: price4(l.sharePrice - ref),
    dayChangePct: ref ? Math.round(((l.sharePrice - ref) / ref) * 10000) / 100 : 0,
    revenue: l.revenue, netProfit: l.netProfit,
    status: l.status, rejectReason: l.rejectReason,
    createdAt: l.createdAt, approvedAt: l.approvedAt,
  };
}

async function presentMany(rows) {
  const ids = rows.map((r) => r.id);
  const [sold, prev] = await Promise.all([soldByListing(ids), dayAgoPrices(ids)]);
  return rows.map((r) => present(r, sold.get(r.id) || 0, prev.get(r.id) ?? null));
}

const postShape = (p) => ({
  id: p.id, listingId: p.listingId, kind: p.kind, title: p.title, shortDescription: p.shortDescription,
  description: p.description, tags: p.tags, imageUrl: p.imageUrl, eventDate: p.eventDate,
  valuationBefore: p.valuationBefore, valuationAfter: p.valuationAfter,
  priceBefore: p.priceBefore, priceAfter: p.priceAfter, createdAt: p.createdAt,
  ...(p.listing ? { symbol: p.listing.symbol, shortName: p.listing.shortName } : {}),
});

// ── member reads ───────────────────────────────
async function listMarket({ q, industry, sort }) {
  const where = { status: { in: ['LISTED', 'HALTED'] } };
  if (industry) where.industry = industry;
  if (q) where.OR = [
    { shortName: { contains: q, mode: 'insensitive' } },
    { symbol: { contains: q, mode: 'insensitive' } },
  ];
  const rows = await prisma.stockListing.findMany({ where, orderBy: { symbol: 'asc' } });
  let out = await presentMany(rows);
  const by = {
    gainers: (a, b) => b.dayChangePct - a.dayChangePct,
    losers: (a, b) => a.dayChangePct - b.dayChangePct,
    price: (a, b) => b.sharePrice - a.sharePrice,
    cap: (a, b) => b.valuation - a.valuation,
  }[sort];
  if (by) out = out.sort(by);

  const industries = [...new Set((await prisma.stockListing.findMany({ where: { status: { in: ['LISTED', 'HALTED'] } }, select: { industry: true } })).map((r) => r.industry))].sort();
  return { stocks: out, industries };
}

async function loadVisible(id, user) {
  const l = await prisma.stockListing.findUnique({ where: { id } });
  const admin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
  if (!l || (!admin && !['LISTED', 'HALTED'].includes(l.status))) throw new StockError(404, 'Stock not found.');
  return l;
}

async function stockDetail(id, user) {
  const l = await loadVisible(id, user);
  const [[p], holding, posts, yearPts, pending] = await Promise.all([
    presentMany([l]),
    prisma.stockHolding.findUnique({ where: { userId_listingId: { userId: user.id, listingId: id } } }),
    prisma.stockPost.findMany({ where: { listingId: id }, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.stockPricePoint.findMany({ where: { listingId: id, createdAt: { gte: new Date(Date.now() - RANGES['1Y']) } }, select: { price: true } }),
    // Pending requests take nothing off the market; they only narrow what THIS member may still ask for.
    user.role === 'MEMBER'
      ? prisma.stockBuyRequest.aggregate({ where: { userId: user.id, listingId: id, status: 'PENDING' }, _sum: { shares: true } })
      : null,
  ]);
  const myPending = pending?._sum.shares || 0;
  const prices = yearPts.map((x) => x.price).concat(l.sharePrice);
  const first = await prisma.stockPricePoint.findFirst({ where: { listingId: id }, orderBy: { createdAt: 'asc' } });

  const stats = {
    marketCap: l.valuation,
    high52: Math.max(...prices), low52: Math.min(...prices),
    eps: price4(l.netProfit / l.totalShares),
    revenuePerShare: price4(l.revenue / l.totalShares),
    peRatio: l.netProfit > 0 ? Math.round((l.valuation / l.netProfit) * 100) / 100 : null,
    priceToSales: l.revenue > 0 ? Math.round((l.valuation / l.revenue) * 100) / 100 : null,
    netMargin: l.revenue > 0 ? Math.round((l.netProfit / l.revenue) * 10000) / 100 : null,
    sinceListingPct: first?.price ? Math.round(((l.sharePrice - first.price) / first.price) * 10000) / 100 : 0,
    floatPct: Math.round((l.marketShares / l.totalShares) * 10000) / 100,
  };

  let position = null;
  if (holding) {
    const value = money(holding.shares * l.sharePrice);
    position = {
      shares: holding.shares, costBasis: money(holding.costBasis), avgPrice: price4(holding.costBasis / holding.shares),
      value, returns: money(value - holding.costBasis),
      returnsPct: holding.costBasis ? Math.round(((value - holding.costBasis) / holding.costBasis) * 10000) / 100 : 0,
    };
  }
  const breakdown = user.role === 'MEMBER' ? await walletService.getWalletBreakdown(user.id) : null;
  return {
    stock: p, stats, position, posts: posts.map(postShape),
    myPending, requestable: Math.max(0, p.availableShares - myPending),
    availableProfit: breakdown ? breakdown.availableProfit : null,
  };
}

async function chart(id, range, user) {
  const l = await loadVisible(id, user);
  const key = RANGES[range] === undefined ? '1M' : range;
  const now = Date.now();
  const ms = RANGES[key];
  const from = ms == null ? null : new Date(now - ms);

  const inRange = await prisma.stockPricePoint.findMany({
    where: { listingId: id, ...(from ? { createdAt: { gte: from } } : {}) },
    orderBy: { createdAt: 'asc' }, select: { price: true, valuation: true, createdAt: true },
  });
  const pts = inRange.map((x) => ({ t: x.createdAt.getTime(), price: x.price, valuation: x.valuation }));
  if (from) {
    // Carry the price in force at the start of the window, so a quiet week is a flat line, not an empty chart.
    const before = await prisma.stockPricePoint.findFirst({ where: { listingId: id, createdAt: { lt: from } }, orderBy: { createdAt: 'desc' } });
    if (before) pts.unshift({ t: from.getTime(), price: before.price, valuation: before.valuation });
  }
  pts.push({ t: now, price: l.sharePrice, valuation: l.valuation });
  if (pts.length === 1) pts.unshift({ ...pts[0], t: from ? from.getTime() : pts[0].t - 864e5 });

  const prices = pts.map((x) => x.price);
  const start = pts[0].price;
  return {
    range: key, points: pts,
    high: Math.max(...prices), low: Math.min(...prices),
    change: price4(l.sharePrice - start),
    changePct: start ? Math.round(((l.sharePrice - start) / start) * 10000) / 100 : 0,
  };
}

async function newsFeed({ listingId, kind, page = 1, limit = 20 }, user) {
  const admin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
  const where = { ...(listingId ? { listingId } : {}), ...(kind ? { kind } : {}), ...(admin ? {} : { listing: { status: { in: ['LISTED', 'HALTED'] } } }) };
  const take = Math.min(50, Math.max(1, Number(limit) || 20));
  const skip = (Math.max(1, Number(page) || 1) - 1) * take;
  const [rows, total] = await Promise.all([
    prisma.stockPost.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip, include: { listing: { select: { symbol: true, shortName: true } } } }),
    prisma.stockPost.count({ where }),
  ]);
  return { posts: rows.map(postShape), total, pages: Math.max(1, Math.ceil(total / take)) };
}

// ── admin ──────────────────────────────────────
async function adminSources() {
  const [projects, companies, taken] = await Promise.all([
    prisma.project.findMany({ where: { status: 'ACTIVE' }, select: { id: true, title: true, category: true, valuation: true, establishedAt: true }, orderBy: { title: 'asc' } }),
    prisma.company.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true, category: true, valuation: true, establishedAt: true }, orderBy: { name: 'asc' } }),
    prisma.stockListing.findMany({ select: { projectId: true, companyId: true } }),
  ]);
  const usedP = new Set(taken.map((t) => t.projectId).filter(Boolean));
  const usedC = new Set(taken.map((t) => t.companyId).filter(Boolean));
  return {
    projects: projects.map((p) => ({ id: p.id, name: p.title, industry: p.category, valuation: p.valuation, establishedAt: p.establishedAt, listed: usedP.has(p.id) })),
    companies: companies.map((c) => ({ id: c.id, name: c.name, industry: c.category, valuation: c.valuation, establishedAt: c.establishedAt, listed: usedC.has(c.id) })),
  };
}

async function adminListings() {
  const rows = await prisma.stockListing.findMany({ orderBy: { createdAt: 'desc' } });
  return { listings: await presentMany(rows) };
}

async function createListing(user, body) {
  const { data } = await parseListing(body);
  let row;
  try {
    row = await prisma.stockListing.create({ data: { ...data, createdById: user.id } });
  } catch (e) { throw mapUnique(e); }
  logActivity({ type: 'STOCK_LISTING_SUBMITTED', title: `Stock listing ${row.symbol} submitted by ${user.name}`, actorId: user.id, actorName: user.name, metadata: { listingId: row.id } });
  notifier.notifyAdmins({
    type: 'STOCK_LISTING', title: 'Stock listing awaiting approval',
    message: `${user.name} submitted ${row.shortName} (${row.symbol}) for listing.`, link: '/admin/stocks#approvals', data: { listingId: row.id },
  }, { superOnly: true, exclude: [user.id] });
  return { listing: present(row) };
}

async function updateListing(user, id, body) {
  const l = await prisma.stockListing.findUnique({ where: { id } });
  if (!l) throw new StockError(404, 'Listing not found.');
  if (!['PENDING', 'REJECTED'].includes(l.status)) {
    throw bad('A listed stock cannot be edited. Change its price with a valuation update.');
  }
  const { data, field } = await parseListing({ ...body, sourceType: body.sourceType || l.sourceType, sourceId: body.sourceId || l.projectId || l.companyId });
  const other = field === 'projectId' ? 'companyId' : 'projectId';
  let row;
  try {
    row = await prisma.stockListing.update({ where: { id }, data: { ...data, [other]: null, status: 'PENDING', rejectReason: null } });
  } catch (e) { throw mapUnique(e); }
  logActivity({ type: 'STOCK_LISTING_SUBMITTED', title: `Stock listing ${row.symbol} resubmitted by ${user.name}`, actorId: user.id, actorName: user.name, metadata: { listingId: id } });
  return { listing: present(row) };
}

async function deleteListing(id) {
  const l = await prisma.stockListing.findUnique({ where: { id } });
  if (!l) throw new StockError(404, 'Listing not found.');
  if (!['PENDING', 'REJECTED'].includes(l.status)) throw bad('Only a listing that never went live can be deleted. Halt trading instead.');
  await prisma.stockListing.delete({ where: { id } });
  return { ok: true };
}

/**
 * Mail every active member that a stock has just been listed. Runs after the
 * response is sent and never throws: a dead mail server must not undo or fail
 * an approval. One message per member, sent in sequence so a few hundred
 * members do not open a few hundred SMTP connections at once. Nothing is
 * queued, so a restart mid-send drops the remainder; the in-portal
 * notification (notifyEveryone) is the durable channel.
 */
function emailListing(row, exceptUserId) {
  setImmediate(async () => {
    try {
      const base = (process.env.FRONTEND_URL || 'http://localhost:3000').split(',')[0].trim().replace(/\/+$/, '');
      const stockUrl = `${base}/stocks/detail?id=${encodeURIComponent(row.id)}`;
      const [sold, members] = await Promise.all([
        soldByListing([row.id]),
        prisma.user.findMany({
          where: { deletedAt: null, status: 'ACTIVE', role: 'MEMBER', id: { not: exceptUserId } },
          select: { email: true, name: true },
        }),
      ]);
      const availableShares = Math.max(0, row.marketShares - (sold.get(row.id) || 0));
      for (const m of members) {
        if (!m.email) continue;
        try {
          await mailer.sendStockListedEmail({ to: m.email, memberName: m.name, listing: row, availableShares, stockUrl });
        } catch (err) {
          console.error(`[stocks] listing email to ${m.email} failed: ${err.message}`);
        }
      }
    } catch (err) {
      console.error(`[stocks] listing emails for ${row.symbol} failed: ${err.message}`);
    }
  });
}

async function decide(user, id, action, reason) {
  const l = await prisma.stockListing.findUnique({ where: { id } });
  if (!l) throw new StockError(404, 'Listing not found.');
  const log = (type, title) => logActivity({ type, title, actorId: user.id, actorName: user.name, metadata: { listingId: id } });

  if (action === 'approve') {
    if (l.status !== 'PENDING') throw bad('Only a pending listing can be approved.');
    // Price from the source's CURRENT valuation: a week may have passed since the form was filled in.
    const src = await sourceFor(l.sourceType, l.projectId || l.companyId);
    if (!src.valuation || src.valuation <= 0) throw bad('The source has no valuation any more.');
    const sharePrice = price4(src.valuation / l.totalShares);
    const row = await prisma.$transaction(async (tx) => {
      const r = await tx.stockListing.update({ where: { id }, data: { status: 'LISTED', approvedById: user.id, approvedAt: new Date(), valuation: money(src.valuation), sharePrice, rejectReason: null } });
      await tx.stockPricePoint.create({ data: { listingId: id, price: sharePrice, valuation: r.valuation } });
      return r;
    });
    log('STOCK_LISTING_APPROVED', `${row.symbol} listed by ${user.name}`);
    notifier.notify([l.createdById], { type: 'STOCK_LISTING', title: 'Stock listing approved', message: `${row.shortName} (${row.symbol}) is now live on the stock market.`, link: `/admin/stocks` });
    notifier.notifyEveryone({ type: 'STOCK_LISTING', title: `${row.symbol} is now listed`, message: `${row.shortName} is open for trading at €${row.sharePrice}.`, link: `/stocks/detail?id=${id}`, data: { listingId: id } }, { exceptUserId: l.createdById });
    emailListing(row, l.createdById);
    return { listing: present(row) };
  }
  if (action === 'reject') {
    if (l.status !== 'PENDING') throw bad('Only a pending listing can be rejected.');
    const why = need(reason, 'A reason', 500);
    const row = await prisma.stockListing.update({ where: { id }, data: { status: 'REJECTED', rejectReason: why } });
    log('STOCK_LISTING_REJECTED', `${row.symbol} rejected by ${user.name}`);
    notifier.notify([l.createdById], { type: 'STOCK_LISTING', title: 'Stock listing rejected', message: `${row.symbol}: ${why}`, link: '/admin/stocks' });
    return { listing: present(row) };
  }
  if (action === 'halt') {
    if (l.status !== 'LISTED') throw bad('Only a listed stock can be halted.');
    const row = await prisma.stockListing.update({ where: { id }, data: { status: 'HALTED' } });
    log('STOCK_TRADING_HALTED', `Trading in ${row.symbol} halted by ${user.name}`);
    return { listing: present(row) };
  }
  if (action === 'resume') {
    if (l.status !== 'HALTED') throw bad('Only a halted stock can be resumed.');
    const row = await prisma.stockListing.update({ where: { id }, data: { status: 'LISTED' } });
    log('STOCK_TRADING_RESUMED', `Trading in ${row.symbol} resumed by ${user.name}`);
    return { listing: present(row) };
  }
  throw new StockError(404, 'Not found');
}

/** The mandatory news half shared by valuation updates and plain news / event posts. */
function parsePost(body, imageUrl) {
  if (!imageUrl) throw bad('A feature image is required.');
  return {
    title: need(body.title, 'Title', 160),
    shortDescription: need(body.shortDescription, 'Short description', 300),
    description: need(body.description, 'Description', 20000),
    tags: parseTags(body.tags),
    imageUrl,
  };
}

async function updateValuation(user, id, body, imageUrl) {
  const post = parsePost(body, imageUrl);
  const valuation = money(posNum(body.valuation, 'New valuation'));
  const revenue = body.revenue === '' || body.revenue == null ? null : anyNum(body.revenue, 'Annual revenue');
  const netProfit = body.netProfit === '' || body.netProfit == null ? null : anyNum(body.netProfit, 'Annual net profit');

  const out = await prisma.$transaction(async (tx) => {
    await lock(tx, `stock-listing:${id}`);
    const l = await tx.stockListing.findUnique({ where: { id } });
    if (!l) throw new StockError(404, 'Listing not found.');
    if (!['LISTED', 'HALTED'].includes(l.status)) throw bad('Only a listed stock can be revalued.');
    if (valuation === l.valuation) throw bad('That is the current valuation. Enter a different one, or post a plain news item.');
    const sharePrice = price4(valuation / l.totalShares);
    const row = await tx.stockListing.update({ where: { id }, data: { valuation, sharePrice, ...(revenue != null ? { revenue } : {}), ...(netProfit != null ? { netProfit } : {}) } });
    await tx.stockPricePoint.create({ data: { listingId: id, price: sharePrice, valuation } });
    // The source's own valuation follows, so the portal never carries two figures for one asset.
    if (l.projectId) await tx.project.update({ where: { id: l.projectId }, data: { valuation } });
    if (l.companyId) await tx.company.update({ where: { id: l.companyId }, data: { valuation } });
    const created = await tx.stockPost.create({
      data: { ...post, listingId: id, kind: 'VALUATION', createdById: user.id, valuationBefore: l.valuation, valuationAfter: valuation, priceBefore: l.sharePrice, priceAfter: sharePrice },
    });
    return { row, post: created, before: l };
  });

  const up = out.row.sharePrice >= out.before.sharePrice;
  logActivity({
    type: 'STOCK_VALUATION_UPDATED', title: `${out.row.symbol} valuation ${up ? 'raised' : 'cut'} by ${user.name}`,
    description: `€${out.before.valuation} → €${out.row.valuation}`, actorId: user.id, actorName: user.name, amount: out.row.valuation, metadata: { listingId: id, postId: out.post.id },
  });
  const holders = await prisma.stockHolding.findMany({ where: { listingId: id }, select: { userId: true } });
  notifier.notify(holders.map((h) => h.userId), {
    type: 'STOCK_PRICE', title: `${out.row.symbol} ${up ? '▲' : '▼'} €${out.row.sharePrice}`,
    message: post.title, link: `/stocks/detail?id=${id}`, data: { listingId: id },
  });
  return { listing: present(out.row), post: postShape(out.post) };
}

async function addPost(user, id, body, imageUrl) {
  const kind = str(body.kind).toUpperCase();
  if (!['NEWS', 'EVENT'].includes(kind)) throw bad('Choose News or Event.');
  const post = parsePost(body, imageUrl);
  const eventDate = kind === 'EVENT' ? needDate(body.eventDate, 'Event date') : null;
  const l = await prisma.stockListing.findUnique({ where: { id } });
  if (!l || !['LISTED', 'HALTED'].includes(l.status)) throw bad('News can only be posted for a listed stock.');
  const created = await prisma.stockPost.create({ data: { ...post, listingId: id, kind, eventDate, createdById: user.id } });
  const holders = await prisma.stockHolding.findMany({ where: { listingId: id }, select: { userId: true } });
  notifier.notify(holders.map((h) => h.userId), { type: 'STOCK_NEWS', title: `${l.symbol}: ${post.title}`, message: post.shortDescription, link: `/stocks/detail?id=${id}`, data: { listingId: id } });
  return { post: postShape(created) };
}

module.exports = {
  StockError, RANGES,
  listMarket, stockDetail, chart, newsFeed,
  bad, posInt, posNum, need, str, lock, price4,
  adminSources, adminListings, createListing, updateListing, deleteListing, decide,
  updateValuation, addPost,
};
