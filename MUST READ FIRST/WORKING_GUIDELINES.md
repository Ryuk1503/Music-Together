# WORKING_GUIDELINES.md — Quy trình làm việc cho AI coding agent

> File này là **ENTRY POINT** cho mọi AI coding agent làm việc trên dự án YouTube Music Together. Không tạo thêm file "AI_START_HERE" hay tương tự — đây chính là điểm khởi đầu.
> Đọc **Core Rules** trước MỌI task. Các phần sau chỉ đọc khi cần.
> Mục tiêu tổng: **tiết kiệm context / token / credit** — đọc ít nhất mà làm đúng nhất.

---

## CORE RULES (đọc trước MỌI task)

1. **Code là nguồn chân lý.** Tài liệu chỉ để định vị. Nếu docs mâu thuẫn code → xác minh bằng code, tin code, rồi cập nhật docs cũ.
2. **Tra trước khi quét.** Thứ tự bắt buộc: file này → `PROJECT_ARCHITECTURE.md` → xác định feature/file/symbol → mở file trực tiếp → search có mục tiêu (symbol/route/import/event/endpoint). Repo-wide search là phương án CUỐI CÙNG — phải dừng và hỏi user trước khi làm.
3. **Chỉ làm đúng cái được yêu cầu.** Không refactor, không cleanup, không rename, không tối ưu, không sửa bug/UI/file ngoài phạm vi. Ghi nhận các phát hiện ngoài phạm vi vào mục "Out-of-scope findings" cuối task để user quyết định.
4. **Giữ project gọn.** Chọn giải pháp thay đổi **tối thiểu**. Không thêm file/helper/abstraction/wrapper/duplicate utility khi không bắt buộc cho yêu cầu hiện tại. Ba dòng giống nhau tốt hơn một abstraction vội.
5. **Phân quyền quyết định** (mục 3.2): quyết định lớn PHẢI hỏi user trước; chi tiết nhỏ, cục bộ, rủi ro thấp thì tự quyết.
6. **User tự test sau deploy** (yêu cầu 2026-09-29, mục 5): không tự chạy test, browser/UI check hay giả lập. Chỉ build cần thiết để deploy; chỉ test khi user yêu cầu rõ.
7. **Thấy dấu hiệu refactor dở dang / duplicate implementation / nhiều code path song song** → KHÔNG tự chọn một path để "sửa". Dừng lại, báo cáo và hỏi user.
8. **Hoàn thành task code = Completed/Files changed/Verification/Architecture/Out-of-scope findings** (mục 6).
9. **Sửa xong thì build/deploy**, để user tự test. Theo `AGENTS.md` về thao tác triển khai; quy tắc không tự test ở mục 5 được ưu tiên hơn hướng dẫn kiểm thử cũ trong các tài liệu khác.
10. **Quy tắc cập nhật APK:** Đối với ứng dụng Android (APK), mỗi lần cập nhật, AI PHẢI **review trước bản cập nhật cho user** (phiên bản mấy — `versionCode`, `versionName`; các nội dung sẽ ghi trong bản cập nhật / changelog hiển thị ở cửa sổ cập nhật in-app) để user duyệt trước khi tiến hành cập nhật/phát hành.

---

## 1. Hiểu yêu cầu

- Xác định yêu cầu là gì, PHẠM VI ở đâu (feature nào, file nào), và điều gì KHÔNG thuộc phạm vi.
- Nếu yêu cầu mơ hồ: xem trong bối cảnh của dự án web app này (phòng nhạc, audio, auth, shop, lịch sử nghe...); tra `PROJECT_ARCHITECTURE.md` để hiểu feature trước khi hỏi user.
- Chỉ hỏi user khi thật sự thiếu thông tin quyết định — không hỏi những thứ tự tra được trong code/docs.

## 2. Định vị code (search strategy — bắt buộc theo thứ tự)

1. Đọc Core Rules (file này).
2. Tra `PROJECT_ARCHITECTURE.md` theo feature group → feature → file → symbol.
3. Xác định feature/file/symbol liên quan đến yêu cầu.
4. **Mở file trực tiếp** bằng Read (đã biết path từ bản đồ).
5. Search **có mục tiêu**: grep đúng symbol / route / import / socket event / tên bảng / endpoint — trong file hoặc module chứa nó.
6. Search **trong phạm vi module** (`server/src/utils/`, `client/src/pages/`...) khi chưa chắc vị trí.
7. Vẫn chưa đủ → **DỪNG và hỏi user** trước khi search toàn repository. Đây là phương án cuối cùng.

