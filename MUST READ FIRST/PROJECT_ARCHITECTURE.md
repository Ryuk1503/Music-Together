# PROJECT_ARCHITECTURE.md — Bản đồ kiến trúc Music Together

> File này là **bản đồ tra cứu kiến trúc** cho AI coding agent và lập trình viên.
> Cách dùng đúng: đọc `WORKING_GUIDELINES.md` trước → tra feature/file cần sửa ở đây → mở file trực tiếp, KHÔNG quét repository.
> **Code là nguồn chân lý.** Nếu mô tả ở đây lệch với code, hãy tin code, xác minh lại, rồi cập nhật file này.
> Cập nhật lần cuối: 2026-09-29.

---

## 1. Tổng quan hệ thống

**Tên chính thức từ 2026-10-09:** Music Together. Logo double play xanh/xanh đen trên nền xám xanh (preview thứ 2), dùng ở header/đăng nhập/favicon và launcher Android. ID thành viên, package Android `com.ytmtogether.app`, URL hosting và tên file APK giữ nguyên. Bản Android đổi thương hiệu: `versionCode 6`, `versionName 0.1.0.1`.

Web app nghe nhạc YouTube cùng nhau: tạo phòng, đồng bộ playback real-time, chat, thưởng Notes theo thời gian nghe, Shop đổi ID, lịch sử nghe nhạc toàn cục và BXH nghệ sĩ.

**Mô hình triển khai:** MỘT process Node.js (Express + Socket.IO) serve cả REST API và static build của client. Build mặc định ra `client/dist/`; publish nội dung vào `server/public/` để server serve kèm SPA fallback. Deploy trên alwaysdata (xem `AGENTS.md`).

| Thành phần | Công nghệ |
|---|---|
| Backend | Node.js **CommonJS** (`require`), Express 4, Socket.IO 4, `pg` (PostgreSQL), `bcryptjs` (chỉ verify mật khẩu reset database) |
| Frontend | React 18 + Vite 7 (**ESM**), react-router-dom 7, TailwindCSS 3, axios, socket.io-client, lucide-react, YouTube IFrame Player API |
| Tests | `node:test` (built-in), file `*.test.js` nằm **cạnh module** (`server/src/**/*.test.js`, `client/src/**/*.test.js`) |

**Ranh giới thư mục:**

| Thư mục | Vai trò |
|---|---|
| `server/src/` | Backend: `index.js` (entry), `routes/`, `middleware/`, `socket/`, `utils/`, `config/` |
| `client/src/` | SPA React: `pages/`, `components/`, `hooks/`, `context/`, `api/` |
| `server/public/` | Bản frontend được publish cho Express/Capacitor; không sửa tay. Build `client/dist/` rồi copy, hoặc dùng `npm run build -- --outDir ../server/public` từ `client/` |
| `.deploy-local/` | Artifacts triển khai/benchmark riêng tư — không thuộc kiến trúc app |

**Environment variables (server):**

**Chatbot Echo (2026-10-06):** `utils/echoBot.js` nạp cấu hình riêng tư `server/.env.bot` (Git bỏ qua), gọi Groq với model `openai/gpt-oss-20b`. Luật bot ở `config/echoRules.md`. Sau khi chấp nhận tin chat mới nhắc `@Echo` (không phân biệt hoa thường, khớp tên mention đầy đủ), socket handler gọi bot bất đồng bộ với 8 tin text gần nhất trong cùng phòng; không gửi tệp, API key chỉ dùng ở backend. Tin bot có `isBot: true`, nhãn BOT, không mở hồ sơ và không tự kích hoạt bot. Phản hồi tối đa 500 ký tự, tối đa 4 yêu cầu đồng thời mỗi phòng; timeout toàn lượt 90 giây (mỗi request thường 20 giây, tra web 40 giây), tối đa 6 vòng/12 tool calls; quá tải/lỗi có thông báo trong chat. Dùng luồng chat và snapshot phòng hiện có, không đổi database. Sửa luật/cấu hình cần restart backend. Log `[echo]` có traceId, stage chat_plan/web_search/chat_followup, HTTP status, usage, quota headers và số Limit/Used/Requested; không ghi chat, kết quả web hay API key. HTTP 429 có thời gian chờ ≤25 giây được thử lại đúng một lần theo retry-after, trong deadline toàn lượt; lỗi 429 ở công cụ web được chuyển ra thông báo đúng loại quota/thời gian chờ, không gọi tiếp model để giải thích lỗi.

**Ngữ cảnh nhạc Echo:** Trạng thái đưa tên bài, author/kênh YouTube và videoId của bài đang phát, currentIndex và số bài vào ngữ cảnh. `get_room_music` đọc trạng thái mới và hàng đợi theo trang (mặc định 10, tối đa 20 bài), gồm vị trí và trạng thái played/current/upcoming; không gửi toàn bộ danh sách vào mọi request. Author là kênh tải lên, không mặc định là nghệ sĩ đã xác minh; câu hỏi kiến thức nghệ sĩ vẫn cần tra web.

**Công cụ Echo:** Câu hỏi kiến thức phải gọi `search_web`, backend dùng Groq `browser_search` với `tool_choice: required` (tìm web, không phải Google; user đã chọn). Tách request tra cứu khỏi công cụ tác động phòng. `search_music` chỉ tìm/gợi ý bài và trả tên/author, không đưa videoId ra chat. `add_music(query)` tự tìm YouTube và thêm kết quả phù hợp đầu tiên trong một tool call, metadata lấy từ kết quả tìm thật; yêu cầu add/thêm/phát bài dùng trực tiếp công cụ này, tránh model dừng ở bảng kết quả. Chỉ xác nhận đã thêm sau success=true, câu hỏi chưa rõ thì hỏi lại ngắn; luật cấm bảng Markdown/mã video/emoji/dấu sao trong chat. `sendReply` lọc emoji và dấu * khỏi phản hồi Echo trước khi lưu/phát, để bảo đảm văn bản thường dù model không tuân luật. `room_control` hỗ trợ play/pause/skip/seek/set_mode/set_autoplay qua các hàm xử lý nút hiện có của handler; kiểm tra lại người gọi còn ở phòng, quyền host cho skip/seek/mode/autoplay, quyền thêm bài và bài hiện tại trước khi thao tác. Mode có thể đặt trực tiếp bằng `cyclePlaybackMode(room, targetMode)` để tránh đi qua shuffle khi muốn tắt repeat. Lệnh trùng trong cùng lượt không thực hiện lại. Luật chỉ cho phép thao tác theo yêu cầu rõ ràng trong tin nhắn hiện tại, không theo lịch sử/kết quả web; chỉ báo thành công sau kết quả công cụ.

| Biến | Dùng ở | Ý nghĩa |
|---|---|---|
| `DATABASE_URL` | `config/db.js` | PostgreSQL connection string |
| `DATABASE_RESET_PASSWORD_HASH` | `utils/resetLeaderboard.js` | bcrypt hash mật khẩu xóa database |
| `APP_URL`, `RENDER_EXTERNAL_URL` | `index.js`, `middleware/auth.js` | Origin được phép |
| `PORT`, `HOST`/`IP`, `NODE_ENV` | `index.js` | Production: `NODE_ENV=production` đổi tên cookie sang `__Host-ytm_session` |
| `TEST_DATABASE_URL` | các test `*.db.test.js` | DB test riêng; thiếu thì test tự skip |

**Chạy local:** `server/`: `npm install && npm run dev` (port 3001). `client/`: `npm install && npm run dev` (Vite, port 5173). Chi tiết trong `README.md`.

**Tài liệu chuyên đề hiện có (đọc khi đụng feature tương ứng):**
`README.md` (tổng quan), `NATIVE_AUDIO.md` (audio pipeline + lịch sử tối ưu chi tiết), `MUSIC_HISTORY.md` (lịch sử nghe + BXH + reset + album tracks), `SECURITY_REVIEW.md` (đợt rà soát bảo mật 2026-09-22), `AGENTS.md` (quy tắc deploy alwaysdata), `WORKING_GUIDELINES.md` (quy trình làm việc).

---

## 2. Nhóm Auth & Tài khoản

### 2.1 Đăng nhập / đăng ký / session


