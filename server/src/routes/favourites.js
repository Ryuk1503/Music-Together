const express = require('express');
const { pool } = require('../config/db');
const { authenticateToken } = require('../middleware/auth');
const { getRoom } = require('../utils/roomManager');
const { durationSeconds } = require('../utils/autoplay');

const router = express.Router();
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
router.use(authenticateToken);

router.get('/', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(`SELECT video_id AS "videoId", title, author,
    thumbnail_url AS thumbnail, duration_seconds AS duration, added_at AS "addedAt"
    FROM account_favourite_songs WHERE account_id=$1 ORDER BY added_at DESC, video_id`, [req.user.userId]);
  const playlist = await pool.query('SELECT title, cover_url, background_url FROM account_playlists WHERE account_id=$1', [req.user.userId]);
  res.json({ songs: rows, playlist: playlist.rows[0] || { title: 'Favourite Song', cover_url: '', background_url: '' } });
}));

router.patch('/playlist', asyncRoute(async (req, res) => {
  const { field, value } = req.body || {};
  const limits = { title: 100, cover_url: 90000, background_url: 90000 };
  if (!Object.hasOwn(limits, field) || typeof value !== 'string' || value.trim().length > limits[field]
    || (field === 'title' && (!value.trim() || /[\p{Cc}\p{Cf}]/u.test(value)))) {
    return res.status(400).json({ error: 'Thông tin playlist không hợp lệ.' });
  }
  if (field !== 'title' && value.trim()) {
    const image = value.trim();
    const match = image.match(/^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/);
    const bytes = match && Buffer.from(match[1], 'base64');
    const validUpload = bytes && bytes.length >= 20 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    if (!validUpload) {
      try { const url = new URL(image); if (image.length > 2000 || url.protocol !== 'https:' || url.username || url.password) throw new Error(); }
      catch { return res.status(400).json({ error: 'Ảnh không hợp lệ. Hãy chọn lại ảnh JPG, PNG hoặc WebP.' }); }
    }
  }
  const { rows } = await pool.query(`INSERT INTO account_playlists (account_id, ${field})
    VALUES ($1, $2) ON CONFLICT (account_id) DO UPDATE SET ${field}=EXCLUDED.${field}
    RETURNING title, cover_url, background_url`, [req.user.userId, value.trim()]);
  notify(req);
  res.json({ playlist: rows[0] });
}));

router.post('/', asyncRoute(async (req, res) => {
  const { roomId, videoId } = req.body || {};
  if (typeof videoId !== 'string' || !/^[\w-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: 'Bài hát không hợp lệ.' });
  }
  let song;
  if (roomId !== undefined) {
    const room = typeof roomId === 'string' && getRoom(roomId);
    if (!room || ![...room.members.values()].some(member => String(member.userId) === String(req.user.userId))) {
      return res.status(403).json({ error: 'Bạn cần ở trong phòng để lưu bài hát.' });
    }
    song = room.queue.find(item => item.videoId === videoId);
    if (!song) return res.status(404).json({ error: 'Bài hát không còn trong hàng đợi.' });
  } else {
    const { title, author = '', duration = '' } = req.body;
    if (typeof title !== 'string' || !title.trim() || title.length > 500
      || typeof author !== 'string' || author.length > 200
      || !((typeof duration === 'string' && duration.length <= 20) || (typeof duration === 'number' && Number.isFinite(duration) && duration >= 0))) {
      return res.status(400).json({ error: 'Bài hát không hợp lệ.' });
    }
    song = { title: title.trim(), author: author.trim(), duration };
  }
  const result = await pool.query(`INSERT INTO account_favourite_songs
    (account_id, video_id, title, author, thumbnail_url, duration_seconds)
    VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (account_id, video_id) DO NOTHING`,
    [req.user.userId, videoId, String(song.title || '').slice(0, 500), String(song.author || '').slice(0, 200),
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, Math.min(86400, Math.round(durationSeconds(song.duration)))]);
  notify(req);
  const playlist = await pool.query('SELECT title FROM account_playlists WHERE account_id=$1', [req.user.userId]);
  res.json({ saved: true, alreadySaved: result.rowCount === 0, playlistTitle: playlist.rows[0]?.title || 'Favourite Song' });
}));

router.delete('/:videoId', asyncRoute(async (req, res) => {
  if (!/^[\w-]{11}$/.test(req.params.videoId)) return res.status(400).json({ error: 'Bài hát không hợp lệ.' });
  await pool.query('DELETE FROM account_favourite_songs WHERE account_id=$1 AND video_id=$2', [req.user.userId, req.params.videoId]);
  notify(req);
  res.json({ deleted: true });
}));

function notify(req) {
  const io = req.app.get('io');
  if (!io) return;
  for (const socket of io.sockets.sockets.values()) {
    if (String(socket.user?.userId) === String(req.user.userId)) socket.emit('favourites:updated');
  }
}

router.use((error, req, res, next) => res.status(503).json({ error: 'Chưa cập nhật được Favourite Song. Vui lòng thử lại.' }));
module.exports = router;
