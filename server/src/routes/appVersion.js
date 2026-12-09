const express = require('express');
const path = require('node:path');
const router = express.Router();

const APP_VERSION_INFO = {
  versionCode: 7,
  versionName: '0.1.0.2',
  minSupportedVersionCode: 1,
  apkUrl: 'https://github.com/Ryuk1503/Music-Together/raw/main/YTM-Together.apk',
  changelog: 'Bản cập nhật v0.1.0.2:\n- Chuyển sang địa chỉ musictogether.alwaysdata.net.',
  releaseDate: '2026-10-23',
};

router.get('/version', (req, res) => {
  res.json(APP_VERSION_INFO);
});

router.get('/download', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.download(path.resolve(__dirname, '../../../YTM-Together.apk'), 'YTM-Together.apk', error => {
    if (error && !res.headersSent) next(error);
  });
});

module.exports = router;
