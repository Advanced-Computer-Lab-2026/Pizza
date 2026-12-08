const { createHash, randomUUID } = require('node:crypto');
const mongoose = require('mongoose');

// REQ 158: permitted document attachments for private advising conversations.
// Files live in MongoDB GridFS (never a public/static folder) so every team machine and
// deployment that shares the database can serve them, and every download goes through
// an authorized API route.

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const BUCKET_NAME = 'advisingChatFiles';
const MAX_NAME_LENGTH = 120;

const OOXML = {
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', part: 'word/' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', part: 'xl/' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', part: 'ppt/' }
};

const startsWith = (buffer, bytes) => buffer.length >= bytes.length && bytes.every((byte, index) => buffer[index] === byte);
const isZipWith = part => buffer => startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) &&
  buffer.includes('[Content_Types].xml', 0, 'latin1') && buffer.includes(part, 0, 'latin1');

function isPlainText(buffer) {
  if (buffer.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

// Extension → canonical MIME type and an actual-content check.
const ATTACHMENT_TYPES = {
  pdf: { mime: 'application/pdf', label: 'PDF', matches: buffer => startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d]) },
  docx: { mime: OOXML.docx.mime, label: 'Word', matches: isZipWith(OOXML.docx.part) },
  xlsx: { mime: OOXML.xlsx.mime, label: 'Excel', matches: isZipWith(OOXML.xlsx.part) },
  pptx: { mime: OOXML.pptx.mime, label: 'PowerPoint', matches: isZipWith(OOXML.pptx.part) },
  txt: { mime: 'text/plain', label: 'Text', matches: isPlainText },
  png: { mime: 'image/png', label: 'PNG image', matches: buffer => startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  jpg: { mime: 'image/jpeg', label: 'JPEG image', matches: buffer => startsWith(buffer, [0xff, 0xd8, 0xff]) },
  jpeg: { mime: 'image/jpeg', label: 'JPEG image', matches: buffer => startsWith(buffer, [0xff, 0xd8, 0xff]) }
};

const ALLOWED_EXTENSIONS = Object.keys(ATTACHMENT_TYPES);
// Browsers may send no type or a generic one for valid documents; the content check still applies.
const GENERIC_MIME = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

function attachmentError(message, status = 400, code = 'INVALID_ATTACHMENT') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

// Produces a display-safe original name: no path, control or reserved characters.
function sanitizeFileName(rawName) {
  let name = typeof rawName === 'string' ? rawName : '';
  try { name = decodeURIComponent(name); } catch { /* keep the raw header value */ }
  name = name.split(/[\\/]/).pop()
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  if (name.length > MAX_NAME_LENGTH) {
    const dot = name.lastIndexOf('.');
    const extension = dot > 0 ? name.slice(dot) : '';
    name = name.slice(0, MAX_NAME_LENGTH - extension.length) + extension;
  }
  return name;
}

// Validates an uploaded file and returns its trusted metadata (before storage).
function validateAttachment({ buffer, fileName, contentType }) {
  if (!Buffer.isBuffer(buffer)) throw attachmentError('Upload the file contents as the request body.');
  if (!buffer.length) throw attachmentError('The selected file is empty.');
  if (buffer.length > MAX_ATTACHMENT_BYTES) throw attachmentError('Attachments must be 10 MB or smaller.', 413, 'ATTACHMENT_TOO_LARGE');
  const originalName = sanitizeFileName(fileName);
  const dot = originalName.lastIndexOf('.');
  const extension = dot > 0 ? originalName.slice(dot + 1).toLowerCase() : '';
  if (!originalName || !extension) throw attachmentError('The file must have a name and an extension.');
  const type = ATTACHMENT_TYPES[extension];
  if (!type) throw attachmentError(`Only ${allowedTypesLabel()} files can be shared.`, 415, 'UNSUPPORTED_ATTACHMENT');
  const declared = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (!GENERIC_MIME.has(declared) && declared !== type.mime) {
    throw attachmentError('The file type does not match its extension.', 415, 'UNSUPPORTED_ATTACHMENT');
  }
  if (!type.matches(buffer)) {
    throw attachmentError(`The file content is not a valid ${type.label} document.`, 415, 'UNSUPPORTED_ATTACHMENT');
  }
  return {
    originalName,
    extension,
    mimeType: type.mime,
    size: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    storedName: `${randomUUID()}.${extension}`
  };
}

function allowedTypesLabel() {
  return 'PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), text (.txt), PNG or JPEG';
}

function bucket() {
  if (!mongoose.connection.db) throw attachmentError('File storage is not available. Try again shortly.', 503, 'STORAGE_UNAVAILABLE');
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: BUCKET_NAME });
}

// Stores validated bytes; returns the GridFS file id.
function storeAttachment(buffer, meta, { conversationId, uploadedBy }) {
  return new Promise((resolve, reject) => {
    const upload = bucket().openUploadStream(meta.storedName, {
      metadata: { conversation: conversationId, uploadedBy, contentType: meta.mimeType, sha256: meta.sha256 }
    });
    upload.once('error', reject);
    upload.once('finish', () => resolve(upload.id));
    upload.end(buffer);
  });
}

async function deleteStoredAttachment(fileId) {
  try { await bucket().delete(fileId); }
  catch (error) { console.error('Could not remove an unused chat attachment:', error.message); }
}

async function storedAttachmentExists(fileId) {
  const files = await bucket().find({ _id: fileId }).limit(1).toArray();
  return files.length === 1;
}

const openAttachmentStream = fileId => bucket().openDownloadStream(fileId);

// RFC 6266 Content-Disposition that always downloads (never renders inline).
function contentDisposition(name) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

module.exports = {
  MAX_ATTACHMENT_BYTES,
  BUCKET_NAME,
  ALLOWED_EXTENSIONS,
  ATTACHMENT_TYPES,
  sanitizeFileName,
  validateAttachment,
  allowedTypesLabel,
  storeAttachment,
  deleteStoredAttachment,
  storedAttachmentExists,
  openAttachmentStream,
  contentDisposition
};
