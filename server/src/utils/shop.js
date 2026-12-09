const { getUserChristmasProgress } = require('./christmasEasterEgg');
const ID_CARD = { id: 'id-change-card', name: 'Thẻ đổi ID', price: 30,
  description: 'Dùng để đổi ID tài khoản.' };
const TIMEBOX = { id: 'timebox', name: 'Hộp thời gian', price: 10,
  description: 'Gửi một lá thư đến người khác, với thời gian nhận là ít nhất 14 ngày kể từ ngày viết. Hãy dùng nó để lưu giữ những kỉ niệm!' };
const BADGES = [
  ['badge-cat', 'Mèo nghe nhạc'], ['badge-vinyl', 'Đĩa than'],
  ['badge-whale', 'Cá voi nhỏ'], ['badge-moon', 'Trăng khuyết'],
  ['badge-jellyfish', 'Sứa'],
  ['badge-lily', 'Hoa Ly'],
].map(([id, name]) => ({ id, name: `Huy hiệu: ${name}`, price: 20, type: 'badge',
  description: 'Trang trí cạnh tên tài khoản. Sở hữu vĩnh viễn, có thể trang bị hoặc tháo trong Túi đồ.' }));
BADGES.push({
  id: 'badge-snowman',
  name: 'Huy hiệu: Người tuyết',
  price: 20,
  type: 'badge',
  unlockRequirement: 'christmas-easter-egg',
  description: 'Trang trí cạnh tên tài khoản. Sở hữu vĩnh viễn, có thể trang bị hoặc tháo trong Túi đồ.',
});
const ITEMS = [ID_CARD, TIMEBOX, ...BADGES];
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function normalizePublicId(value) {
  const id = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[a-z0-9][a-z0-9_-]{2,23}$/.test(id)) fail(400, 'ID cần 3–24 ký tự: chữ không dấu, số, dấu gạch ngang hoặc gạch dưới.');
  if (/^(?:together|ytmt-)\d+$/.test(id)) fail(400, 'ID dạng together kèm số được dành cho tài khoản mới.');
  return id;
}

