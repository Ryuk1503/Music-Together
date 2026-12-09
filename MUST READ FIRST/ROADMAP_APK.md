# Lộ trình phát triển ứng dụng Android (APK) — YTM Together

Tài liệu này theo dõi toàn bộ tiến trình đóng gói và phát triển ứng dụng di động Android (file `.apk`) cho **YouTube Music Together** bằng nền tảng Capacitor.

**Phát hành mới nhất 2026-10-23:** Music Together **0.1.0.2 / versionCode 7**, URL đóng gói `https://musictogether.alwaysdata.net`. User đã duyệt giữ nguyên modal: “Đã có bản cập nhật mới!”, dòng phiên bản lấy bản thực tế đang cài, changelog `Bản cập nhật v0.1.0.2:\n- Chuyển sang địa chỉ musictogether.alwaysdata.net.`, nút Để sau/Cập nhật ngay. Vite + cap sync + Gradle assembleDebug thành công; manifest/version/URL APK đúng, chữ ký khớp bản 6. APK root đã push GitHub commit `92b70ef`, file server `/home/musictogether/apps/YTM-Together.apk` và route phiên bản đã upload SHA256 khớp. Không chạy emulator/UI/test chức năng; user tự cài trên điện thoại. Các phiên bản và trạng thái bên dưới là lịch sử. APK cũ dùng URL cũ, có thể cần tải thủ công từ `/api/app/download` trên domain mới để cài đè.

---

## Phân công trách nhiệm

* 🤖 **AI (Antigravity):** Cài đặt thư viện, cấu hình Capacitor, thiết lập mã nguồn Android Native (Gradle, Manifest, WebView), xử lý cơ chế Background Audio, build file `.apk`.
* 👤 **User:** Cài đặt file `.apk` lên điện thoại thật, trải nghiệm nghe nhạc khi tắt màn hình/chuyển app, phản hồi kết quả kiểm thử.

---

## Danh sách công việc chi tiết

- [x] **Bước 1: Khởi tạo và cấu hình Capacitor trong client** `[🤖 AI]`
  - Cài đặt `@capacitor/core`, `@capacitor/cli`, `@capacitor/android` vào `client/`.
  - Tạo file cấu hình `capacitor.config.json` (`appId: com.ytmtogether.app`, `appName: YTM Together`).
  - Cập nhật logic `isMobileDevice` trong `MobileBlocker.jsx`: Tự động bỏ chặn nếu đang chạy trong App Native (`Capacitor.isNativePlatform()`).
  - Kiểm tra build frontend Vite. (Hoàn thành)

- [x] **Bước 2: Khởi tạo dự án Android Native & Cấu hình Manifest** `[🤖 AI]`
  - Chạy `npx cap add android` để sinh thư mục `client/android/`.
  - Cấu hình quyền trong `AndroidManifest.xml`:
    - `android.permission.INTERNET`
    - `android.permission.ACCESS_NETWORK_STATE`
    - `android.permission.WAKE_LOCK`
    - `android.permission.FOREGROUND_SERVICE`
    - `android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK`
  - Đồng bộ tài nguyên giao diện web sang Android (`npx cap sync android`). (Hoàn thành)

- [x] **Bước 3: Xử lý cơ chế phát nhạc trong nền (Background Playback)** `[🤖 AI]`
  - Tùy biến `MainActivity.java` / Android WebView:
    - Bật `setMediaPlaybackRequiresUserGesture(false)`
    - Ngăn WebView tự ngắt âm thanh và timers khi ứng dụng rơi vào trạng thái background / tắt màn hình.
  - Cấu hình Foreground Service (`MusicService.java`) với `WAKE_LOCK` và Notification ongoing giữ app không bị Android hệ thống đóng.
  - Vô hiệu hóa sự kiện `visibilitychange` và khóa `document.hidden = false` trong môi trường App Native. (Hoàn thành)

- [x] **Bước 4: Biên dịch và đóng gói file APK (`app-debug.apk`) & In-App Update** `[🤖 AI]`
  - Thiết lập biến môi trường `JAVA_HOME` (JDK 23) và `ANDROID_HOME` (Android Sdk).
  - Tích hợp Native Plugin `AppUpdatePlugin.java` & `REQUEST_INSTALL_PACKAGES` để hỗ trợ tải và tự động mở trình cài đặt cập nhật ngay trong ứng dụng.
  - Chạy Gradle Wrapper (`gradlew.bat assembleDebug`) trong `client/android/` (bản cập nhật 2026-09-27: versionCode 4, versionName 0.0.3).
  - Xuất file cài đặt `YTM-Together.apk` ra ngay thư mục gốc dự án. (Hoàn thành)

- [ ] **Bước 5: Cài đặt và kiểm thử thực tế trên điện thoại** `[👤 USER]`
  - Bản 0.0.3 đã qua build, Android lint, kiểm tra chữ ký khớp APK trước và cài trên giả lập Android. MediaSession/MediaStyle hiện trong bảng điều khiển hệ thống; callback tạm dừng/chuyển bài về JavaScript hoạt động; thành viên không có quyền chuyển bài. Modal cập nhật đã kiểm tra trên trình duyệt với API/native giả lập.
  - Lượt thử phát YouTube khi tắt màn hình trên giả lập bị buffering nên **chưa xác nhận phát nền thực tế**; cần kiểm tra bằng bản APK trên điện thoại, không coi việc hiện media player là bằng chứng nghe nền thành công.
  - Tải file `.apk` vào điện thoại Android và tiến hành cài đặt.
  - Đăng nhập tài khoản, vào phòng nghe nhạc.
  - Kiểm tra xem nhạc có tiếp tục phát khi:
    1. Tắt màn hình điện thoại.
    2. Chuyển sang ứng dụng khác (Facebook, lướt web,...).
  - Phản hồi kết quả để hoàn thiện hoặc tinh chỉnh.