| File | Symbol quan trọng |
|---|---|
| `server/src/routes/auth.js` | `POST /api/auth/register` (pg_advisory_xact_lock 73120412; tạo `accounts` + `account_profiles` + session + audit event; `public_id` từ sequence `account_public_id_seq`, dạng `ytmt-NN`), `POST /api/auth/login` (FOR UPDATE + recheck password hash), `GET /api/auth/me`, `POST /api/auth/logout` (xóa session + disconnect socket), `POST /api/auth/password` (đổi mật khẩu, thu hồi mọi session cũ, cấp cookie mới) |
| `server/src/middleware/auth.js` | `sessionToken` (parse cookie 64-hex), `resolveSession` (JOIN `account_sessions` + `accounts`), `createSession` (randomBytes(32); DB chỉ lưu sha256 `token_hash`), `csrfGuard` (header `X-YTM-Request: 1` + sec-fetch-site), `allowedSocketRequest` (check origin), `authenticateToken`, `requireAdmin`, `limitAuth` (IP 100/15 phút, per-name 20/15 phút), `disconnectAccount`, `publicUser` |
| `server/src/utils/passwords.js` | `hashPassword` / `verifyPassword` — scrypt N=32768, r=8, p=3, format `scrypt$N$r$p$salt$hash`, tối đa 2 derive đồng thời, `timingSafeEqual` |

Cookie session: `__Host-ytm_session` (production) / `ytm_session` (dev) — HttpOnly, Secure, SameSite=Lax, maxAge 7 ngày. **Không dùng JWT cho auth** (JWT chỉ còn cho audio ticket).

| File (client) | Symbol quan trọng |
|---|---|
| `client/src/pages/GuestPage.jsx` | Form login/register hợp nhất (mode state), gọi `authenticate` |
| `client/src/context/AuthContext.jsx` | bootstrap `/auth/me`, `authenticate`, `logout`, `changePassword`, `updateUser`, nghe event `session-expired` |
| `client/src/api/index.js` | axios instance, baseURL `/api`, header `X-YTM-Request: '1'`; interceptor 401 → dispatch `session-expired` (trừ auth endpoints) |
| `client/src/context/SocketContext.jsx` | `io()` withCredentials; production dùng `window.location.origin`, dev `localhost:3001`; `session-renewed` → reconnect; xử lý `account:idUpdated` |

**Flow auth (điểm cần nhớ):**
1. Login/register → server set HttpOnly cookie + trả user public.
2. Mọi REST call mang cookie + header `X-YTM-Request` (CSRF). 401 → AuthContext logout.
3. Socket.IO: `io.use` (trong `socket/handler.js`) check origin + `resolveSession` từ handshake headers; **mỗi event** được re-auth qua `socket.use` + rate limit 240 events/phút.
4. Khách xem danh sách phòng tại `/`. GuestPage hiển thị hộp thoại xác thực khi chọn đăng nhập, tạo phòng hoặc vào phòng; App.jsx đưa `/login`, `/register` và link phòng của khách về sảnh với thao tác tương ứng. Sau xác thực, RoomListPage tiếp tục thao tác đã chọn.

### 2.2 Hồ sơ cá nhân

| File | Symbol quan trọng |
|---|---|
| `server/src/routes/guest.js` | `GET/PATCH /api/guest/profile` — whitelist field: `display_name` (≤30), `bio` (≤500), `avatar_url`/`cover_url` (webp data-URI ≤90000 bytes hoặc https URL). PATCH `display_name` đồng bộ `accounts.username` + `name_key` và emit `member:listUpdated` |
| `client/src/pages/ProfilePage.jsx` | GET/PATCH profile, hiển thị notes, icon Crown cho admin, đổi mật khẩu qua dialog; bảng màu tên hình vuông căn phải dùng absolute overlay, che nội dung dưới mà không đẩy layout |
| `client/src/components/ProfileImagePicker.jsx` | `prepareImage` — resize bằng canvas (512px avatar / 1200px cover) → webp data-URI ≤90000 bytes **trước khi gửi** |
| `client/src/components/AccountNotice.jsx` | `<AccountNotice>` + `useAccountDialog` (AccountContext) — dialog đổi mật khẩu, gọi `changePassword` |

### 2.3 Xem hồ sơ thành viên trong phòng

**Màu tên hồ sơ (2026-10-05):** `account_profiles.name_color` lưu màu hex `#RRGGBB` hoặc chuỗi rỗng cho mặc định, có constraint DB và validate ở PATCH `/api/guest/profile` (`field: name_color`). GET/PATCH hồ sơ cá nhân và GET hồ sơ thành viên/admin trả `name_color`. `ProfilePage.jsx` đặt ô chọn màu cạnh tên; bảng chỉnh màu bên dưới hình vuông tối đa 320px, căn phải, dải chọn màu native hình chữ nhật, màu mẫu, nhập hex, xem trước, Lưu/Hủy/Mặc định. Màu hiển thị trên tên ở trang hồ sơ, `MemberProfileCard.jsx`, tab Thành viên và chat. `resolveSession` đọc màu qua LEFT JOIN hồ sơ, handler chat gắn `nameColor` tại thời điểm gửi; tin cũ và tên trong trích dẫn giữ màu đã lưu, không cập nhật lại khi join/đổi màu. PATCH màu cập nhật thành viên trong RAM, emit `account:nameColorUpdated` để RoomPage/thẻ hồ sơ cập nhật; không sửa lịch sử chat. Click tên trong `Chat.jsx` mở modal `MemberProfileCard` qua route hồ sơ thành viên hiện có, không mở rộng quyền truy cập.

| File | Symbol quan trọng |
|---|---|
| `server/src/routes/rooms.js` | `GET /api/rooms/:roomId/members/:userId/profile` — chỉ khi người xem đang là thành viên cùng phòng |
| `client/src/components/MemberProfileCard.jsx` | Hover-card/modal dùng chung cho MemberList và AdminPage; tên, huy hiệu, public ID dưới tên, Notes, ảnh và tiểu sử; nghe `notes:updated` và `account:badgeUpdated` |
| `server/src/routes/admin.js` | `GET /api/admin/accounts/:userId/profile` chỉ cho admin; trả cùng bộ field hồ sơ với route thành viên (`id`, `display_name`, `public_id`, `is_admin`, `equipped_badge`, `bio`, `avatar_url`, `cover_url`, `notes`) |

**Bảng DB (schema tạo trong `server/src/utils/accounts.js`):** `accounts`, `account_profiles`, `account_sessions`, `account_auth_limits`, `account_events` (audit), `account_note_progress`, `account_note_rewards`, `account_inventory`, `account_shop_actions`. Trigger `preserve_fixed_notes` chặn ghi đè `fixed_notes`.

---

## 3. Nhóm Phòng nghe nhạc & Realtime sync

### 3.1 Vòng đời phòng

| File | Symbol quan trọng |
|---|---|
| `server/src/utils/roomManager.js` | `rooms` Map (**in-memory**), `createRoom` (id = uuid slice 8; `sessionId` uuid), `joinRoom` (phòng trống có người vào lại → lên host, clear `emptyRoomTimer`), `leaveRoom` (EMPTY_ROOM_TTL **10 phút** rồi xóa phòng; tự chuyển host cho member đầu), `deleteRoom`, `findRoomBySocket` (linear scan), `getPlaybackState` (ngoại suy `currentTime` theo wall-clock khi đang play), `addToQueue` (MAX_QUEUE_SIZE 200, trim prefix đã phát, chặn restricted, tự phát bài đầu), `removeFromQueue` / `moveInQueue` (chỉ upcoming), `kickMember`, `restrictMember`, `unrestrictMember`, `transferHost`, `isRestricted` |
| `server/src/socket/handler.js` | `setupSocket(io, deps)` — toàn bộ socket events; guard `room.ending` chỉ cho `room:leave`; `earlyAutoplayTimer` chạy mỗi 1 giây |
| `client/src/pages/RoomListPage.jsx` | Danh sách phòng (GET `/api/rooms` + `rooms:updated`), timer nghe ở góc phải dưới thẻ phòng, cùng hàng số thành viên (`rooms:listeningTime` mỗi giây), viền xanh hover vẽ từ giữa cạnh trên theo chiều kim đồng hồ một vòng trong 0,5 giây (`index.css`); modal tạo phòng (`room:create`, timeout 10s), modal mật khẩu → navigate kèm `state.password` |
| `client/src/roomConnection.js` | `subscribeToRoom` — join khi (re)connect, chống stale reply, timeout 15s, cleanup `room:leave` |
| `client/src/pages/RoomPage.jsx` | **Trung tâm client (≈655 dòng)**: state room/members/messages/queue/playback/autoplay/restricted; join qua `subscribeToRoom`; toàn bộ socket listeners; host emit `player:clock`/`player:ended`/`player:errorSkip`; MediaSession API; visibilitychange → rejoin; minimized bottom bar; summary qua `sessionStorage['room-summary:${roomId}']` |