**Dừng khám phá ngay khi đủ context để làm việc.** Mỗi bước đọc thêm đều tốn token — không đọc cho chắc.

**Bỏ qua khi khám phá code:** `node_modules/`, `vendor/`, `dist/`, `build/`, `coverage/`, `.cache/`, `.git/`, generated code, lockfiles, `server/public/`, `.deploy-local/`. Khi build/test/deploy cần đến chúng, chỉ đọc đúng artifact, cấu hình hoặc script liên quan; không quét secrets, không in key/token/`.env`.

## 3. Phạm vi & quyền quyết định

### 3.1 Phạm vi

- Chỉ xử lý đúng yêu cầu. Bug/layout cũ, code xấu, dead code (xem cảnh báo kiến trúc mục 10 trong `PROJECT_ARCHITECTURE.md`) → KHÔNG sửa; chỉ ghi vào "Out-of-scope findings".
- Không thêm feature "tiện tay", không defensive coding cho kịch bản không thể xảy ra, không feature flag / backward-compatibility shim khi đổi được thẳng.

### 3.2 Quyền quyết định

**Tự quyết (nhỏ, cục bộ, rủi ro thấp):** đặt tên biến cục bộ, thứ tự helper trong cùng file, format chuỗi UI, class Tailwind, xử lý nhỏ trong một hàm, chọn cách viết idiom đã có sẵn trong codebase.

**PHẢI hỏi user trước:** database schema, migration, API contract, public interface, thay đổi kiến trúc, ranh giới module, auth/permission, dependency lớn, **thêm package mới**, data model, hành vi lưu bền vững (persistent behavior), backward compatibility, core business behavior, thiết kế cross-module.

### 3.3 Báo cáo ảnh hưởng TRƯỚC khi sửa

Nếu thay đổi chạm tới bất kỳ điều nào dưới đây, mô tả trước cho user ảnh hưởng dự kiến rồi mới sửa:
- ≥ 5 files, hoặc ≥ 2 modules
- Database (schema/data)
- API contract
- Kiến trúc
- Dependency quan trọng

## 4. Chỉnh sửa

- **Music/Song TCG (2026-10-19):** user cho AI tự ghép thẻ Music hoàn chỉnh từ artwork + khung chung, khác luồng Band bàn giao layer để user tự ghép. Tên bài căn tâm đúng giữa thẻ độc lập, tên band nhỏ ngay **bên trái** cùng baseline theo đính chính của user (không căn giữa cả cụm). Giữ quầng màu/chi tiết mềm khi tách nền, không cắt nham nhở; Đồng Hồ Cát v3 giữ artwork vàng mềm của v2, chỉ đổi band sang trái. Xem Indie Music TCG/README.md. Không mặc định Music là Super Rare.

- **Lưu thẻ đã chốt (2026-10-19):** Indie Music TCG lưu bản chính thức trong `cards/<thẻ>/exports/`, giữ thành phần trong `layers/` để tái sử dụng; sau khi user chốt thì xóa toàn bộ preview của thẻ, không xóa bản chính thức/layer/metadata và không tự đóng ZIP. Nếu xóa vĩnh viễn bị chặn, có thể chuyển preview vào Thùng rác và báo rõ.

- **Bàn giao Indie Music TCG (2026-10-19):** khi đã có mẫu nền/artwork và logo, tách PNG người/chủ thể và logo nền trong suốt, nền sạch cùng các thành phần độc lập; xuất khung chung đã điền tên/mã/icon với ô ảnh trong suốt để user tự set up. Gom toàn bộ thành phần mỗi thẻ vào một folder `cards/<thẻ>/layers/`, bàn giao đường dẫn/hướng dẫn; không đóng ZIP trừ khi user yêu cầu. Lưu lâu dài trong workspace cho user và AI tái sử dụng, không tự dọn như file tạm hoặc tạo bản sao song song. Không tự chốt ghép/cấp/deploy. Chi tiết ở Indie Music TCG/README.md; preview chỉ khi được yêu cầu.

