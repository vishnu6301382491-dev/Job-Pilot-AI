import { logger } from '../utils/logger.js';

export class AppError extends Error {
  constructor(message, statusCode = 400, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(err, req, res, _next) {
  if (err?.name === 'MulterError') {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded file exceeds the 5MB size limit'
        : err.message || 'File upload failed';
    return res.status(400).json({ error: msg });
  }

  if (err?.code === 11000) {
    const fields = Object.keys(err.keyPattern || {});
    return res.status(409).json({
      error: `Duplicate entry for ${fields.join(', ') || 'resource'}`,
    });
  }

  if (err?.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map((e) => e.message);
    return res.status(400).json({ error: 'Validation failed', details });
  }

  if (err?.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid resource identifier' });
  }

  const statusCode = err?.statusCode || 500;
  const isAppError = err instanceof AppError;
  if (statusCode >= 500) {
    logger.error('Unhandled server error', {
      name: err?.name,
      code: err?.code,
      message: err?.message,
      stack: err?.stack,
      path: req.originalUrl,
      method: req.method,
    });
  }

  res.status(statusCode).json({
    error: statusCode >= 500 && !isAppError ? 'Internal server error' : err.message,
    ...(err?.details ? { details: err.details } : {}),
  });
}
