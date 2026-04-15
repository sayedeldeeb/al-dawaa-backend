const router = require('express').Router();
const multer = require('multer');
const path   = require('path');
const fs     = require('fs');
const ctrl   = require('../controllers/uploadController');
const { authenticate, authorize } = require('../middleware/auth');

// ── Upload directory ───────────────────────────────────────────
// Use /tmp in production (Railway) — guaranteed writable on all platforms.
// Fall back to ./uploads in development.
const uploadsDir = process.env.NODE_ENV === 'production'
  ? '/tmp/al-dawaa-uploads'
  : path.resolve('./uploads');

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// ── Multer storage ─────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename:    (_req, file,  cb) => {
    const ts     = Date.now();
    const rand   = Math.round(Math.random() * 1e9);
    const ext    = path.extname(file.originalname).toLowerCase();
    cb(null, `${ts}-${rand}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: (parseInt(process.env.MAX_FILE_SIZE_MB) || 50) * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const allowed = ['.xlsx', '.xls', '.csv'];
    if (allowed.includes(path.extname(file.originalname).toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Only Excel (.xlsx, .xls) and CSV files are allowed'));
    }
  },
});

// ── Routes ─────────────────────────────────────────────────────
router.post('/:projectId',
  authenticate, authorize('admin', 'manager'),
  upload.single('file'),
  ctrl.upload);

router.get('/:projectId/batches',
  authenticate,
  ctrl.batches);

router.post('/batches/:batchId/rollback',
  authenticate, authorize('admin', 'manager'),
  ctrl.rollback);

router.delete('/batches/:batchId',
  authenticate, authorize('admin'),
  ctrl.deleteBatch);

module.exports = router;