- **Tên thẻ Indie Music TCG (chốt 2026-10-18):** lấy độ đậm/khoảng cách The Flob làm mẫu. Thẻ mới dùng `CardName` trong ItemBrowser và `.music-card-original-name` hiện có (4cqw/600, dịch xuống 0.35cqw), không generate lại chữ hoặc đặt thông số riêng; xem quy chuẩn mới nhất trong Indie Music TCG/README.md.

- **Indie Music TCG (user chốt 2026-10-10):** đọc `Indie Music TCG/README.md` trước khi làm thẻ. Các thẻ sau dùng chung khung The Cassette đầu tiên và ảnh biểu tượng theo độ hiếm; chỉ thay nền/artwork, tên và ID. Super Rare dùng `client/public/cards/rarity-super-rare.png`; không generate lại khung/icon hay dùng sao ký tự. Ghép theo ItemArtwork/CardRarity và CSS hiện có.

- **Minimal diff.** Sửa đúng chỗ cần sửa; giữ style của code xung quanh (server: CommonJS `require`; client: ESM; UI text tiếng Việt; chú thích gần như không có — chỉ giải thích WHY không hiển nhiên).
- Convention phải tuân theo:
  - Mọi REST call từ client đi qua `client/src/api/index.js` (axios instance đã gắn CSRF header `X-YTM-Request: 1`) — không tự tạo fetch/axios mới (trừ `client/src/audioDiagnostics.js` đã cố ý tách).
  - Notes là số lớn: dùng BigInt ở client, BIGINT/thận trọng ở server.
  - Socket event mới: đặt tên theo pattern `group:action` hiện có; tra bảng events trong `PROJECT_ARCHITECTURE.md` mục 3.5 trước khi đặt tên trùng.
  - Test: `node:test`, file `*.test.js` đặt **cạnh** module được test.
  - KHÔNG sửa trực tiếp `server/public/` — đó là build output của `client/`.
- Không tạo file mới nếu yêu cầu giải quyết được trong file hiện có. Không tạo file kế hoạch/analytic/tổng hợp tạm trong repo.

## 5. Build/deploy trước, user tự kiểm thử


- Theo yêu cầu user ngày 2026-09-29: sửa xong thì deploy để user tự test. Không tự viết/chạy test, test DB/API, mở browser, chụp screenshot, kiểm tra UI hay chạy giả lập; không hỏi lại có cần test không.
- Vẫn đọc code liên quan và chạy build cần thiết để tạo artifact deploy. Nếu build/upload lỗi thì sửa lỗi trong phạm vi task; không deploy artifact build lỗi.
- Chỉ xác nhận thao tác deploy hoàn tất (upload thành công, backend cần restart thì xác nhận process mới). Không chạy thêm kiểm thử chức năng trước/sau deploy. Báo rõ đã deploy, chờ user test; không tuyên bố UI/chức năng đã được kiểm thử.
- APK dùng giao diện từ site: không đóng gói lại chỉ để cập nhật JavaScript. Quy trình duyệt nội dung bản cập nhật native vẫn áp dụng.
- Quy tắc này ưu tiên hơn các yêu cầu tự test trong `AGENTS.md`, `PROJECT_ARCHITECTURE.md`, README và tài liệu lịch sử. Các ghi chú dưới đây chỉ dùng **khi user yêu cầu kiểm thử rõ ràng**.
- Không có script `npm test`. Chạy `node --test` với đường dẫn file cụ thể từ `server/` hoặc `client/`. Test **SKIP vì thiếu `TEST_DATABASE_URL` không phải PASS**.
- Test DB dùng database test riêng hoặc schema tạm riêng với `search_path` cố định. Đọc setup/cleanup trước khi dùng test cũ; không chạy migration/test phá dữ liệu trên schema production. Khi chạy trên SSH host, upload source đang sửa vào thư mục staging riêng, dùng dependencies phù hợp và nạp biến kết nối kín; không sửa source live chỉ để chạy test.
- Kiểm thử browser dùng component/build hiện tại và API fixture khớp contract hiện tại. Phân biệt UI mock với API/database thật. Hover kiểm tra desktop; component dùng chung APK cần kiểm tra đường click/modal ở viewport hẹp khi đổi layout, không mặc định build APK hay chạy giả lập.
- Script `.deploy-local/` là helper lịch sử, không phải suite chuẩn. Kiểm tra import, port, fixture và runtime trước khi tái dùng. `navigation-chat-test.cjs` đã lỗi `React.createContext is not a function` trên Node 24 và còn giả định HTML audio cũ; không dùng làm gate cho IFrame hiện tại. Nếu harness lỗi, ghi rõ và dùng kiểm tra tương ứng trên runtime hiện tại; không sửa code sản phẩm chỉ để chiều harness cũ.

