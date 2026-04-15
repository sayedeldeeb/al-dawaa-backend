/**
 * Secure File Upload Routes
 * - File type validation (MIME + magic bytes)
 * - File size limits (10MB)
 * - Filename sanitization (no path traversal)
 * - Rate limiting per user
 * - Full audit trail
 */
import { Router, Response } from 'express';
import path from 'path';
import XLSX from 'xlsx';
import { readDB, writeDB } from '../data/db';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { uploadRateLimit } from '../middleware/rateLimit';
import { secureUpload, verifyUploadedFile, cleanupUpload } from '../middleware/uploadSecurity';
import { auditLog, securityLog } from '../utils/logger';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

const DB_MAP: Record<string, string> = {
  'medical-devices':  'medical_devices.json',
  'churned-customer': 'churned_customer.json',
  'vip-files':        'vip_files.json',
  'yusur':            'yusur_orders.json',
  'yusur-invoices':   'yusur_invoices.json',
  'p2p':              'p2p.json',
  'pill-pack':        'pill_pack.json',
  'high-value':       'high_value.json',
};

const ALLOWED_PROJECT_IDS = Object.keys(DB_MAP);

function sanitizeValue(val: unknown): unknown {
  if (typeof val === 'string') return val.replace(/\0/g, '').substring(0, 1000);
  return val;
}

function isValidUUID(str: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
}

// ── POST /api/upload/:projectId ───────────────────────────────
router.post(
  '/:projectId',
  authenticate,
  requireRole('admin', 'user'),
  uploadRateLimit,
  secureUpload.single('file'),
  async (req: AuthRequest, res: Response) => {
    const filePath = req.file?.path;
    try {
      const { projectId } = req.params;
      if (!ALLOWED_PROJECT_IDS.includes(projectId)) {
        cleanupUpload(filePath);
        return res.status(400).json({ success: false, message: 'Unknown project ID' });
      }
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No file uploaded' });
      }

      // Magic byte verification — prevents MIME spoofing
      verifyUploadedFile(req.file.path, req.file.originalname);

      const mode = req.body.mode === 'replace' ? 'replace' : 'append';

      // Validate column mapping JSON
      let columnMapping: Record<string, string> | null = null;
      if (req.body.columnMapping) {
        try {
          columnMapping = JSON.parse(req.body.columnMapping);
          if (typeof columnMapping !== 'object' || columnMapping === null) throw new Error('Must be object');
          for (const [k, v] of Object.entries(columnMapping)) {
            if (typeof k !== 'string' || typeof v !== 'string') throw new Error('Keys/values must be strings');
          }
        } catch (e: any) {
          cleanupUpload(filePath);
          return res.status(400).json({ success: false, message: `Invalid columnMapping: ${e.message}` });
        }
      }

      // Parse Excel
      const wb = XLSX.readFile(req.file.path, { cellDates: true, raw: false });
      if (!wb.SheetNames.length) {
        cleanupUpload(filePath);
        return res.status(400).json({ success: false, message: 'Excel file has no sheets' });
      }
      const rows: any[] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);

      if (rows.length === 0) { cleanupUpload(filePath); return res.status(400).json({ success: false, message: 'File has no data rows' }); }
      if (rows.length > 100000) { cleanupUpload(filePath); return res.status(400).json({ success: false, message: 'Max 100,000 rows allowed' }); }

      const batchId = uuidv4();
      const mapped = rows.map(row => {
        const newRow: Record<string, unknown> = { id: uuidv4(), batchId };
        if (!columnMapping) {
          for (const [k, v] of Object.entries(row)) newRow[k] = sanitizeValue(v);
        } else {
          for (const [excelCol, dbCol] of Object.entries(columnMapping)) newRow[dbCol] = sanitizeValue(row[excelCol]);
        }
        return newRow;
      });

      const dbFile = DB_MAP[projectId];
      if (mode === 'replace') {
        writeDB(dbFile, mapped);
      } else {
        const existing: any[] = readDB(dbFile);
        writeDB(dbFile, [...existing, ...mapped]);
      }

      const batch = {
        id: batchId, projectId,
        uploadedBy: req.user!.username,
        fileName: req.file.originalname,
        uploadMode: mode,
        status: 'done',
        totalRows: rows.length,
        validRows: mapped.length,
        errorRows: 0,
        fileSize: req.file.size,
        uploadedAt: new Date().toISOString(),
      };
      const batches: any[] = readDB('upload_batches.json');
      batches.push(batch);
      writeDB('upload_batches.json', batches);

      auditLog(req.user!.username, 'UPLOAD', projectId,
        `Uploaded ${req.file.originalname} (${rows.length} rows, mode: ${mode})`, req.ip);

      cleanupUpload(filePath);
      res.json({ success: true, data: batch });

    } catch (err: any) {
      cleanupUpload(filePath);
      securityLog('UPLOAD_ERROR', { error: err.message, ip: req.ip, user: req.user?.username });
      res.status(500).json({ success: false, message: err.message || 'Failed to process file' });
    }
  }
);

