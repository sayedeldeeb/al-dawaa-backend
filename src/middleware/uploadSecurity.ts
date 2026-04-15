/**
 * File Upload Security Middleware
 * Validates file type, size, and sanitizes filenames
 */
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { Request } from 'express';
import { securityLog } from '../utils/logger';

const UPLOAD_DIR = path.join(__dirname, '../../uploads');
const MAX_FILE_SIZE = parseInt(process.env.MAX_FILE_SIZE_MB || '10') * 1024 * 1024; // bytes

// Allowed MIME types and magic bytes for Excel files
const ALLOWED_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx
  'application/vnd.ms-excel',                                           // .xls
]);

// Excel file magic bytes
const MAGIC_BYTES: Record<string, Buffer[]> = {
  xlsx: [Buffer.from([0x50, 0x4B, 0x03, 0x04])],   // PK signature (ZIP-based)
  xls:  [Buffer.from([0xD0, 0xCF, 0x11, 0xE0])],   // OLE2 signature
};

/** Sanitize filename — remove path traversal, special chars */
function sanitizeFilename(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  const base = path.basename(filename, ext)
    .replace(/[^a-zA-Z0-9_\u0600-\u06FF-]/g, '_')   // Keep alphanumeric + Arabic
    .substring(0, 100);                                // Limit length
  const timestamp = Date.now();
  const random = crypto.randomBytes(8).toString('hex');
  return `${base}_${timestamp}_${random}${ext}`;     // Unique, safe filename
}

/** Verify actual file content by reading magic bytes */
function verifyMagicBytes(filePath: string): boolean {
  try {
    const buffer = Buffer.alloc(4);
    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, buffer, 0, 4, 0);
    fs.closeSync(fd);

    for (const sigList of Object.values(MAGIC_BYTES)) {
      for (const sig of sigList) {
        if (buffer.subarray(0, sig.length).equals(sig)) return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

// Ensure upload dir exists
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => cb(null, sanitizeFilename(file.originalname)),
});

const fileFilter = (req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  // Check MIME type declared by client
  if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
    securityLog('UPLOAD_BLOCKED_MIME', {
      ip: req.ip,
      mimetype: file.mimetype,
      filename: file.originalname,
    });
    return cb(new Error(`Invalid file type: ${file.mimetype}. Only Excel files (.xlsx, .xls) are allowed.`));
  }

  // Check file extension
  const ext = path.extname(file.originalname).toLowerCase();
  if (!['.xlsx', '.xls'].includes(ext)) {
    securityLog('UPLOAD_BLOCKED_EXT', { ip: req.ip, ext, filename: file.originalname });
    return cb(new Error(`Invalid file extension: ${ext}`));
  }

  cb(null, true);
};

/** Multer upload instance with all security checks */
export const secureUpload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,          // Only 1 file per request
    fields: 10,        // Max 10 form fields
  },
  fileFilter,
});

/** Post-upload magic byte verification (call after multer) */
export function verifyUploadedFile(filePath: string, originalName: string): void {
  if (!fs.existsSync(filePath)) {
    throw new Error('Uploaded file not found');
  }

  const stats = fs.statSync(filePath);
  if (stats.size === 0) {
    fs.unlinkSync(filePath);
    throw new Error('Uploaded file is empty');
  }

  if (!verifyMagicBytes(filePath)) {
    fs.unlinkSync(filePath); // Delete suspicious file immediately
    securityLog('UPLOAD_MAGIC_MISMATCH', { filename: originalName, path: filePath });
    throw new Error('File content does not match declared type (magic bytes mismatch)');
  }
}

/** Clean up temporary upload file */
export function cleanupUpload(filePath?: string): void {
  if (filePath && fs.existsSync(filePath)) {
    try { fs.unlinkSync(filePath); } catch { /* ignore */ }
  }
}