⚠️ **Room state ở RAM, có snapshot qua `roomPersistence.js` để khôi phục sau restart.** Phòng trống được giữ 10 phút; vẫn giả định một process. Khi host mất kết nối tạm thời, `reserveHost` giữ quyền theo tài khoản trong 30 giây để nhận socket mới; sau thời hạn mới chuyển cho thành viên còn lại. Rời phòng chủ động chuyển quyền ngay. Sau restart, thành viên quay lại đầu tiên không lấy quyền của host đang trong thời gian chờ reconnect.

### 3.2 Đồng bộ playback (flow phức tạp nhất)

- **Server là truth:** `room.currentTime` + `room.lastSyncedAt`; `getPlaybackState()` ngoại suy theo wall-clock khi `isPlaying`.
- **Host client** emit `player:clock` để cung cấp duration cho `room.audioClock`; vị trí media không ghi đè đồng hồ phòng. Chỉ thao tác tua có chủ đích mới đổi vị trí; play/pause lấy vị trí hiện tại từ server và phát lại cho cả người gửi.
- **Đồng bộ tiến độ:** server phát `player:clock` mỗi giây từ đồng hồ phòng cho cả host và guest, kể cả lúc host đang reconnect. Khi clock có vẻ lệch hơn 3 giây, RoomPage yêu cầu snapshot mới qua ACK `player:sync` thay vì tua trực tiếp theo broadcast có thể đã trễ. Bù vị trí bằng nửa round-trip; không hiệu chỉnh nếu phản hồi mất hơn 1,5 giây, đang buffering/ẩn tab, đổi bài/play/pause/seek sau lúc gửi yêu cầu. Probe tối đa một lượt mỗi 5 giây; hook vẫn giữ cooldown tua 10 giây và ngưỡng lệch 3 giây. Tua chủ động hủy probe đang chờ. Khi IFrame chưa ready, hook giữ snapshot mới nhất và bù thời gian chờ; trở lại tab/reconnect chỉ giữ vị trí nếu còn trong ngưỡng đồng bộ. Âm lượng vẫn do `volumeRef` giữ.
- **Log chuyển bài:** `[player:advance]` phân biệt `player:next`, `player:ended`, `player:errorSkip`, kèm videoId, vị trí/thời lượng và mã lỗi khi client cung cấp. Không dùng lịch sử số giây nghe để khẳng định chính xác nguyên nhân skip nếu thiếu log sự kiện.
- **Guest và host** nhận trạng thái phòng khi join/F5 và các lệnh playback; RoomPage không nạp lại snapshot cũ lần thứ hai khi IFrame ready. `NATIVE_AUDIO.md` mô tả pipeline cũ, không dùng để triển khai IFrame hiện tại.
- **Phân quyền:** ai cũng `player:play`/`player:pause`; **host-only:** `player:seek`, `player:next`/`player:ended`/`player:errorSkip`, `player:toggleAutoplay`, `room:end`, `member:kick`/`member:restrict`/`member:transferHost`.
- **Dual-mount navigation:** `client/src/App.jsx` — `ListeningRoutes` giữ RoomPage mounted (minimized bottom bar) khi route trang chủ hiển thị; `useYouTubePlayer` giữ YouTube IFrame để tiếp tục nghe khi chuyển route.

### 3.3 Thành viên & moderation

- Server: `member:kick` / `member:restrict` / `member:transferHost` (handler.js) → `room:kicked`, `member:listUpdated`, `room:hostChanged`, `member:joined`, `member:left`.
- Client: `client/src/components/MemberList.jsx` (nút kick/restrict/transfer chỉ hiện với host, hover mở MemberProfileCard).

### 3.4 Chat trong phòng

| File | Symbol quan trọng |
|---|---|
| `server/src/socket/handler.js` | `chat:message` (gắn reply, validate), `chat:edit` / `chat:delete` / `chat:heart` (chỉ người gửi; đăng ký theo loop) → emit `chat:message` / `chat:updated` |
| `client/src/components/Chat.jsx` | Reply, edit inline, delete, heart, gộp tin nhắn liên tiếp cùng người trong 3 phút; index.css cho phép chọn/copy text khi dùng chuột (hover:hover, pointer:fine), giữ hành vi cảm ứng/native hiện có |

### 3.5 Bảng socket events (tra cứu nhanh)

**Ảnh/video chat (2026-09-30):** `client/src/components/Chat.jsx` chọn một tệp/tin qua nút `+` hoặc dán ảnh, preview có nút bỏ tệp, upload qua axios chung rồi gửi `chat:message` với `attachmentId`, `requestId` và callback xác nhận. `RoomPage.handleSendMessage` trả Promise, giữ bản nháp khi lỗi. `requestId` chống gửi trùng khi retry trong lịch sử phòng còn giữ; server tự dựng metadata/URL, không nhận URL tùy ý từ client. Nhấn media mở native HTML dialog qua portal (ảnh/video có controls, nút X, Escape).

**Sửa chat/sync (2026-10-07, sau hoàn trả hosting):** middleware socket trả ACK lỗi khi xác thực/rate limit thất bại thay vì để client timeout; packet đồng thời chỉ chia sẻ query session đang chạy, không cache session. Chat gửi kèm `roomId`, server chặn gửi nhầm phòng; client xác nhận cả bằng broadcast có cùng requestId/userId, tự thử lại tối đa một lần với cùng requestId khi ACK timeout/lỗi xác thực tạm thời/phòng đang reconnect. Chat đối chiếu snapshot để gỡ thư lỗi đã thực sự gửi. Sync chỉ hiệu chỉnh khi player phát liên tục 10s và lệch cùng chiều >3s liên tục ít nhất 3s; snapshot khi trở lại tab bị bỏ phần playback nếu ACK >1,5s hoặc đã có lệnh playback mới, bù nửa RTT cho snapshot hợp lệ. Các lệnh tua chủ động giữ nguyên. Chưa kiểm thử chức năng theo yêu cầu user tự test.

**Đang nhập (2026-10-07):** Chat gửi `chat:typing` tối đa một lần/2 giây khi gõ; server xác thực phòng và tự gắn tên/userId/socketId, giới hạn tín hiệu bật một lần/giây. Chỉ phát trạng thái trong cùng phòng, không phát nội dung bản nháp hay lưu snapshot. Chat nhận sự kiện trực tiếp qua SocketContext, hiển thị tên người khác phía trên ô nhập; ngừng sau 3 giây không gõ, blur/gửi/ẩn trang/rời phòng, hoặc hết hạn 5 giây phía người nhận. Cleanup listener và timer khi unmount/disconnect.

**Giới hạn chat trên máy (2026-10-06):** RoomPage chỉ giữ 200 tin mới nhất khi nhận `chat:message`, cùng giới hạn của server, tránh DOM/state và ảnh chat tăng không giới hạn trong phiên dài.

`server/src/routes/chatMedia.js`: POST `/api/rooms/:roomId/media` nhận binary ảnh JPG/PNG/GIF/WebP hoặc video MP4/WebM, tối đa 20 MiB/tệp; GET `/:id` hỗ trợ Range qua sendFile; DELETE `/:id` bỏ upload chưa gửi. Tất cả yêu cầu đăng nhập và đang là thành viên phòng; attachment chỉ được claim bởi người upload trong cùng phiên phòng. Kiểm tra chữ ký định dạng, stream xuống disk, tối đa hai upload đồng thời/toàn app và một/người. Lưu riêng `~/.cache/ytm-together/chat-media`, quota 128 MiB; metadata attachment đi cùng message/snapshot hiện có. Upload chưa gửi hết hạn sau 30 phút; cleanup mỗi 5 phút và trước upload, chỉ dọn file không còn tham chiếu sau ít nhất một giờ. Tệp live còn trong lịch sử phòng không bị tự xóa để lấy quota. `index.js` mount router, chạy cleanup sau restoreRooms và cho phép `img-src blob:` để preview local. Không thêm dependency hay bảng DB cho media.