## 6. Cập nhật tài liệu

- **Chỉ cập nhật docs bị ảnh hưởng trực tiếp** khi code change làm docs đó sai. Không viết lại docs không liên quan.
- **`PROJECT_ARCHITECTURE.md`:** chỉ cập nhật khi có thay đổi kiến trúc THẬT — file/feature/sub-feature quan trọng mới hoặc bị di chuyển/xóa, trách nhiệm module đổi, symbol quan trọng đổi, dependency quan trọng đổi, luồng data/API đổi. KHÔNG cập nhật cho bug fix hay thay đổi cài đặt nội bộ.
- **Decision log:** chỉ ghi quyết định có giá trị dài hạn (kiến trúc, ràng buộc, workaround, migration, legacy issue) — và ghi vào chính docs liên quan (`NATIVE_AUDIO.md`, `MUSIC_HISTORY.md`... theo pattern hiện có), không tạo file log riêng cho quyết định nhỏ.
- **Trước khi tạo doc mới:** kiểm tra docs hiện có (README, NATIVE_AUDIO, MUSIC_HISTORY, SECURITY_REVIEW, AGENTS, PROJECT_ARCHITECTURE, file này) — ưu tiên reuse/update; không nhân bản nội dung; không đổi tên file hiện có khi chưa cần.

## 7. Deploy (sau khi sửa và build cần thiết)

Theo `AGENTS.md` (trích ý):
- Deploy là một phần của hoàn thành task — KHÔNG hỏi lại quyền deploy.
- Backup các production file bị ảnh hưởng trước khi upload; giữ nguyên data/session hiện có.
- Chỉ giữ một bản backup mới nhất của dự án theo yêu cầu 2026-09-29: tạo bản mới thành công rồi xóa backup cũ trên host/local. Backup thất bại thì giữ bản cũ. Chỉ sao lưu phần bị ảnh hưởng để tránh đầy quota; không xóa dữ liệu live/snapshot phòng/key khi dọn backup. Chi tiết tại `AGENTS.md`.
- Publish **cả frontend build** đi kèm backend (upload backend-only không hoàn thành UI change).
- Build mặc định ra `client/dist/`; publish nội dung vào `server/public/` trên host. Chi tiết đường dẫn, thứ tự upload và kiểm chứng nằm trong `AGENTS.md`.
- Backend cần restart: agent dùng alwaysdata API theo `AGENTS.md`, xác nhận PID mới và `Server running`; HTTP 204 chưa đủ. Không chờ PO-token heartbeat của pipeline cũ.
- Sau deploy giao user tự test theo mục 5. Không tự kiểm thử site/feature; chỉ xác nhận upload và restart cần thiết hoàn tất. Không báo "deploy xong" nếu backend vẫn chờ restart.

### 7.1 Quy trình cập nhật ứng dụng Android (APK)
- **Review trước bản cập nhật (bắt buộc):** Trước khi đóng gói APK hoặc cập nhật `/api/app/version`, AI phải trình bày trước cho user:
  1. Số phiên bản mới: `versionCode` và `versionName`.
  2. Bản xem trước nguyên văn nội dung sẽ hiển thị trong modal In-App Update trên điện thoại: tiêu đề, dòng phiên bản, `changelog` và nhãn nút; thể hiện rõ xuống dòng và cách trình bày để user duyệt câu chữ, nội dung nhìn và thẩm mỹ. Không dùng danh sách kỹ thuật nội bộ thay cho nội dung dành cho người dùng.
  3. Chờ user chốt nội dung hiển thị trước khi build và phát hành; nếu sửa nội dung đã duyệt thì trình lại phần thay đổi.
  4. Đây là bước duyệt nội dung và thẩm mỹ cửa sổ cập nhật, không phải yêu cầu duyệt lại từng chi tiết triển khai kỹ thuật. Vẫn tiếp tục điều tra, sửa code trong phạm vi đã được cho phép và kiểm chứng không đóng gói APK trong lúc chờ duyệt.
