import multer from 'multer';
import path from 'path';
import fs from 'fs';
import fsp from 'fs/promises';
import crypto from 'crypto';
import { env } from '../config/env.js';
import { AppError } from './errorHandler.js';

fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt']);
const ALLOWED_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'application/octet-stream', // fallback when extension is validated
]);

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });
    cb(null, env.UPLOAD_DIR);
  },
  filename(_req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
    const unique = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`;
    cb(null, unique);
  },
});

function fileFilter(_req, file, cb) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return cb(new AppError('Only PDF, DOCX, and TXT resume files are allowed', 400));
  }
  if (!ALLOWED_MIMES.has(file.mimetype)) {
    return cb(new AppError(`Unsupported file MIME type: ${file.mimetype}`, 400));
  }
  cb(null, true);
}

export async function verifyResumeMagicBytes(filePath, originalName = '') {
  const ext = path.extname(originalName || filePath || '').toLowerCase();
  const handle = await fsp.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    if (stat.size === 0) {
      throw new AppError('Uploaded resume file is empty', 400);
    }
    const readLen = Math.min(4096, stat.size);
    const buf = Buffer.alloc(readLen);
    await handle.read(buf, 0, readLen, 0);

    if (ext === '.pdf') {
      if (buf.subarray(0, 5).toString('ascii') !== '%PDF-') {
        throw new AppError('Invalid PDF file: missing %PDF- magic header', 400);
      }
      return true;
    }

    if (ext === '.docx') {
      const isZip =
        buf.length >= 4 &&
        buf[0] === 0x50 &&
        buf[1] === 0x4b &&
        buf[2] === 0x03 &&
        buf[3] === 0x04;
      if (!isZip) {
        throw new AppError('Invalid DOCX file: missing ZIP/OOXML magic header (PK\\x03\\x04)', 400);
      }
      return true;
    }

    if (ext === '.txt') {
      // Reject common binary/executable headers (MZ, ELF, PNG, JPEG, PDF, ZIP)
      if (
        (buf[0] === 0x4d && buf[1] === 0x5a) || // MZ
        (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) || // ELF
        buf.subarray(0, 5).toString('ascii') === '%PDF-' ||
        (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04)
      ) {
        throw new AppError('Invalid TXT file: binary/executable content is not allowed', 400);
      }
      if (buf.includes(0x00)) {
        throw new AppError('Invalid TXT file: null bytes detected (binary file)', 400);
      }
      const text = buf.toString('utf8');
      if (text.includes('\uFFFD')) {
        throw new AppError('Invalid TXT file: unreadable non-UTF-8 binary content', 400);
      }
      let controlCount = 0;
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
          controlCount++;
        }
      }
      if (text.length > 0 && controlCount / text.length > 0.05) {
        throw new AppError('Invalid TXT file: non-printable control characters detected', 400);
      }
      return true;
    }

    throw new AppError('Unsupported resume file extension', 400);
  } finally {
    await handle.close();
  }
}

export const resumeUpload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
    files: 1,
  },
  fileFilter,
});
