const express = require('express');
const { searchYouTube } = require('../utils/youtubeSearch');
const { resolveSession } = require('../middleware/auth');
const { getSearchHistory } = require('../utils/listeningPersonalization');

const router = express.Router();

// GET /api/youtube/search?q=query
router.get('/search', async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q || q.length > 200) return res.status(400).json({ error: 'Từ khóa phải dài từ 1 đến 200 ký tự.' });
    const [results, history] = await Promise.allSettled([
      searchYouTube(q),
      resolveSession(req.headers).then(account => account ? getSearchHistory(account.id, q) : []),
    ]);
    const preferred = history.status === 'fulfilled' ? history.value : [];
    if (results.status === 'rejected' && !preferred.length) throw results.reason;
    const videos = results.status === 'fulfilled' ? results.value : [];
    const byId = new Map(videos.map(video => [video.videoId, video]));
    const seen = new Set(preferred.map(video => video.videoId));
    res.json({ videos: [
      ...preferred.map(video => byId.get(video.videoId) || video),
      ...videos.filter(video => !seen.has(video.videoId)),
    ].slice(0, 10) });
  } catch (err) {
    console.error('Search error:', err.message);
    res.status(502).json({ error: 'Chưa lấy được kết quả từ YouTube. Vui lòng thử lại.' });
  }
});

module.exports = router;
