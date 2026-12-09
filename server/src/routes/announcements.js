const express = require('express');
const { pool } = require('../config/db');
const { authenticateToken, requireAdmin } = require('../middleware/auth');

const router = express.Router();
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.get('/', authenticateToken, async (req, res) => {
  try {
    const userCreatedAt = req.account?.created_at || new Date(0);
    const { rows } = await pool.query(
      `SELECT * FROM (
         SELECT id::text, title, content, sender, category, include_future_users, created_at,
           created_at AS received_at, NULL::text AS author
         FROM system_announcements WHERE include_future_users = true OR created_at >= $1
         UNION ALL
         SELECT 'timebox:' || id::text, title, content, sender, 'timebox', false, created_at,
           deliver_at AS received_at, author
         FROM timebox_letters WHERE recipient_id=$2 AND deliver_at<=now()
       ) mail ORDER BY received_at DESC, id DESC LIMIT 50`,
      [userCreatedAt, req.account.id]
    );
    res.json({ announcements: rows });
  } catch (err) {
    res.status(500).json({ error: 'Chưa tải được danh sách thư.' });
  }
});

router.post('/', authenticateToken, requireAdmin, async (req, res) => {
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';
  const sender = typeof req.body.sender === 'string' && req.body.sender.trim() ? req.body.sender.trim() : 'Ban Quản Trị';
  const category = req.body.category === 'update' ? 'update' : 'general';
  const includeFutureUsers = req.body.include_future_users !== false;
  if (!title || !content) {
    return res.status(400).json({ error: 'Tiêu đề và nội dung không được để trống.' });
  }
  if (title.length > 200 || content.length > 5000 || sender.length > 100) {
    return res.status(400).json({ error: 'Nội dung vượt quá độ dài cho phép.' });
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO system_announcements (title, content, sender, category, include_future_users) VALUES ($1, $2, $3, $4, $5) RETURNING id, title, content, sender, category, include_future_users, created_at`,
      [title, content, sender, category, includeFutureUsers]
    );
    const announcement = rows[0];
    const io = req.app.get('io');
    io?.emit('announcement:new', announcement);
    res.json({ success: true, announcement });
  } catch (err) {
    res.status(500).json({ error: 'Không thể gửi thông báo.' });
  }
});

router.delete('/:id', authenticateToken, requireAdmin, async (req, res) => {
  const id = req.params.id;
  try {
    const { rowCount } = await pool.query('DELETE FROM system_announcements WHERE id = $1', [id]);
    if (rowCount === 0) {
      return res.status(404).json({ error: 'Không tìm thấy thư.' });
    }
    const io = req.app.get('io');
    io?.emit('announcement:deleted', { id: Number(id) });
    res.json({ success: true, id: Number(id) });
  } catch (err) {
    res.status(500).json({ error: 'Không thể xóa thư.' });
  }
});

module.exports = router;