**Client → Server:** `room:create`, `room:join`, `room:leave`, `room:end`, `player:clock`, `player:play`, `player:pause`, `player:seek`, `player:next`, `player:ended`, `player:errorSkip`, `player:toggleAutoplay`, `queue:add`, `queue:remove`, `queue:move`, `queue:autoAdd`, `member:kick`, `member:restrict`, `member:transferHost`, `chat:message`, `chat:typing`, `chat:edit`, `chat:delete`, `chat:heart`, `listening:progress`.

**Server → Client:** `rooms:updated`, `member:joined`, `member:left`, `member:listUpdated`, `room:kicked`, `room:hostChanged`, `room:ended`, `room:listeningTime`, `player:play`, `player:pause`, `player:seek`, `player:songChanged`, `player:autoplayChanged`, `queue:updated`, `chat:message`, `chat:typing`, `chat:updated`, `notes:updated` (từ `index.js`/`routes/shop.js`), `inventory:updated`, `account:idUpdated`, `leaderboard:updated` (coalesced 1s sau history commit; tức thì khi room:end / reset).

---

## 4. Nhóm Hàng đợi & Autoplay

### 4.1 Tìm kiếm YouTube

| File | Symbol quan trọng |
|---|---|
| `server/src/routes/youtube.js` | `GET /api/youtube/search?q=` → kết quả YouTube và các bài khớp lấy từ lịch sử của tài khoản hiện tại |
| `server/src/utils/listeningPersonalization.js` | `getSearchHistory` ưu tiên bài khớp tên hoặc nghệ sĩ đã nghe ít nhất hai lần, sau đó xét lượt nghe, thời lượng và lần nghe gần nhất |
| `server/src/utils/youtubeSearch.js` | `searchYouTube` (hl=vi, gl=VN), `parseSearchResults` (top 10, lọc ad/shorts/channel), `extractInitialData` (parser brace-depth) |
| `server/src/utils/youtubeHttp.js` | `fetchSearchPage` — **IPv4 bắt buộc** (family:4), cap response 8MB |
| `client/src/components/SearchPanel.jsx` | Gọi `/youtube/search`, click kết quả → `onAddToQueue` → RoomPage emit `queue:add`; Playlist tái dùng với `compact`, `addLabel` và callback lưu bài vào danh sách |

**Dropdown tìm kiếm (2026-10-05):** `SearchPanel` giữ thanh nhập trong flow, kết quả nằm absolute phía dưới với z-index 30, nền đục và cuộn riêng; có thể che tin nhắn nhưng không làm chat thấp xuống. Click bên ngoài/Escape đóng, focus thanh nhập mở lại kết quả. Mobile khi bàn phím mở vẫn giới hạn dropdown theo vùng tìm kiếm hiện tại.

### 4.2 Autoplay engine

| File | Symbol quan trọng |
|---|---|
| `server/src/utils/autoplay.js` | `prepareQueueEnd` (early autoplay: timer 1s của handler.js gọi; còn ≤10s cuối bài + autoplay bật + chưa có request chạy → lấy 1 recommendation, append KHÔNG đổi bài hiện tại, prefetch source), `advanceRoom` (ưu tiên queue manual; guard `autoplayRequest`; cap 3 thất bại → `autoplayError`), `cancelAutoplay`, `durationSeconds` |
| `server/src/utils/recommendations.js` | `getRecommendations` (scrape ytInitialData của watch page, cache 5 phút / 50 entries), `parseRecommendations` (compactVideoRenderer + lockupViewModel, lọc ad/LIVE) |
| `server/src/utils/artistPreference.js` | `artistKey` (NFKD, bỏ dấu, đ→d, strip suffix Official/Topic/VEVO...), `rememberArtist` (room.sessionArtists), `chooseRecommendation` (chỉ random trong nhóm cùng artistKey với bài hiện tại, fallback database nếu không có bài phù hợp), `recommendationExclusions` (bài hiện tại + 2 bài trước và các bài đang chờ; bài cũ hơn được chọn lại) |
| `server/src/utils/automaticQueue.js` | `addAutomaticSong` (nút "Tự động thêm": lock `autoAdding`, race checks) → `queue:autoAdd` |

**Fallback đề xuất:** `getRoomRecommendations` ưu tiên cùng artist; khi hết hoặc YouTube lỗi → `artistPreference.getPopularSong` đọc `music_song_stats` (play_count > 0, giảm dần, hòa chọn video_id). Bỏ 3 bài gần nhất + queue chờ. `room.fallbackVideoIds` lưu bài database đã thêm để đi tiếp BXH, hết ứng viên chưa dùng thì quay vòng ứng viên hợp lệ. Mỗi bài mới lại ưu tiên artist hiện tại. Không đổi schema.

**Flow autoplay:** `prepareQueueEnd` tải trước ứng viên YouTube. Khi chuyển bài, `advanceRoom` ưu tiên hàng đợi thủ công rồi gọi `choosePersonalizedSong` với các tài khoản đang có mặt trong phòng. Phòng một người dùng lịch sử của tài khoản đó. Với nhiều người, ưu tiên ứng viên trùng bài hoặc nghệ sĩ của nhiều tài khoản nhất, dùng đề xuất theo bài hiện tại hoặc bài phổ biến khi thiếu điểm chung. Kiểm tra lại bài hiện tại và hàng đợi trước khi thêm.

**Lặp lại/trộn bài (2026-10-05):** `Player.jsx` đặt nút giữa next và autoplay, host chuyển `off → repeat → shuffle → off` qua `player:cycleMode`. `roomManager.cyclePlaybackMode` chỉ trộn phần hàng đợi sau bài hiện tại (Fisher–Yates), `addToQueue` chèn mọi bài mới vào vị trí ngẫu nhiên trong phần chờ khi shuffle bật. `playbackMode` có trong playback state và snapshot/restore. Khi repeat, `player:ended` đặt lại thời gian về 0 và emit `player:play` cho cả phòng, không đổi bài/chỉ số/hàng đợi; `prepareQueueEnd` không thêm đề xuất trong chế độ này. Đồng hồ nghe, Notes và listening progress vẫn chạy theo cơ chế hiện có; next chủ động và errorSkip vẫn chuyển bài. Restore repeat dùng vị trí modulo độ dài bài, giữ nguyên currentIndex.

---

## 5. Nhóm Player & Phát nhạc (YouTube IFrame API)
 
Phát trực tiếp từ YouTube thông qua YouTube IFrame Player API ở client. Server không trích xuất hay stream audio (giải quyết triệt để lỗi 429 / bot verification / PO token).

### 5.1 Player phía client

**MV (2026-10-05):** `Player.jsx` hiển thị trực tiếp MV trong khung cao 200–240px, thay thumbnail thu nhỏ. Bấm khung hoặc nút phóng to mở MV toàn màn hình; `VideoPanel.jsx` giữ bộ điều khiển MV cũ: play/pause, next, seek theo quyền host, âm lượng, Escape/thu nhỏ và tự ẩn controls. Đã bỏ nút lyric, `LyricsPanel.jsx`, API `/api/youtube/lyrics` và `utils/lyrics.js` theo yêu cầu.

`VideoPanel` đăng ký vị trí MV qua `showVideoAt` của `useYouTubePlayer`, truyền qua RoomPage/Player. Hook đặt persistent iframe lên vị trí khung đang hiển thị bằng CSS fixed, theo dõi kích thước/vị trí bằng requestAnimationFrame khi có target; không reparent/reload iframe hoặc tạo nguồn âm thanh thứ hai. Hỗ trợ desktop/mobile; ẩn lại khi đổi tab hoặc thu nhỏ phòng. CC bật mặc định qua `cc_load_policy=1`, ưu tiên tiếng Việt qua `cc_lang_pref=vi`, `hl=vi`; chỉ có phụ đề nếu video hỗ trợ, không trích xuất transcript về backend.