async function shopAction(pool, accountId, { requestId, action, itemId, newId, quantity = 1, recipientId, title, content, sender, deliverAt, equipped = true }) {
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) fail(400, 'Yêu cầu không hợp lệ.');
  const item = ITEMS.find(item => item.id === itemId);
  if (!item || !['buy', 'use'].includes(action)) fail(400, 'Vật phẩm không hợp lệ.');
  const letter = action === 'use' && itemId === TIMEBOX.id;
  const badge = item.type === 'badge';
  const permanent = badge;
  if (badge && action === 'use' && typeof equipped !== 'boolean') fail(400, 'Trạng thái huy hiệu không hợp lệ.');
  const id = action === 'use' && !letter && !permanent ? normalizePublicId(newId) : '';
  if (letter) {
    title = typeof title === 'string' ? title.trim() : '';
    content = typeof content === 'string' ? content.trim() : '';
    sender = typeof sender === 'string' ? sender.trim() : '';
    if (!title || title.length > 200 || !content || content.length > 5000 || sender.length > 100) fail(400, 'Kiểm tra tiêu đề, nội dung và chữ ký của thư.');
    if (typeof recipientId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(recipientId) || recipientId === accountId) fail(400, 'Hãy chọn một người nhận khác bạn.');
    recipientId = recipientId.toLowerCase();
    if (recipientId === accountId.toLowerCase()) fail(400, 'Hãy chọn một người nhận khác bạn.');
    if (typeof deliverAt !== 'string' || !Number.isFinite(Date.parse(deliverAt))) fail(400, 'Thời gian nhận thư không hợp lệ.');
    deliverAt = new Date(deliverAt).toISOString();
  }
  const count = action === 'buy' ? quantity : 1;
  if (!Number.isSafeInteger(count) || count < 1 || count > 2147483647) fail(400, 'Số lượng không hợp lệ.');
  if (badge && count !== 1) fail(400, 'Mỗi huy hiệu chỉ cần mua một lần.');
  // Preserve existing one-item request fingerprints for retries after deployment.
  const payload = JSON.stringify({ itemId, newId: id, ...(count === 1 ? {} : { quantity: count }),
    ...(letter ? { recipientId, title, content, sender, deliverAt } : {}),
    ...(permanent && action === 'use' ? { equipped } : {}) });
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const account = (await db.query('SELECT * FROM accounts WHERE id=$1 FOR UPDATE', [accountId])).rows[0];
    if (!account) fail(401, 'Vui lòng đăng nhập lại.');
    const previous = (await db.query('SELECT action,payload,result FROM account_shop_actions WHERE account_id=$1 AND request_id=$2', [accountId, requestId])).rows[0];
    if (previous) {
      if (previous.action !== action || previous.payload !== payload) fail(409, 'Yêu cầu này đã được sử dụng.');
      await db.query('COMMIT');
      return { ...previous.result, replayed: true };
    }
    let result;
    if (action === 'buy') {
      if (badge && (await db.query('SELECT 1 FROM account_inventory WHERE account_id=$1 AND item_id=$2 AND quantity>0', [accountId, itemId])).rowCount) fail(409, 'Bạn đã sở hữu huy hiệu này.');
      if (item.unlockRequirement === 'christmas-easter-egg') {
        const progress = await getUserChristmasProgress(db, accountId);
        if (!progress.unlocked) fail(403, `Nghe đủ ${progress.total} bài Easter Egg Giáng Sinh để mở khóa huy hiệu này (${progress.heardCount}/${progress.total}).`);
      }
      if (!Number.isSafeInteger(item.price) || item.price < 0) fail(400, 'Vật phẩm chưa mở bán.');
      const total = BigInt(item.price) * BigInt(count);
      const wallet = (await db.query('SELECT notes,fixed_notes FROM account_profiles WHERE id=$1 FOR UPDATE', [accountId])).rows[0];
      if (!wallet || (wallet.fixed_notes == null && BigInt(wallet.notes) < total)) fail(400, 'Bạn chưa đủ Notes để mua số lượng này.');
      const balance = (await db.query('UPDATE account_profiles SET notes=notes-$2,updated_at=now() WHERE id=$1 RETURNING notes', [accountId, String(total)])).rows[0];
      const inventory = (await db.query(`INSERT INTO account_inventory(account_id,item_id,quantity) VALUES($1,$2,$3)
        ON CONFLICT(account_id,item_id) DO UPDATE SET quantity=account_inventory.quantity+$3 RETURNING quantity`, [accountId, itemId, count])).rows[0];
      result = { itemId, quantity: inventory.quantity, purchased: count, total: String(total), notes: balance.notes, price: item.price };
    } else if (badge) {
      const inventory = (await db.query('SELECT quantity FROM account_inventory WHERE account_id=$1 AND item_id=$2 AND quantity>0', [accountId, itemId])).rows[0];
      if (!inventory) fail(400, 'Bạn chưa sở hữu huy hiệu này.');
      const nextBadge = equipped ? itemId : account.equipped_badge === itemId ? null : account.equipped_badge;
      await db.query('UPDATE accounts SET equipped_badge=$2,updated_at=now() WHERE id=$1', [accountId, nextBadge]);
      result = { itemId, quantity: inventory.quantity, equippedBadge: nextBadge };
    } else if (letter) {
      const recipient = (await db.query('SELECT id,username,public_id FROM accounts WHERE id=$1', [recipientId])).rows[0];
      if (!recipient) fail(404, 'Người nhận không còn tồn tại.');
      const timing = (await db.query("SELECT now() AS written_at, $1::timestamptz >= now() + interval '336 hours' AS valid", [deliverAt])).rows[0];
      if (!timing.valid) fail(400, 'Thời gian nhận phải cách ngày viết ít nhất 14 ngày.');
      const inventory = (await db.query('UPDATE account_inventory SET quantity=quantity-1 WHERE account_id=$1 AND item_id=$2 AND quantity>0 RETURNING quantity', [accountId, itemId])).rows[0];
      if (!inventory) fail(400, 'Bạn chưa có Hộp thời gian trong túi đồ.');
      const letterId = require('node:crypto').randomUUID();
      await db.query(`INSERT INTO timebox_letters(id,sender_id,recipient_id,author,sender,title,content,created_at,deliver_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [letterId, accountId, recipient.id, `${account.username} (${account.public_id})`, sender || account.username, title, content, timing.written_at, deliverAt]);
      result = { itemId, quantity: inventory.quantity, letterId, recipientName: recipient.username, writtenAt: timing.written_at, deliverAt };
    } else {
      if (id === account.public_id.toLowerCase()) fail(400, 'ID mới đang trùng với ID hiện tại.');
      if (id === 'admindeptrai' && account.id !== 'd7d6fe17-3b15-4de1-b2ca-33d6fa414dc6') fail(409, 'ID này không khả dụng.');
      // Keep this previously promised special ID reserved for its owner.
      if (id === 'lycutihihi' && account.public_id !== id) fail(409, 'ID này không khả dụng.');
      const used = (await db.query('SELECT id FROM accounts WHERE lower(public_id)=$1', [id])).rowCount;
      if (used) fail(409, 'ID này đã có người sử dụng.');
      const inventory = (await db.query('UPDATE account_inventory SET quantity=quantity-1 WHERE account_id=$1 AND item_id=$2 AND quantity>0 RETURNING quantity', [accountId, itemId])).rows[0];
      if (!inventory) fail(400, 'Bạn chưa có Thẻ đổi ID trong túi đồ.');
      await db.query('UPDATE accounts SET public_id=$2,updated_at=now() WHERE id=$1', [accountId, id]);
      result = { itemId, quantity: inventory.quantity, publicId: id, previousId: account.public_id };
    }
    await db.query('INSERT INTO account_shop_actions(account_id,request_id,action,payload,result) VALUES($1,$2,$3,$4,$5)', [accountId, requestId, action, payload, JSON.stringify(result)]);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    if (error.code === '23505') fail(409, 'ID này đã có người sử dụng.');
    if (error.code === '22003') fail(400, 'Số lượng vượt khả năng lưu trữ. Vui lòng chọn số lượng nhỏ hơn.');
    throw error;
  } finally { db.release(); }
}
module.exports = { ID_CARD, TIMEBOX, ITEMS, normalizePublicId, shopAction };