// ── GET /api/upload/:projectId/batches ────────────────────────
router.get('/:projectId/batches', authenticate, (req: AuthRequest, res: Response) => {
  const { projectId } = req.params;
  if (!ALLOWED_PROJECT_IDS.includes(projectId)) {
    return res.status(400).json({ success: false, message: 'Unknown project ID' });
  }
  const batches: any[] = readDB('upload_batches.json');
  const filtered = batches
    .filter(b => b.projectId === projectId)
    .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
  res.json({ success: true, data: filtered });
});

// ── DELETE /api/upload/batches/:batchId ───────────────────────
router.delete('/batches/:batchId', authenticate, requireRole('admin'), (req: AuthRequest, res: Response) => {
  const { batchId } = req.params;
  if (!isValidUUID(batchId)) return res.status(400).json({ success: false, message: 'Invalid batch ID' });
  const batches: any[] = readDB('upload_batches.json');
  const batch = batches.find(b => b.id === batchId);
  if (!batch) return res.status(404).json({ success: false, message: 'Batch not found' });
  const dbFile = DB_MAP[batch.projectId];
  if (!dbFile) return res.status(400).json({ success: false, message: 'Unknown project' });
  const records: any[] = readDB(dbFile);
  writeDB(dbFile, records.filter((r: any) => r.batchId !== batchId));
  writeDB('upload_batches.json', batches.filter(b => b.id !== batchId));
  auditLog(req.user!.username, 'DELETE_BATCH', batch.projectId, `Deleted batch ${batchId} (${batch.fileName})`, req.ip);
  res.json({ success: true, message: 'Batch deleted successfully' });
});

// ── POST /api/upload/batches/:batchId/rollback ────────────────
router.post('/batches/:batchId/rollback', authenticate, requireRole('admin'), (req: AuthRequest, res: Response) => {
  const { batchId } = req.params;
  if (!isValidUUID(batchId)) return res.status(400).json({ success: false, message: 'Invalid batch ID' });
  const batches: any[] = readDB('upload_batches.json');
  const batch = batches.find(b => b.id === batchId);
  if (!batch) return res.status(404).json({ success: false, message: 'Batch not found' });
  const dbFile = DB_MAP[batch.projectId];
  if (!dbFile) return res.status(400).json({ success: false, message: 'Unknown project' });
  const records: any[] = readDB(dbFile);
  writeDB(dbFile, records.filter(r => r.batchId !== batchId));
  batch.status = 'rolled_back';
  batch.rolledBackAt = new Date().toISOString();
  batch.rolledBackBy = req.user!.username;
  writeDB('upload_batches.json', batches);
  auditLog(req.user!.username, 'ROLLBACK', batch.projectId, `Rolled back batch ${batchId} (${batch.fileName})`, req.ip);
  res.json({ success: true, message: 'Batch rolled back successfully' });
});

export default router;
