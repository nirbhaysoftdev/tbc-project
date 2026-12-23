// src/routes/partners.js
//
// The logos in the landing page's #partners grid.
//
//   GET    /api/partners             PUBLIC  the list the landing page draws
//   GET    /api/partners/:id/image   PUBLIC  an uploaded logo's bytes
//   GET    /api/partners/admin/list  STAFF   same list with every field
//   POST   /api/partners             STAFF   add a logo (multipart: image, name, ...)
//   PUT    /api/partners/:id         STAFF   rename / re-tag / replace the image
//   PUT    /api/partners/reorder     STAFF   { ids: [...] } in display order
//   DELETE /api/partners/:id         STAFF
//
// Logos are public marketing material, unlike project and company media, so the
// image route needs no ticket. Uploads live in storage/partner-logos, which no
// other route serves; the stored name is random and never leaves the server.
const express = require('express');
const multer  = require('multer');
const crypto  = require('crypto');
const fs      = require('fs');
const path    = require('path');

const prisma = require('../utils/prismaClient');
const { authenticate, requireStaff } = require('../middleware/auth');
const { logActivity } = require('../services/activityLog');

const router = express.Router();

const DIR = path.resolve(__dirname, '../../storage/partner-logos');
const MAX_BYTES = 5 * 1024 * 1024;
// No SVG: opened directly it runs script, and a logo has no need of it.
const EXT_BY_MIME = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };
const CATEGORIES = ['brand', 'partner', 'service'];

fs.mkdirSync(DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, DIR),
    filename: (_req, file, cb) => cb(null, `${crypto.randomBytes(16).toString('hex')}${EXT_BY_MIME[file.mimetype] || ''}`),
  }),
  limits: { fileSize: MAX_BYTES },
  fileFilter: (_req, file, cb) => cb(null, Boolean(EXT_BY_MIME[file.mimetype])),
});

const uploadOne = (req, res, next) => upload.single('image')(req, res, (err) => {
  if (!err) return next();
  const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Logo must be 5 MB or smaller.' : 'Could not read the upload.';
  res.status(400).json({ error: msg });
});

const removeFile = (file) => { if (file) fs.unlink(path.join(DIR, path.basename(file)), () => {}); };
const clean = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** What a client needs to draw the logo. Uploaded ones are served by this router. */
const present = (row) => ({
  id: row.id,
  name: row.name,
  src: row.file ? `/api/partners/${row.id}/image?v=${row.updatedAt.getTime()}` : row.src,
  category: row.category,
  industry: row.industry,
  sortOrder: row.sortOrder,
  uploaded: Boolean(row.file),
});

const ORDER = [{ sortOrder: 'asc' }, { createdAt: 'asc' }];
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((err) => {
  console.error('partners:', err);
  res.status(500).json({ error: 'Server error' });
});

const audit = (req, what, row) => logActivity({
  type: 'PARTNER_LOGO_CHANGED', title: `Partner logo ${what}: ${row.name || 'unnamed'}`,
  actorId: req.user.id, actorName: req.user.name,
});

// ── Public ────────────────────────────────────
router.get('/', wrap(async (_req, res) => {
  const rows = await prisma.partnerLogo.findMany({ orderBy: ORDER });
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ partners: rows.map(present) });
}));

router.get('/:id/image', wrap(async (req, res) => {
  if (req.params.id === 'admin') return res.status(404).end();
  const row = await prisma.partnerLogo.findUnique({ where: { id: req.params.id } });
  if (!row || !row.file) return res.status(404).json({ error: 'Not found' });
  const abs = path.join(DIR, path.basename(row.file));
  if (!fs.existsSync(abs)) return res.status(404).json({ error: 'Not found' });
  // helmet defaults to same-origin, which would block the landing page when the
  // API is on another host.
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  res.set('Cache-Control', 'public, max-age=3600');
  res.type(row.mimeType || 'image/png');
  fs.createReadStream(abs).pipe(res);
}));

// ── Staff ─────────────────────────────────────
router.get('/admin/list', authenticate, requireStaff, wrap(async (_req, res) => {
  const rows = await prisma.partnerLogo.findMany({ orderBy: ORDER });
  res.json({ partners: rows.map(present) });
}));

router.put('/reorder', authenticate, requireStaff, wrap(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : null;
  if (!ids || !ids.length) return res.status(400).json({ error: 'ids is required' });
  await prisma.$transaction(ids.map((id, i) =>
    prisma.partnerLogo.updateMany({ where: { id }, data: { sortOrder: (i + 1) * 10 } })));
  res.json({ ok: true });
}));

router.post('/', authenticate, requireStaff, uploadOne, wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a PNG, JPG, WebP or GIF logo.' });
  const category = CATEGORIES.includes(req.body.category) ? req.body.category : null;
  const last = await prisma.partnerLogo.findFirst({ orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  const row = await prisma.partnerLogo.create({
    data: {
      name: clean(req.body.name, 120), industry: clean(req.body.industry, 80), category,
      file: req.file.filename, mimeType: req.file.mimetype, sortOrder: (last?.sortOrder || 0) + 10,
    },
  });
  audit(req, 'added', row);
  res.status(201).json({ partner: present(row) });
}));

router.put('/:id', authenticate, requireStaff, uploadOne, wrap(async (req, res) => {
  const existing = await prisma.partnerLogo.findUnique({ where: { id: req.params.id } });
  if (!existing) { removeFile(req.file?.filename); return res.status(404).json({ error: 'Not found' }); }

  const data = {};
  if ('name' in req.body)     data.name = clean(req.body.name, 120);
  if ('industry' in req.body) data.industry = clean(req.body.industry, 80);
  if ('category' in req.body) data.category = CATEGORIES.includes(req.body.category) ? req.body.category : null;
  if (req.file) Object.assign(data, { file: req.file.filename, mimeType: req.file.mimetype, src: null });

  const row = await prisma.partnerLogo.update({ where: { id: existing.id }, data });
  if (req.file) removeFile(existing.file);
  audit(req, 'updated', row);
  res.json({ partner: present(row) });
}));

router.delete('/:id', authenticate, requireStaff, wrap(async (req, res) => {
  const row = await prisma.partnerLogo.findUnique({ where: { id: req.params.id } });
  if (!row) return res.status(404).json({ error: 'Not found' });
  await prisma.partnerLogo.delete({ where: { id: row.id } });
  removeFile(row.file);
  audit(req, 'removed', row);
  res.json({ ok: true });
}));

module.exports = router;