**MV khi đa tác vụ (2026-10-06):** hook theo dõi `visibilitychange` và window focus/blur qua `document.hasFocus()`. Khi trang bị ẩn hoặc mất focus, cleanup vòng requestAnimationFrame và trả iframe về style ẩn nhỏ ban đầu; trở lại khôi phục vị trí MV cùng iframe đang phát. RoomPage không cập nhật React state tiến độ/thời lượng ở nền, chỉ cập nhật MediaSession mỗi giây (phía trước mỗi 500ms). Không pause/destroy/reload player; âm thanh, đồng bộ phòng, Notes và lịch sử nghe tiếp tục. Đây là giảm xử lý giao diện, không phải tách audio-only hay bảo đảm giải phóng bộ nhớ decoder YouTube. APK giữ WebView visible nên sử dụng cả tín hiệu focus/blur, không chỉ visibilitychange.

**Video chặn nhúng:** mã YouTube 101/150 không sửa được quyền từ ứng dụng. Hook hiển thị lý do, Player có link mở video trên YouTube. Handler chỉ xử lý một `player:errorSkip` cho cùng đối tượng bài để lỗi lặp không tăng bộ đếm autoplay nhiều lần. `room.blockedVideoIds` giữ video bị chặn trong phiên phòng và snapshot; `recommendationExclusions` bỏ chúng khỏi đề xuất/fallback, tránh vòng lặp chọn lại. Không chặn người dùng chủ động thêm video vào queue.

| File | Symbol quan trọng |
|---|---|
| `client/src/hooks/useYouTubePlayer.js` | Tạo persistent iframe slot `#yt-player-container` (gắn vào `document.body` với style ẩn, kích thước $200\times 200\text{ px}$, opacity 0.001, z-index -9999 để không bị Chrome throttle); nạp script `https://www.youtube.com/iframe_api`; `loadVideo(id, startSeconds, playing, { preservePosition })`, `play`, `pause`, `seekTo`, `setVolume`, `getCurrentTime`, `getDuration`; tích hợp `history = createListeningProgress` tự động sample mỗi 1 giây để ghi nhận Notes và lịch sử nghe nhạc |
| `client/src/components/Player.jsx`, `VideoPanel.jsx` | UI MV lớn, phóng to/thu nhỏ giữ iframe, seek bar, volume, nút play/pause (mọi người), next + autoplay toggle (host-only) |
| `client/src/pages/RoomPage.jsx` | Trung tâm điều khiển playback: mount `useYouTubePlayer`, đồng bộ các event socket `player:play`, `player:pause`, `player:seek`, `player:songChanged`; host emit `player:clock`, `player:ended`, `player:errorSkip` |

**Flow phát nhạc:**
1. RoomPage chuyển bài hoặc có bài mới → gọi `useYouTubePlayer.loadVideo(id, startSeconds, isPlaying)`.
2. Iframe YouTube ngầm tải và phát video trực tiếp từ CDN YouTube trên trình duyệt client.
3. UI hiển thị chính iframe đang phát trong khung MV; phóng to/thu nhỏ chỉ đổi vị trí iframe, không nạp lại nguồn.
4. Mỗi 1 giây khi đang phát, `useYouTubePlayer` ghi nhận tiến trình nghe vào `createListeningProgress`, định kỳ emit `listening:progress` lên server để cộng Notes và lưu lịch sử nghe nhạc.

---

## 6. Nhóm Notes economy (thưởng Notes khi nghe)

| File | Symbol quan trọng |
|---|---|
| `server/src/utils/listeningTime.js` | `getListeningTime` (đồng hồ **server** tích lũy `listenedMs` theo room), `observeListeningIntervals` (callback → `noteRewards.record`), Maps `songListening` / `artistListening` per room |
| `server/src/utils/noteRewards.js` | `NOTE_INTERVAL_MS = 600000` (**10 phút nghe = 1 Note**), `mergeIntervals` (union — dedup giữa rooms/tabs cùng tài khoản), `createNoteRewards({persist, sample, notify})` → `record` / `flush`, `persistNoteRewards` (FOR UPDATE wallet, bỏ qua `fixed_notes`, batch insert `account_note_rewards` ON CONFLICT DO NOTHING, remainder vào `account_note_progress`, BigInt math) |
| `server/src/index.js` | Wiring: `sample` chạy `getListeningTime` mọi phòng, **flush mỗi 5s**, `notify` → emit `notes:updated` (vào room chứa user + mọi socket của user) |

**Flow:** server clock (room đang play) → intervals → chunk 600s → 1 Note/chunk → flush 5s → transaction DB (advisory lock wallet) → `notes:updated` → client (ProfilePage, MemberProfileCard, useShopData) update số dư.

---

## 7. Nhóm Lịch sử nghe nhạc, BXH nghệ sĩ & tổng kết phiên



### 7.1 Thu thập lịch sử (client → server → DB)

| File | Symbol quan trọng |
|---|---|
| `client/src/listeningProgress.js` | `createListeningProgress` — đếm theo **media-time** (chỉ tính khi media chạy thật, bỏ seek distance + loading; mediaMs ≤ wallMs+1000, ≤30s), emit mỗi 10s qua socket `listening:progress` (videoId, playbackId, listenedMs, duration) |
| `server/src/socket/handler.js` | `listening:progress` → `room.recordHistory` |
| `server/src/utils/musicHistory.js` | `initMusicHistory` (chạy `config/musicHistory.sql`), `savePlayback` (transaction, statement_timeout 5s, idempotent theo playbackId), `createHistoryRecorder` (serialized drain, checkpoints, chống replay, caps pending>100 / progress>500) |
| `server/src/config/musicHistory.sql` | Bảng `music_songs` (video_id PK, raw_title, artist, timestamps), `music_playbacks` (playback_id UUID, video_id, room_session_id, listened_ms — **ẩn danh, không FK user**); view `music_song_stats` đếm bản ghi nghe ≥30 giây. Migration bỏ dữ liệu quiz/track album nhưng giữ lượt theo video nguồn |

### 7.2 BXH nghệ sĩ & tổng kết phiên

| File | Symbol quan trọng |
|---|---|
| `server/src/utils/artistLeaderboard.js` | `saveSession` (ghi `listening_sessions` + `session_artist_listening`, idempotent theo sessionId — **legacy, BXH không còn đọc**), `getLeaderboard` (SELECT `music_playbacks` JOIN `music_songs` GROUP BY artist, top 3, normalize alias/feat) |
| `server/src/utils/artistMetadata.js` | `getArtistMetadata` (scrape watch page, cache 30 phút), `finalizeArtistListening` (gắn metadata vào `room.artistListening`) |
| `server/src/utils/summaryArtists.js` | Heuristic trích artist từ title/author/channelNames (feat parsing, band name) |
| `server/src/utils/sessionSummary.js` | `buildSessionSummary` ({elapsedMs, topArtists, topMembers}) |
| `client/src/components/ListeningTimer.jsx` | Hiển thị đồng hồ nghe của phòng từ snapshot `room:listeningTime` (elapsedMs + running + receivedAt) |
| `client/src/components/SessionSummary.jsx` | Modal tổng kết sau `room:ended` (đọc sessionStorage) |
| `client/src/components/ArtistLeaderboard.jsx` | GET `/api/rooms/leaderboard` + `leaderboard:updated`/`connect` reload; vương miện trên số 1 và dòng bài nhiều lượt nghe nhất; nút "Xóa database" (admin only) |

`GET /api/rooms/leaderboard` vẫn xếp nghệ sĩ theo tổng thời gian nghe, mỗi nghệ sĩ có thêm `topSong: { videoId, title, playCount }`. Bài đứng đầu tính theo số playback đạt ít nhất 30 giây, theo video ID; hòa lượt chọn video ID nhỏ hơn. Tên bài rút gọn từ `music_songs.raw_title`, bỏ nhãn video và credit nghệ sĩ khi nhận diện được; bài có featuring được xét cho từng nghệ sĩ, alias nghệ sĩ được gộp như trước.

**Flow room:end (host bấm Kết thúc):** `finalizeArtistListening` → `buildSessionSummary` → `persistSession` (= `saveSession`) → emit `room:ended` + `socketsLeave` + `deleteRoom` + `rooms:updated` + `leaderboard:updated`. `leaderboard:updated` cũng được schedule coalesced **1 giây** sau mỗi history commit (handler.js).


