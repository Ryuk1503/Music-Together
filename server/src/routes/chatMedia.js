const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { authenticateToken } = require('../middleware/auth');
const { getRoom, getAllRooms } = require('../utils/roomManager');

const router = express.Router({ mergeParams: true });
const directory = path.join(os.homedir(), '.cache', 'ytm-together', 'chat-media');
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_STORAGE = 128 * 1024 * 1024;
const PENDING_TTL = 30 * 60 * 1000;
const uploads = new Map();
const activeUsers = new Set();
const mediaId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const types = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm']);
const fail = (status, message) => Object.assign(new Error(message), { status });
const isMember = (room, userId) => room && !room.ending && [...room.members.values()].some(member => String(member.userId) === String(userId));

function detectType(bytes) {
  if (bytes.length < 12) return null;
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (/^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) return 'image/gif';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.toString('ascii', 4, 8) === 'ftyp' && /^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash)$/.test(bytes.toString('ascii', 8, 12))) return 'video/mp4';
  if (bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163])) && bytes.includes(Buffer.from('webm'))) return 'video/webm';
  return null;
}

async function cleanMedia() {
  const now = Date.now();
  for (const [id, upload] of uploads) if (now - upload.createdAt > PENDING_TTL) uploads.delete(id);
  const retained = new Set(uploads.keys());
  for (const { id } of getAllRooms()) {
    for (const message of getRoom(id)?.messages || []) if (message.attachment) retained.add(message.attachment.id);
  }
  await fs.promises.mkdir(directory, { recursive: true, mode: 0o700 });
  let bytes = 0;
  for (const name of await fs.promises.readdir(directory)) {
    const id = name.replace(/\.part$/, '');
    if (!mediaId.test(id)) continue;
    const file = path.join(directory, name);
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat?.isFile()) continue;
    // A grace period covers in-flight uploads and the room snapshot debounce.
    if (!retained.has(id) && now - stat.mtimeMs > 60 * 60 * 1000) {
      await fs.promises.unlink(file).catch(() => {});
    } else bytes += stat.size;
  }
  return bytes;
}

function startMediaCleanup() {
  const timer = setInterval(() => cleanMedia().catch(() => console.error('Chat media cleanup failed')), 5 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}

function claimAttachment(id, room, userId) {
  const upload = uploads.get(id);
  if (!upload || upload.userId !== String(userId) || upload.sessionId !== room.sessionId || Date.now() - upload.createdAt > PENDING_TTL) return null;
  uploads.delete(id);
  return { id, type: upload.type, size: upload.size, url: `/api/rooms/${room.id}/media/${id}` };
}

router.use(authenticateToken);
router.use((req, res, next) => {
  if (!isMember(getRoom(req.params.roomId), req.user.userId)) return res.status(403).json({ error: 'Bạn cần ở trong phòng để gửi hoặc xem tệp.' });
  next();
});

router.post('/', async (req, res) => {
  const userId = String(req.user.userId);
  const room = getRoom(req.params.roomId);
  const type = req.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (!types.has(type)) return res.status(415).json({ error: 'Chọn ảnh JPG, PNG, GIF, WebP hoặc video MP4, WebM.' });
  if (Number(req.get('Content-Length')) > MAX_BYTES) return res.status(413).json({ error: 'Tệp tối đa 20 MB.' });
  if (activeUsers.has(userId) || activeUsers.size >= 2) return res.status(429).json({ error: 'Đang có tệp được tải lên. Hãy thử lại sau một lát.' });
  activeUsers.add(userId);
  const id = randomUUID();
  const temporary = path.join(directory, `${id}.part`);
  const destination = path.join(directory, id);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  let accepted = false;
  try {
    const used = await cleanMedia();
    if ([...uploads.values()].filter(upload => upload.userId === userId).length >= 4) throw fail(429, 'Có quá nhiều tệp chưa gửi. Hãy gửi hoặc bỏ tệp trước.');
    if (used + activeUsers.size * MAX_BYTES > MAX_STORAGE) throw fail(507, 'Bộ nhớ ảnh/video đang đầy. Hãy thử lại sau.');
    let size = 0;
    let prefix = Buffer.alloc(0);
    const inspect = new Transform({
      transform(chunk, encoding, callback) {
        size += chunk.length;
        if (size > MAX_BYTES) return callback(fail(413, 'Tệp tối đa 20 MB.'));
        if (prefix.length < 512) prefix = Buffer.concat([prefix, chunk.subarray(0, 512 - prefix.length)]);
        callback(null, chunk);
      },
    });
    await pipeline(req, inspect, fs.createWriteStream(temporary, { flags: 'wx', mode: 0o600 }), { signal: controller.signal });
    if (detectType(prefix) !== type) throw fail(415, 'Định dạng tệp không hợp lệ hoặc chưa được hỗ trợ.');
    if (getRoom(room.id) !== room || !isMember(room, userId)) throw fail(403, 'Bạn đã rời phòng.');
    await fs.promises.rename(temporary, destination);
    uploads.set(id, { userId, sessionId: room.sessionId, type, size, createdAt: Date.now() });
    accepted = true;
    res.status(201).json({ id });
  } catch (error) {
    if (!res.destroyed) res.status(error.status || 503).json({ error: error.status ? error.message : 'Chưa tải được tệp. Vui lòng thử lại.' });
  } finally {
    clearTimeout(timeout);
    activeUsers.delete(userId);
    await fs.promises.unlink(temporary).catch(() => {});
    if (!accepted) await fs.promises.unlink(destination).catch(() => {});
  }
});

router.delete('/:id', async (req, res) => {
  const upload = uploads.get(req.params.id);
  if (!upload || upload.userId !== String(req.user.userId) || upload.sessionId !== getRoom(req.params.roomId).sessionId) return res.sendStatus(404);
  uploads.delete(req.params.id);
  await fs.promises.unlink(path.join(directory, req.params.id)).catch(() => {});
  res.sendStatus(204);
});

router.get('/:id', (req, res) => {
  if (!mediaId.test(req.params.id)) return res.sendStatus(404);
  const attachment = getRoom(req.params.roomId).messages.find(message => message.attachment?.id === req.params.id)?.attachment;
  if (!attachment || !types.has(attachment.type)) return res.sendStatus(404);
  res.set({ 'Content-Type': attachment.type, 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline', 'Cross-Origin-Resource-Policy': 'same-origin' });
  res.sendFile(req.params.id, { root: directory, dotfiles: 'deny' }, error => {
    if (error && !res.headersSent) res.sendStatus(error.statusCode || 404);
  });
});

module.exports = { router, claimAttachment, startMediaCleanup };
