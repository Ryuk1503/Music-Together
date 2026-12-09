const express = require('express');
const { pool } = require('../config/db');
const { authenticateToken } = require('../middleware/auth');
const { ID_CARD, ITEMS, shopAction } = require('../utils/shop');
const { getUserChristmasProgress } = require('../utils/christmasEasterEgg');
const router = express.Router();
const MUSIC_CARDS = [{
  id: 'tcg-im1-b001', name: 'The Cassette', type: 'music-card', cardType: 'band',
  series: 'IM1', code: 'IM1-B001/100', rarity: 'super_rare',
  front: '/cards/im1-b001-the-cassette-front-v1.png', back: '/cards/im1-band-back-v1.png',
}, {
  id: 'tcg-im1-b002', name: 'Cá Hồi Hoang', type: 'music-card', cardType: 'band',
  series: 'IM1', code: 'IM1-B002/100', rarity: 'super_rare',
  front: '/cards/im1-b002-ca-hoi-hoang-front-v1.png', back: '/cards/im1-band-back-v1.png',
}, {
  id: 'tcg-im1-b003', name: 'The Flob', type: 'music-card', cardType: 'band',
  series: 'IM1', code: 'IM1-B003/100', rarity: 'super_rare',
  front: '/cards/im1-b003-the-flob-front-v3.png', back: '/cards/im1-band-back-v1.png',
}, {
  id: 'tcg-im1-b004', name: 'The Sans', type: 'music-card', cardType: 'band',
  series: 'IM1', code: 'IM1-B004/100', rarity: 'super_rare',
  front: '/cards/im1-b004-the-sans-front-v3.png', back: '/cards/im1-band-back-v1.png',
}, {
  id: 'tcg-im1-b005', name: 'Ciggarats', type: 'music-card', cardType: 'band',
  series: 'IM1', code: 'IM1-B005/100', rarity: 'super_rare',
  front: '/cards/im1-b005-ciggarats-front-v1.png', back: '/cards/im1-band-back-v1.png',
}, {
  id: 'tcg-im1-b006', name: 'MCK', type: 'music-card', cardType: 'band',
  series: 'IM1', code: '', rarity: 'super_rare',
  front: '/cards/im1-b006-mck-front-v2.png', back: '/cards/im1-band-back-v1.png',
}, {
  id: 'tcg-im1-b006-truant-fu', name: 'Truant Fu', type: 'music-card', cardType: 'band',
  series: 'IM1', code: 'IM1-B006/100', rarity: 'super_rare',
  front: '/cards/im1-b006-truant-fu-front-v1.png', back: '/cards/im1-band-back-v1.png',
}, {
  id: 'tcg-im1-b007', name: 'Sloth', type: 'music-card', cardType: 'band',
  series: 'IM1', code: 'IM1-B007/100', rarity: 'super_rare',
  front: '/cards/im1-b007-sloth-front-v1.png', back: '/cards/im1-band-back-v1.png',
}, {
  id: 'tcg-im1-s001', name: 'Đồng Hồ Cát', type: 'music-card', cardType: 'song',
  series: 'IM1', code: 'IM1-S001/100', rarity: 'rare',
  front: '/cards/im1-s001-dong-ho-cat-front-v3.png', back: '/cards/im1-song-back-v1.png',
}];
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
router.use(authenticateToken);
router.get('/', wrap(async (req, res) => {
  const wallet = (await pool.query('SELECT notes FROM account_profiles WHERE id=$1', [req.account.id])).rows[0];
  const { rows } = await pool.query('SELECT item_id FROM account_inventory WHERE account_id=$1 AND quantity>0', [req.account.id]);
  const christmasProgress = await getUserChristmasProgress(pool, req.account.id);
  res.json({
    items: ITEMS.map(item => {
      const owned = rows.some(row => row.item_id === item.id);
      if (item.unlockRequirement === 'christmas-easter-egg') {
        return {
          ...item,
          owned,
          locked: !owned && !christmasProgress.unlocked,
          unlockProgress: christmasProgress.heardCount,
          unlockTotal: christmasProgress.total,
        };
      }
      return { ...item, owned };
    }),
    notes: wallet.notes,
  });
}));
router.get('/inventory', wrap(async (req, res) => {
  const { rows } = await pool.query('SELECT item_id,quantity FROM account_inventory WHERE account_id=$1 AND quantity>0', [req.account.id]);
  res.json({
    publicId: req.account.public_id,
    items: rows.filter(row => ITEMS.some(item => item.id === row.item_id)).map(row => ({ ...ITEMS.find(item => item.id === row.item_id), quantity: row.quantity, equipped: req.account.equipped_badge === row.item_id })),
    cards: req.app.enabled('musicTcgDemo')
      ? rows.filter(row => MUSIC_CARDS.some(card => card.id === row.item_id)).map(row => ({ ...MUSIC_CARDS.find(card => card.id === row.item_id), quantity: row.quantity }))
      : [],
  });
}));
router.get('/recipients', wrap(async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (query.length < 2) return res.json({ recipients: [] });
  const { rows } = await pool.query(`SELECT a.id,a.public_id,p.display_name FROM accounts a
    JOIN account_profiles p ON p.id=a.id WHERE a.id<>$1
    AND (strpos(lower(a.public_id),lower($2))>0 OR strpos(lower(p.display_name),lower($2))>0)
    ORDER BY lower(a.public_id) LIMIT 20`, [req.account.id, query]);
  res.json({ recipients: rows });
}));
for (const action of ['buy', 'use']) router.post('/' + action, wrap(async (req, res) => {
  const result = await shopAction(pool, req.account.id, { ...req.body, action });
  const io = req.app.get('io');
  if (!result.replayed && io) {
    if (Object.hasOwn(result, 'equippedBadge')) {
      const { findRoomBySocket } = require('../utils/roomManager');
      for (const socket of io.sockets.sockets.values()) if (socket.user?.userId === req.account.id) {
        socket.user.equippedBadge = result.equippedBadge;
        const room = findRoomBySocket(socket.id);
        const member = room?.members.get(socket.id);
        if (member) member.equippedBadge = result.equippedBadge;
        for (const message of room?.messages || []) if (message.userId === req.account.id) message.equippedBadge = result.equippedBadge;
      }
      io.emit('account:badgeUpdated', { userId: req.account.id, equippedBadge: result.equippedBadge });
    }
    for (const socket of io.sockets.sockets.values()) if (socket.user?.userId === req.account.id) {
      socket.emit('inventory:updated');
      if (action === 'buy') socket.emit('notes:updated', { userId: req.account.id, notes: result.notes });
      else if (result.itemId === ID_CARD.id) socket.emit('account:idUpdated', { publicId: result.publicId });
    }
  }
  res.json(result);
}));
router.use((error, req, res, next) => {
  if (!error.status) console.error('Shop request failed:', error.message);
  res.status(error.status || 503).json({ error: error.status ? error.message : 'Chưa thể thực hiện. Vui lòng thử lại.' });
});
module.exports = router;