### 7.3 Reset dữ liệu nghe

| File | Symbol quan trọng |
|---|---|
| `server/src/routes/rooms.js` | `POST /api/rooms/leaderboard/reset` — `authenticateToken` + `requireAdmin` + `createResetHandler()` |
| `server/src/utils/resetLeaderboard.js` | `createResetHandler` (verify bcrypt `DATABASE_RESET_PASSWORD_HASH`, 5 lần/15 phút/IP, busy lock), `resetListeningData` (backup rồi TRUNCATE 4 bảng) |
| `server/src/utils/resetBackup.js` | Gzip snapshot → `~/.ytm-together-backups/database-reset.json.gz` (atomic rename) |

---

## 8. Nhóm Shop & Inventory

| File | Symbol quan trọng |
|---|---|
| `server/src/routes/shop.js` | `GET /api/shop`, `GET /api/shop/inventory`, `POST /api/shop/buy`, `POST /api/shop/use` → `shopAction`; emit `inventory:updated`, `notes:updated`, `account:idUpdated` |
| `server/src/utils/shop.js` | `ITEMS`: `ID_CARD` (30 Notes), `TIMEBOX` (Hộp thời gian, 10 Notes). `shopAction` giữ idempotency qua `requestId`; buy trừ Notes và thêm inventory; use đổi ID hoặc tiêu hao một hộp và lưu một thư riêng trong cùng transaction |
| `client/src/hooks/useShop.js` | `useShopData(path)` (GET + reload khi `inventory:updated`/`notes:updated`/`connect`), `useShopAction` (`perform` — **reuse requestId khi network fail** để retry không bị charge 2 lần; bỏ requestId khi lỗi 4xx) |
| `client/src/pages/ShopPage.jsx` | Mua vật phẩm (dialog số lượng, BigInt total) |
| `client/src/pages/InventoryPage.jsx`, `client/src/components/TimeboxComposer.jsx` | Dùng Thẻ đổi ID hoặc soạn thư Hộp thời gian: tìm/chọn một tài khoản khác bằng ID/tên hiển thị, tiêu đề, nội dung, ký tên và ngày giờ nhận; không có mục hiển thị/gửi tài khoản tương lai |
| `client/src/components/ItemBrowser.jsx`, `IdCardArtwork.jsx` | UI chung shop/inventory + ảnh vật phẩm |

**Bảng DB:** `account_inventory`, `account_shop_actions`, `accounts.notes`/`notes_awarded`.

**Band thứ tư:** The Sans `tcg-im1-b004`/`IM1-B004/100`, Super Rare, cấp 1 cho Ryuk. Catalog shop.js + crop CSS front riêng trong ItemArtwork/index.css; back Band/3D chung, không đổi schema/API contract. Bộ layer/spec `Indie Music TCG/cards/IM1-B004-the-sans/`.

**Band thứ ba:** The Flob `tcg-im1-b003`/`IM1-B003/100`, Super Rare, cấp 1 cho Ryuk theo lượt tiếp tục. Catalog shop.js + crop CSS front riêng trong ItemArtwork/index.css; mặt sau Band/3D chung, không đổi schema/API contract. Nguồn/layer/spec/ZIP `Indie Music TCG/cards/IM1-B003-the-flob/`.

**Catalog Band bổ sung:** Cá Hồi Hoang `tcg-im1-b002`/`IM1-B002/100`, Super Rare; chỉ cấp 1 cho Ryuk. Front PNG riêng trong public/cards, back Band chung. ItemArtwork dùng crop CSS riêng cho front mới, back chung cho hai band; cùng viewer/sort/filter, không schema/API contract mới. Layer/spec tại `Indie Music TCG/cards/IM1-B002-ca-hoi-hoang/`.

**Trình xem thẻ 3D:** `CardViewer` nội bộ `ItemBrowser.jsx` dùng pointer capture cho chuột/touch; cập nhật transform trực tiếp qua ref, không render React mỗi lần kéo. Hai mặt ghép bằng preserve-3d/backface-visibility; kéo ngang xoay/dọc nghiêng; thả kéo tự về góc 180° gần nhất và bỏ độ nghiêng. Không bấm/Enter để lật; phím trái/phải xoay sang mặt khác. Hai mặt cách nhau 4px, có lõi và bốn cạnh. Đổi thẻ reset. `index.css` căn crop The Cassette front/back về cùng vùng 1654:841/bo góc, thêm viền đen mặt sau, áp dụng cả thumbnail; giữ PNG gốc. Không đổi API/DB hay dependency.

**Indie Music TCG:** Demo hiện tắt trên web. Frontend ẩn tab Thẻ bài bằng `MUSIC_TCG_DEMO_ENABLED` trong `ItemBrowser.jsx`. Cấu hình `musicTcgDemo` trong `server/src/index.js` giữ `cards` rỗng ở `/api/shop/inventory` và trả 404 cho `/cards/`. Catalog `MUSIC_CARDS`, quyền sở hữu trong `account_inventory`, PNG ở `client/public/cards/` và nguồn trong `Indie Music TCG/` được giữ để có thể mở lại demo.

**Huy hiệu (2026-09-28):** bốn vật phẩm `badge-cat`, `badge-vinyl`, `badge-whale`, `badge-moon`, tên `Huy hiệu: …`, đồng giá 20 Notes, hiển thị chung Shop. Mua một lần/mẫu, không tiêu hao khi dùng; mỗi tài khoản trang bị một mẫu. `accounts.equipped_badge` lưu lựa chọn (nullable, allowlist); `/shop/use` nhận `{ itemId, equipped }` cho huy hiệu, kiểm tra sở hữu và giữ idempotency theo requestId. Không thay đổi quyền admin/host. Shop trả cờ `owned`, inventory trả `equipped`; account trả `equippedBadge`, profile trả `equipped_badge`. Event `account:badgeUpdated` đồng bộ lựa chọn giữa các tab, hồ sơ, thành viên và chat trong phòng. `client/src/components/BadgeIcon.jsx` vẽ SVG dùng chung cho Shop/Túi đồ và cạnh tên; admin chưa trang bị vẫn hiện vương miện cũ, vương miện host trong phòng giữ riêng. Giao diện thẻ hồ sơ `MemberProfileCard.jsx` đặt phần tên dưới mép ảnh bìa tối thiểu 20px.

**Bổ sung 2026-09-30:** `badge-jellyfish` (Sứa), cùng giá 20 Notes/quy tắc sở hữu. SVG đúng hai màu cho nét chính/phụ. Cáo và Sao băng đã gỡ theo yêu cầu: bỏ khỏi catalog/SVG, xóa inventory của hai mẫu và tháo khỏi tài khoản đang trang bị; giữ lịch sử giao dịch. `utils/accounts.js` cập nhật constraint `accounts_equipped_badge_check` còn năm mẫu.

**Bổ sung 2026-10-01:** `badge-lily` (Hoa Ly), 20 Notes, cùng cơ chế mua/trang bị. Thiết kế mới theo yêu cầu: cánh hoa mảng đặc màu kem, thân/lá và nhụy xanh; chỉ hai màu, giảm nét nhỏ để rõ ở kích thước chat. `BadgeIcon.jsx` vẽ SVG, `utils/shop.js` thêm catalog, constraint `accounts_equipped_badge_check` cho phép sáu mẫu.

**Hộp thời gian:** `timebox_letters` lưu sender_id, recipient_id (UUID tài khoản, không đổi theo public ID), danh tính người viết, chữ ký, tiêu đề, nội dung, created_at và deliver_at. Server và constraint DB yêu cầu thời điểm nhận cách lúc cất thư ít nhất 336 giờ (14 ngày), không giới hạn tối đa trong sản phẩm. Không gửi cho bản thân; mỗi thư tiêu hao một hộp sau khi lưu thành công. Retry cùng requestId trả lại kết quả cũ. `GET /api/shop/recipients?q=` tìm tối đa 20 người bằng ID/tên hiển thị. Ảnh shop/túi đồ: `client/src/assets/images/items/timebox.png`.

### 8.2 Nhóm Hòm thư & Thông báo hệ thống


