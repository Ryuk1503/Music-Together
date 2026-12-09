# Music Together 🎵

Ứng dụng nghe nhạc YouTube cùng bạn bè theo phòng, đồng bộ theo thời gian thực.

Web hiện tại: **https://musictogether.alwaysdata.net/** (đổi tài khoản hosting ngày 2026-10-23). Android **0.1.0.2, versionCode 7** đã đóng gói địa chỉ mới; [tải APK](https://musictogether.alwaysdata.net/api/app/download) để cài đè bản cũ. Chữ ký giữ nguyên; bản cũ trỏ URL cũ nên có thể cần tải thủ công. Địa chỉ `r1u205.alwaysdata.net` chỉ phục vụ thông báo chuyển tên miền (HTTP 410), không phục vụ ứng dụng/API hay kết nối phòng. Thông tin triển khai mới nhất ở `MUST READ FIRST/AGENTS.md`.

## Tính năng

- Đăng ký bằng tên và mật khẩu, tạo/tham gia phòng có hoặc không có mật khẩu.
- Bấm tên → Hồ sơ để sửa tên dùng đăng nhập, ảnh, tiểu sử và mật khẩu; ID riêng không đổi khi đổi tên. Tài khoản và hồ sơ lưu trong PostgreSQL.
- Tìm nhạc, quản lý hàng đợi, tự đề xuất bài tiếp theo; host điều khiển phát/dừng/tua/chuyển bài.
- Chat trong phòng, trả lời tin nhắn kèm trích dẫn.
- Shop và Túi đồ: mua Thẻ đổi ID (30 Notes), dùng một thẻ để đổi ID; không đổi tên đăng nhập.
- Nghe nền trên Android và tiếp tục nghe khi quay về trang chủ.
- Thống kê thời gian nghe, xếp hạng nghệ sĩ, tổng kết phiên và lưu lịch sử nhạc chung.

Nghe đủ 600 giây nhận 1 Note, không giới hạn mỗi ngày. Thời gian tính riêng từng tài khoản khi bộ đếm phòng chạy, giữ phần dư khi đổi phòng và không cộng trùng nhiều tab/phòng.

## Công nghệ

- `client/`: React, Vite, TailwindCSS, Socket.IO Client.
- `server/`: Node.js, Express, Socket.IO, PostgreSQL.
- Phát nhạc thông qua YouTube IFrame Player (chạy ẩn trong DOM, hiển thị ảnh thu nhỏ và giao diện tùy chỉnh).

## Chạy local

Cần Node.js ≥ 22.12 và PostgreSQL có chứng chỉ TLS hợp lệ.

Tạo database và cấu hình `server/.env`:

```dotenv
DATABASE_URL=postgresql://user:password@host:5432/ytm_together
JWT_SECRET=thay-bang-chuoi-bi-mat
PORT=3001
APP_URL=http://localhost:5173
```

Chạy backend và frontend trong hai terminal riêng:

```bash
cd server
npm install
npm run dev
```

```bash
cd client
npm install
npm run dev
```

Mở `http://localhost:5173`; backend chạy tại `http://localhost:3001`. Các bảng dữ liệu được khởi tạo khi backend khởi động.

## Build, kiểm thử và deploy

Trong `client/`, `npm run build` xuất vào `client/dist/`. Backend serve `server/public/`, vì vậy phải publish nội dung build vào thư mục này; hoặc build trực tiếp bằng `npm run build -- --outDir ../server/public`. APK hiện tải giao diện từ site, không cần đóng gói lại cho thay đổi web.

Không có script `npm test`; dùng `node --test` với file liên quan, ví dụ `node --test src/routes/admin.test.js` trong `server/`. Test DB cần `TEST_DATABASE_URL` và schema test cô lập; SKIP không phải PASS. UI cần kiểm tra browser bên cạnh build.

Quy trình hiện tại: [deploy và restart](MUST%20READ%20FIRST/AGENTS.md), [kiểm thử](MUST%20READ%20FIRST/WORKING_GUIDELINES.md), [player IFrame và Android](MUST%20READ%20FIRST/PROJECT_ARCHITECTURE.md), [lịch sử nhạc](MUST%20READ%20FIRST/MUSIC_HISTORY.md). `NATIVE_AUDIO.md` lưu pipeline cũ; dữ liệu chuẩn bị game đã bỏ, game chưa triển khai.

Phiên đăng nhập dùng cookie HttpOnly (Secure khi `NODE_ENV=production`). Báo cáo bảo mật lịch sử: [SECURITY_REVIEW.md](MUST%20READ%20FIRST/SECURITY_REVIEW.md).