- **Cách viết nội dung cập nhật:** Có hai loại dòng, đều trình bày bằng gạch đầu dòng. Cập nhật tính năng/cải tiến viết nội dung trực tiếp. Sửa lỗi bắt đầu bằng nhãn **Sửa lỗi:** được in đậm, phần mô tả phía sau dùng chữ thường. Ví dụ: `- Bổ sung tìm kiếm bài hát.` và `- **Sửa lỗi:** Trình điều khiển nhạc không hiển thị khi phát nhạc.` Nhãn phải được render đậm trong cửa sổ cập nhật, không hiển thị nguyên dấu `**`. Viết ngắn, tự nhiên, tập trung vào thay đổi người dùng nhìn thấy; không khẳng định đã khắc phục hành vi chưa kiểm thử.
- **Phiên bản trong giai đoạn phát triển:** Dùng `versionName` dạng `0.0.x`; bản đang chuẩn bị theo yêu cầu ngày 2026-09-27 là `0.0.3`. `versionCode` vẫn tăng so với APK đã phát hành để giữ luồng cập nhật Android. Dòng "hiện tại" trong cửa sổ cập nhật lấy phiên bản thực tế của APK đang cài, không ghi cứng theo bản xem trước.
- **Biên dịch APK:** Sử dụng JDK 23 (`JAVA_HOME="C:\Program Files\Java\jdk-23"`), Android SDK và chạy `gradlew.bat assembleDebug` trong `client/android/`.
- **Phát hành APK:** Xuất file ra `YTM-Together.apk` tại thư mục gốc dự án, commit và push lên GitHub để link raw download hoạt động. Đồng thời cập nhật `server/src/routes/appVersion.js`.

## 8. Output format (cuối mỗi task code)

```
Completed:
<việc đã làm, 1-2 câu>

Files changed:
- <path> — <thay đổi ngắn>

Verification:
<những gì đã check/chạy + kết quả; nói rõ cái gì chưa verify được>

Architecture:
<Changed/Not changed. Nếu changed: PROJECT_ARCHITECTURE.md đã cập nhật chưa.>

Out-of-scope findings:  (chỉ khi có)
- <phát hiện ngoài phạm vi, để user quyết>
```

Không tường thuật quá trình giữa chừng trong báo cáo cuối.

## 9. Ngôn ngữ & style tài liệu

- Mô tả bằng **tiếng Việt**, giữ nguyên thuật ngữ kỹ thuật English (JWT, middleware, range request...).
- Tiêu đề section có thể English; identifier/tên hàm/tên bảng/biến **không bao giờ** dịch.
- Ưu tiên: rõ ràng, ngắn, có cấu trúc, dễ search, AI-friendly (bảng, list, path chính xác).

## 10. Bản đồ nhanh

- Kiến trúc & định vị feature/file/symbol: **`PROJECT_ARCHITECTURE.md`** (kèm cảnh báo legacy/dead code ở mục 10 của nó).
- Player hiện tại: `PROJECT_ARCHITECTURE.md` mục 5 và 8.4; `NATIVE_AUDIO.md` chỉ lưu lịch sử pipeline cũ. Lịch sử nghe + BXH + reset: `MUSIC_HISTORY.md`. Bảo mật: `SECURITY_REVIEW.md`. Chạy local + tổng quan: `README.md`. Deploy: `AGENTS.md`.

## 11. Kết thúc cuộc trò chuyện (`End`)

- Khi user gửi riêng `End` (không phân biệt hoa/thường), cập nhật `MUST READ FIRST/HANDOFF.md` và trả link file để dùng trong cuộc trò chuyện mới.
- File bàn giao thật ngắn, ưu tiên dưới 500 từ: mục tiêu, quyết định/ràng buộc đã chốt, việc hoàn thành, việc còn dở/bước tiếp theo, file/symbol cần đọc, trạng thái test/deploy và blocker thực tế.
- Có thể dùng ký hiệu/English để giảm token nhưng phải rõ cho AI tiếp theo. Không chép lịch sử hội thoại, không lặp tài liệu kiến trúc, không chứa secret. Ghi đè bản bàn giao cũ bằng trạng thái mới nhất.
- AI ở cuộc trò chuyện mới đọc HANDOFF.md nếu có sau Core Rules; đối chiếu code khi cần. Đây là bản bàn giao, không phải entry point mới.
