const MAINTENANCE_ENABLED = false;
const MAINTENANCE_ALLOW_PUBLIC_ID = 'admindeptrai';
const MAINTENANCE_MESSAGE = 'Hiện tại ứng dụng đang bảo trì, vui lòng truy cập sau.';

function isAllowedAccount(account) {
  if (!MAINTENANCE_ENABLED) return true;
  return String(account?.public_id || '').toLowerCase() === MAINTENANCE_ALLOW_PUBLIC_ID;
}

module.exports = {
  MAINTENANCE_ENABLED,
  MAINTENANCE_ALLOW_PUBLIC_ID,
  MAINTENANCE_MESSAGE,
  isAllowedAccount,
};
