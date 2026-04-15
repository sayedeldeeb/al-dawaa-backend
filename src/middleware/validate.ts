/**
 * Input Validation Middleware — express-validator schemas
 * Prevents injection, validates all API inputs
 */
import { body, param, query, validationResult } from 'express-validator';
import { Request, Response, NextFunction } from 'express';

/** Run validation chain and return 400 if errors */
export function validateRequest(req: Request, res: Response, next: NextFunction): void {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array().map(e => ({ field: e.type === 'field' ? e.path : 'unknown', message: e.msg })),
    });
    return;
  }
  next();
}

// ── Auth Validation ───────────────────────────────────────────
export const loginValidation = [
  body('username')
    .trim()
    .notEmpty().withMessage('Username is required')
    .isLength({ min: 3, max: 50 }).withMessage('Username must be 3-50 characters')
    .matches(/^[a-zA-Z0-9_.-]+$/).withMessage('Username contains invalid characters'),
  body('password')
    .notEmpty().withMessage('Password is required')
    .isLength({ min: 8, max: 128 }).withMessage('Password must be 8-128 characters'),
  validateRequest,
];

export const changePasswordValidation = [
  body('currentPassword')
    .notEmpty().withMessage('Current password is required'),
  body('newPassword')
    .isLength({ min: 10, max: 128 }).withMessage('New password must be 10-128 characters')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('Password must contain uppercase, lowercase, number, and special character'),
  body('confirmPassword')
    .custom((value, { req }) => value === req.body.newPassword)
    .withMessage('Passwords do not match'),
  validateRequest,
];

// ── User Management Validation ────────────────────────────────
export const createUserValidation = [
  body('username')
    .trim()
    .notEmpty().withMessage('Username is required')
    .isLength({ min: 3, max: 50 }).withMessage('Username must be 3-50 characters')
    .matches(/^[a-zA-Z0-9_.-]+$/).withMessage('Username contains invalid characters'),
  body('password')
    .isLength({ min: 10, max: 128 }).withMessage('Password must be 10-128 characters')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])/)
    .withMessage('Password must contain uppercase, lowercase, number, and special character'),
  body('fullName')
    .trim()
    .notEmpty().withMessage('Full name is required')
    .isLength({ min: 2, max: 100 }).withMessage('Full name must be 2-100 characters')
    .matches(/^[\u0600-\u06FFa-zA-Z\s'-]+$/).withMessage('Full name contains invalid characters'),
  body('role')
    .isIn(['admin', 'user', 'viewer']).withMessage('Role must be admin, user, or viewer'),
  body('email')
    .optional()
    .isEmail().withMessage('Invalid email address')
    .normalizeEmail(),
  validateRequest,
];

export const updateUserValidation = [
  param('id').isUUID().withMessage('Invalid user ID'),
  body('fullName')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 }).withMessage('Full name must be 2-100 characters'),
  body('role')
    .optional()
    .isIn(['admin', 'user', 'viewer']).withMessage('Invalid role'),
  body('email')
    .optional()
    .isEmail().withMessage('Invalid email address')
    .normalizeEmail(),
  body('password')
    .optional()
    .isLength({ min: 10, max: 128 }).withMessage('Password must be 10-128 characters')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])/)
    .withMessage('Password must meet complexity requirements'),
  validateRequest,
];

// ── Pagination Validation ─────────────────────────────────────
export const paginationValidation = [
  query('page')
    .optional()
    .isInt({ min: 1, max: 1000 }).withMessage('Page must be 1-1000')
    .toInt(),
  query('pageSize')
    .optional()
    .isInt({ min: 1, max: 200 }).withMessage('Page size must be 1-200')
    .toInt(),
  validateRequest,
];

// ── Note Validation ───────────────────────────────────────────
export const noteValidation = [
  param('projectId')
    .trim()
    .notEmpty()
    .matches(/^[a-zA-Z0-9-]+$/).withMessage('Invalid project ID'),
  body('content')
    .trim()
    .notEmpty().withMessage('Note content is required')
    .isLength({ min: 1, max: 2000 }).withMessage('Note must be 1-2000 characters'),
  validateRequest,
];

// ── 2FA Validation ────────────────────────────────────────────
export const totpValidation = [
  body('token')
    .notEmpty().withMessage('TOTP token is required')
    .isLength({ min: 6, max: 6 }).withMessage('TOTP token must be 6 digits')
    .isNumeric().withMessage('TOTP token must be numeric'),
  validateRequest,
];