| File | Symbol quan trọng |
|---|---|
| `server/src/routes/announcements.js` | `GET /api/announcements` (lấy danh sách thông báo hệ thống, lọc theo `include_future_users` và ngày tạo tài khoản, bao gồm `category`), `POST /api/announcements` (admin gửi thông báo mới kèm `category` 'update'/'general' và cờ `include_future_users`, emit `announcement:new`), `DELETE /api/announcements/:id` (admin xóa thông báo, emit `announcement:deleted`) |
| `client/src/components/MailboxModal.jsx` | Cửa sổ Hòm thư lớn (modal 2 cột): cột trái có 3 tab chuyển đổi (Tất cả, Cập nhật, Thông báo), danh sách thư gắn tag phân loại, nút Xóa khi hover/giữ, cột phải hiển thị tựa đề, render link trực tiếp, nội dung và phần Ký tên cố định ở đáy |
| `client/src/components/SiteHeader.jsx` | Icon Hòm thư cạnh lời chào người dùng, hiển thị chấm đỏ khi có thư chưa đọc |
| `client/src/pages/AdminPage.jsx` | Khung soạn thảo và gửi thư thông báo toàn hệ thống dành cho Admin, có chọn mục hiển thị (Thông báo / Cập nhật) và checkbox "Gửi cho cả những tài khoản đăng ký sau" |

**Bảng DB:** `system_announcements` (id, title, content, sender, category, include_future_users, created_at).


**Thư hẹn giờ:** `GET /api/announcements` gộp thông báo chung với `timebox_letters` của đúng tài khoản nhận khi `deliver_at <= now()`, trả `category=timebox`, ID có tiền tố `timebox:`, ngày viết và ngày nhận. Kể cả admin không đọc được thư riêng của người khác. Không phát nội dung thư riêng qua broadcast. Hòm thư/header kiểm tra lại mỗi 30 giây khi trang hiện, khi reconnect và khi trở lại tab; thư tới hạn vẫn được nhận sau khi server restart hoặc người nhận offline. Trạng thái đã đọc/ẩn thư được lưu theo tài khoản trên thiết bị. Hòm thư hiển thị danh tính người viết bên cạnh chữ ký tự nhập; thư đã cất chưa hỗ trợ sửa/thu hồi.

### 8.3 Lớp chặn truy cập trên điện thoại (Mobile Guard) & Cập nhật In-App APK

| File | Symbol quan trọng |
|---|---|
| `client/src/components/MobileBlocker.jsx` | `isMobileDevice` (kiểm tra `navigator.userAgent`), màn hình chặn truy cập trên mobile browser kèm nút tải trực tiếp file APK Android |
| `server/src/routes/appVersion.js` | `GET /api/app/version` (versionCode, versionName, apkUrl, changelog); `GET /api/app/download` gửi APK cùng origin, có Content-Length và không cache. File `YTM-Together.apk` nằm ở gốc repo; production đặt ở thư mục cha của app server |
| `client/android/app/src/main/java/com/ytmtogether/app/AppUpdatePlugin.java` | Native Capacitor Plugin: `getAppInfo` (đọc versionCode), `downloadAndInstall` (tải APK ngầm, báo % tiến trình qua listener và mở Intent FileProvider cài đặt) |
| `client/src/components/AppUpdateChecker.jsx` | Tự động kiểm tra bản cập nhật khi chạy trên Native App (`Capacitor.isNativePlatform()`), tải qua `/api/app/download`; hiện link tải GitHub trực tiếp nếu 25 giây không có tiến độ hoặc có lỗi |
| `client/src/App.jsx` | Tích hợp lớp kiểm tra ở root component, bảo lưu 100% mã nguồn các trang và route hiện có |

### 8.4 Điều khiển nhạc Android (MediaSession)

- `client/android/app/src/main/java/com/ytmtogether/app/MusicControlsPlugin.java`: cầu nối Capacitor `MusicControls`, đăng ký trong `MainActivity`; `update` gửi tên bài, tác giả, trạng thái, vị trí/thời lượng và quyền chủ phòng sang `MusicService`; `stop` dừng service; event `control` trả thao tác Android về web.
- `MusicService.java`: tạo Android `MediaSession`, `PlaybackState` và thông báo `Notification.MediaStyle` gắn session token. Phát/tạm dừng cho mọi thành viên; chuyển bài/tua chỉ cho chủ phòng. Service bắt đầu khi có bài trong phòng, dừng khi rời/kết thúc phòng hoặc bridge bị hủy; không tự khởi động lại với trạng thái phát giả khi process bị đóng.
- `MainActivity.PlaybackWebView`: thay WebView trước khi tạo Capacitor bridge; giữ trạng thái window-visible của Chromium trong lúc phiên nghe còn hoạt động để iframe không bị ẩn chỉ vì Activity xuống nền. Plugin bật chế độ này khi cập nhật media, tắt khi dừng phiên; ngoài phiên nghe, WebView nhận lại visibility thật. Đây là phần sửa native, cần APK mới.
- `useYouTubePlayer.isActuallyPlaying` cung cấp trạng thái player thật cho `RoomPage`; payload native tách ý định phát (`playing`) khỏi `buffering`. `MusicService` chuyển sang BUFFERING với tốc độ 0 khi player báo chờ, vị trí không tiến thêm trong 3 giây, hoặc quá 3,5 giây không nhận cập nhật. Không để thanh media tự chạy vô hạn dựa vào một trạng thái PLAYING cũ; watchdog được dọn khi dừng service.
- `client/src/pages/RoomPage.jsx`: gửi trạng thái khi thay đổi và cập nhật vị trí mỗi giây; nhận `control` và gọi cùng handlers/socket events với nút trong phòng. Web và APK cũ chưa có plugin vẫn dùng Web Media Session; APK có plugin dùng điều khiển native.
- Âm thanh vẫn do YouTube IFrame phát trong WebView; MediaSession là lớp điều khiển hệ thống, không phải quay lại pipeline yt-dlp/HTML audio trong tài liệu `NATIVE_AUDIO.md` cũ. Cần kiểm thử thanh thông báo, màn hình khóa và phát nền trên thiết bị thật khi phát hành APK.

---

### 8.5 Playlist (mặc định Favourite Song)

