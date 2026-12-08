// src/routes/stocks.js
//
// /api/stocks - the member stock market and its admin side.
//   members   browse, chart, news, portfolio; REQUEST a buy (profit only), sell
//             instantly into the stock wallet, REQUEST a stock wallet withdrawal
//   admins    draft listings, post valuation updates and news
//   super     approve / reject / halt listings; decide buy and withdrawal requests;
//             assign shares to a member, correct a holding, see every member's holdings
// The admin routes are declared before /:id so "admin" is never read as an id.
const express = require('express');
const multer = require('multer');
const path = require('path');
const { authenticate, requireAdmin, requireSuperAdmin, requireActive } = require('../middleware/auth');
const svc = require('../services/stockMarket');
const trading = require('../services/stockTrading');
const assignments = require('../services/stockAssignments');

const router = express.Router();

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, 'uploads/'),
    filename: (req, file, cb) => cb(null, `stock-${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype)),
});

const wrap = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (e) {
    if (e instanceof svc.StockError) return res.status(e.status).json({ error: e.message });
    console.error('[stocks]', e);
    res.status(500).json({ error: 'Something went wrong.' });
  }
};
const imageOf = (req) => (req.file ? `/uploads/${req.file.filename}` : null);

router.use(authenticate, requireActive);

// ── Admin ─────────────────────────────────────
router.get('/admin/sources',  requireAdmin, wrap(() => svc.adminSources()));
router.get('/admin/listings', requireAdmin, wrap(() => svc.adminListings()));
router.post('/admin/listings', requireAdmin, wrap((req) => svc.createListing(req.user, req.body || {})));
router.put('/admin/listings/:id', requireAdmin, wrap((req) => svc.updateListing(req.user, req.params.id, req.body || {})));
router.delete('/admin/listings/:id', requireAdmin, wrap((req) => svc.deleteListing(req.params.id)));
router.post('/admin/listings/:id/valuation', requireAdmin, upload.single('image'),
  wrap((req) => svc.updateValuation(req.user, req.params.id, req.body || {}, imageOf(req))));
router.post('/admin/listings/:id/posts', requireAdmin, upload.single('image'),
  wrap((req) => svc.addPost(req.user, req.params.id, req.body || {}, imageOf(req))));
router.post('/admin/listings/:id/:action(approve|reject|halt|resume)', requireSuperAdmin,
  wrap((req) => svc.decide(req.user, req.params.id, req.params.action, (req.body || {}).reason)));

router.get('/admin/requests', requireSuperAdmin, wrap((req) => trading.adminRequests(req.query)));
router.post('/admin/buy-requests/:id/approve', requireSuperAdmin, wrap((req) => trading.approveBuy(req.user, req.params.id)));
router.post('/admin/buy-requests/:id/reject', requireSuperAdmin, wrap((req) => trading.rejectBuy(req.user, req.params.id, (req.body || {}).reason)));
router.post('/admin/withdrawals/:id/approve', requireSuperAdmin, wrap((req) => trading.approveWithdrawal(req.user, req.params.id)));
router.post('/admin/withdrawals/:id/reject', requireSuperAdmin, wrap((req) => trading.rejectWithdrawal(req.user, req.params.id, (req.body || {}).reason)));

router.get('/admin/holders', requireSuperAdmin, wrap((req) => assignments.holders(req.query)));
router.get('/admin/members/:userId', requireSuperAdmin, wrap((req) => assignments.memberStocks(req.params.userId)));
router.post('/admin/assignments', requireSuperAdmin, wrap((req) => assignments.assignShares(req.user, req.body || {})));
router.put('/admin/holdings/:id', requireSuperAdmin, wrap((req) => assignments.updateHolding(req.user, req.params.id, req.body || {})));

// ── Members (and admins, read-only) ───────────
router.get('/', wrap((req) => svc.listMarket(req.query)));
router.get('/news', wrap((req) => svc.newsFeed(req.query, req.user)));
router.get('/portfolio', wrap((req) => trading.portfolio(req.user.id)));
router.get('/me/requests', wrap((req) => trading.myRequests(req.user.id)));
router.get('/me/ledger', wrap((req) => trading.myLedger(req.user.id, req.query)));
router.post('/me/withdrawals', wrap((req) => trading.requestWithdrawal(req.user, req.body || {})));
router.post('/me/withdrawals/:id/cancel', wrap((req) => trading.cancelRequest(req.user, req.params.id, 'withdrawal')));
router.post('/me/buy-requests/:id/cancel', wrap((req) => trading.cancelRequest(req.user, req.params.id, 'buy')));
router.get('/:id', wrap((req) => svc.stockDetail(req.params.id, req.user)));
router.get('/:id/chart', wrap((req) => svc.chart(req.params.id, String(req.query.range || '1M').toUpperCase(), req.user)));
router.post('/:id/buy',  wrap((req) => trading.requestBuy(req.user, req.params.id, (req.body || {}).shares, (req.body || {}).note)));
router.post('/:id/sell', wrap((req) => trading.sell(req.user, req.params.id, (req.body || {}).shares)));

module.exports = router;