- `client/src/pages/FavouriteSongsPage.jsx`: route `/favourites` trong `App.jsx`, mục Playlist ngay dưới Túi đồ trong `SiteHeader.jsx`. Mỗi tài khoản chỉ có một playlist, mặc định tên Favourite Song. Ảnh bìa mặc định từ bài mới lưu, header xanh dương, số bài/thời lượng, bảng tên/nghệ sĩ/ngày thêm/thời lượng. Hover ảnh bìa, tên, ảnh nền hiện bút chỉnh sửa từng phần; ảnh dùng `ProfileImagePicker` để thu nhỏ WebP trước khi lưu. Mỗi hàng chỉ có nút bỏ khỏi playlist; thêm vào hàng đợi chuyển sang tab Playlist trong phòng. Không rời phòng khi chuyển sang trang Playlist.
- `Queue.jsx`: vuốt trái xóa hàng đợi, vuốt phải lưu Favourite Song bằng POST `/api/favourites` (`roomId`, `videoId`), không xóa bài vừa lưu. Icon thùng rác/tim tương ứng, cùng ngưỡng vuốt và 5 mức màu trung gian trước màu đậm. Phím F lưu bài đang focus; Delete và Alt+mũi tên giữ hành vi cũ. Thông báo thành công/trùng/lỗi nằm trong khung hàng đợi.
- `server/src/routes/favourites.js`: GET danh sách riêng kèm metadata playlist; PATCH `/playlist` sửa một field `title` (1–100 ký tự), `cover_url` hoặc `background_url` (WebP data-URI/HTTPS, validate như ảnh hồ sơ). POST có `roomId` chỉ cho thành viên phòng, lấy metadata từ queue; POST không có `roomId` lưu kết quả tìm kiếm với videoId/title/author/duration đã validate, thumbnail luôn tạo từ ID YouTube. DELETE `/:videoId` chỉ xóa bản ghi của tài khoản hiện tại. Dùng auth/CSRF chung. Event `favourites:updated` chỉ gửi các socket của chính tài khoản để đồng bộ tab, không broadcast danh sách.
- `utils/accounts.js` tạo `account_playlists`: `account_id` PK/FK đảm bảo một playlist mỗi tài khoản, title, cover_url, background_url. `account_favourite_songs`: `(account_id, video_id)` PK, title, author, thumbnail_url (YouTube), duration_seconds, added_at. FK tài khoản; trùng video dùng ON CONFLICT DO NOTHING nên retry không thêm dòng/đổi ngày lưu. Playlist và bài yêu thích tồn tại sau khi phòng kết thúc hoặc server restart, không liên quan Notes/Shop. Chưa có nhiều playlist, album metadata hoặc chia sẻ playlist.
- Tìm kiếm rộng nằm dưới header, dropdown che nội dung dưới mà không bị container cắt. Icon Radio cạnh ô tìm kiếm có tooltip “Bắt đầu một phòng với Playlist này”, emit `room:create` với `fromPlaylist: true`; server đọc playlist của chính tài khoản, tạo phòng công khai mang tên playlist, nạp bài theo thứ tự đang hiển thị và bắt đầu bài đầu tiên. Playlist rỗng hoặc hơn giới hạn hàng đợi 200 bài bị từ chối trước khi rời phòng hiện tại; khóa tạo phòng trong khi đọc DB. Ảnh nền header luôn có gradient tối dần, kết thúc cùng màu nền nội dung phía dưới.
- `client/src/components/RoomPlaylist.jsx`: danh sách playlist cá nhân trong phòng, dùng GET `/api/favourites`, cập nhật qua `favourites:updated`/reconnect/visibility. Desktop mở panel bên phải cùng kích thước/giao diện MemberList qua icon giữa Thành viên và tùy chọn phòng; mobile có tab thứ tư Playlist sau Phát nhạc/Hàng đợi/Thành viên. Nút + từng bài emit `queue:add` có timeout/callback, giữ kiểm tra quyền thêm nhạc chung. Panel chỉ tải khi mở; mở Playlist/Thành viên desktop đóng panel còn lại. POST `/api/favourites` trả `playlistTitle` từ DB để Queue thông báo tên playlist hiện tại sau khi vuốt phải, kể cả tên đã đổi.
- Header panel dùng `tên playlist (X)`, có icon `ListPlus` cạnh nút đóng (mobile cũng có), tooltip/aria-label “Thêm toàn bộ vào hàng đợi”. Emit `queue:addPlaylist`; server đọc danh sách riêng của tài khoản, recheck phòng/quyền sau khi đọc DB, kiểm tra đủ sức chứa trước khi nạp toàn bộ theo thứ tự playlist hoặc vị trí ngẫu nhiên nếu shuffle bật. Không thêm một phần khi vượt giới hạn 200 bài; phòng chưa có bài bắt đầu phát bài đầu tiên.

## 9. Hạ tầng chung, DB & vận hành

### 9.1 Entry & wiring

`server/src/index.js`: tạo Express + Socket.IO (`allowedSocketRequest`); CSP + security headers (HSTS production); mount `/api/auth`, `/api/rooms`, `/api/youtube`, `/api/guest`, `/api/admin`, `/api/shop`, `/api/announcements`, `/api/app`; `/api/health` kiểm tra tiến trình, API không tồn tại trả JSON 404; serve `../public` static + SPA fallback. Host cũ `r1u205.alwaysdata.net` bị chặn trước API/static: HTTP 410 kèm trang chuyển địa chỉ hoặc JSON `{error,url}` cho `/api`; `allowedSocketRequest` từ chối Host cũ. Địa chỉ hoạt động là `https://musictogether.alwaysdata.net`. `start()` → `initDB()` (fail → exit 1) → khôi phục snapshot phòng, wiring noteRewards (mục 6) → `server.listen`.

`server/src/config/db.js`: pg Pool (connectionTimeoutMillis 10000, ssl rejectUnauthorized), `initDB` → `initAccounts` (accounts.js) + listening tables + `initMusicHistory`.

### 9.2 Tests

- Runner: `node:test` built-in; **không có script `npm test`**. Chạy file liên quan, ví dụ `node --test src/routes/admin.test.js` từ `server/`, `node --test src/roomConnection.test.js` từ `client/`. Không mặc định chạy toàn bộ suite.
- File test nằm cạnh module được test. Test cần DB (`accounts.test.js`, `shop.test.js`, `noteRewards.db.test.js`) tự skip khi thiếu `TEST_DATABASE_URL`.
- `socket/autoplay.test.js`, `socket/chatNavigation.test.js` test setupSocket bằng socket.io-client nhưng stub auth bằng JWT. Kiểm thử cookie/auth thực nằm ở `routes/accounts.test.js`; không coi stub JWT là contract production.
- DB test bị skip chưa chứng minh route/migration đúng; chạy bằng schema test cô lập khi cần. Browser test dùng build/component và fixture hiện tại; helper `.deploy-local/` cần kiểm tra lại trước khi tái sử dụng (xem `WORKING_GUIDELINES.md` mục 5).

### 9.3 Build & deploy


- `client/` `npm run build` → **`client/dist/`**; copy nội dung vào `server/public/` khi serve production local. Lệnh tùy chọn xuất trực tiếp: `npm run build -- --outDir ../server/public`. Capacitor `webDir` vẫn trỏ `../server/public`, còn APK hiện dùng `server.url` trên alwaysdata.
- Deploy, backup theo phạm vi user cho phép, restart API và xác nhận process mới: **`AGENTS.md`** là nguồn quy trình. Frontend-only không cần restart; backend cần PID mới + `Server running`, health/site và feature check. Không dùng rollback native audio cũ cho IFrame hiện tại.

---

## 10. Cảnh báo kiến trúc (legacy / dead code / điểm chưa chắc chắn)

CHỈ cảnh báo những chỗ thật sự cần biết TRƯỚC khi sửa — không phải danh sách bug.

1. **Dead code client — ĐÃ DỌN ngày 2026-09-23** (đã xác minh grep không import ở đâu trước khi xóa):
   - Đã xóa: `client/src/pages/LoginPage.jsx`, `client/src/pages/RegisterPage.jsx` (thay bằng `GuestPage.jsx`), block `ProtectedRoute` trong `App.jsx`, `server/scripts/__pycache__/`. **`useYouTubePlayer.js` hiện là hook đang dùng**, không phải dead code.
2. **`server/src/routes/guest.js` (~dòng 56):** nhánh `finally` chạy `ROLLBACK` sau khi nhánh display_name đã `COMMIT` — vô hại (no-op trên transaction đã kết thúc) nhưng dễ gây hiểu nhầm khi đọc.
3. **Game đoán bài chưa implement:** dữ liệu chuẩn bị cho game đã bỏ theo yêu cầu ngày 2026-09-28; game sau này dùng bộ dữ liệu người dùng cung cấp riêng. Lịch sử hiện tại phục vụ thống kê nghe và BXH nghệ sĩ (`MUSIC_HISTORY.md`).
4. **`listening_sessions` + `session_artist_listening` là legacy:** hàm `saveSession` (`utils/artistLeaderboard.js`) KHÔNG còn được gọi trong production (chỉ test gọi) — bảng chỉ còn được CREATE ở `config/db.js` và đọc khi backup/reset BXH. Cẩn trọng: dọn hẳn đòi hỏi sửa schema + `resetLeaderboard.js` + `resetBackup.test.js`.
5. **Single-process giả định:** rooms ở RAM, snapshot qua `roomPersistence.js` và khôi phục lúc startup; client reconnect sau restart. Không chạy nhiều instance cùng snapshot. `audioCache`/PO-token không thuộc pipeline IFrame hiện tại.
6. **Scraping YouTube không chính thức (không API key):** mọi đường search/recommendation/metadata phụ thuộc cấu trúc trang YouTube — dễ break khi YouTube thay đổi (NATIVE_AUDIO.md mục rollback).
7. **Một số test socket cũ dùng JWT handshake** (`socket/autoplay.test.js` truyền `auth.token`) — viết trước thời cookie session; giữ nguyên khi chạy, đừng lấy đó làm mẫu cho code mới.
8. **Bảng account cũ từ thời JWT được giữ làm archive** (SECURITY_REVIEW.md) — không reuse cho registration mới.
