# Thống kê lượt nghe bài hát

Dữ liệu nghe dùng để đếm lượt theo YouTube video ID và duy trì bảng xếp hạng nghệ sĩ hiện có. Không dùng lịch sử này làm ngân hàng câu hỏi đoán nhạc. Nếu triển khai game sau này, người dùng sẽ cung cấp bộ dữ liệu riêng.

## Dữ liệu giữ lại

- `music_songs`: `video_id`, `raw_title`, `artist`, `created_at`, `updated_at`.
- `music_playbacks`: mã lần phát ẩn danh, video ID, phiên phòng, thời gian nghe thực tế và thời điểm ghi nhận. Không lưu tài khoản người nghe.
- `music_song_stats`: số lượt nghe hợp lệ, tổng thời gian nghe và lần nghe gần nhất theo video ID.

Một bản ghi nghe đạt 30 giây được tính một lượt. Các cập nhật cùng playback ID không tăng thêm lượt; hai thiết bị có playback ID riêng đóng góp độc lập. Thời gian tải, tạm dừng và khoảng tua không được tính. F5 tạo player mới có thể tạo playback ID mới; đây không phải bộ đếm một lượt chung cho cả phòng.

Giữ `listened_ms` để kiểm tra ngưỡng 30 giây, chống đếm trùng và tính bảng xếp hạng nghệ sĩ. Các video khác ID vẫn được thống kê riêng dù cùng tên bài. Video album được đếm ở cấp video nguồn, không suy diễn số lượt của từng track.

## Lịch sử cá nhân

`account_music_playbacks` giữ lượt nghe đủ điều kiện theo tài khoản và lần phát trong phòng. Ngưỡng là 30 giây, hoặc 80% đối với bài có thời lượng dưới 30 giây. Các tab của cùng tài khoản ghi vào cùng một lượt phát, giữ thời lượng lớn nhất đã ghi nhận. Bảng lưu thêm tên bài, nghệ sĩ và thời lượng để backend có thể đưa video từng nghe vào kết quả tìm kiếm. Dữ liệu bắt đầu từ lúc triển khai và chỉ được đọc ở backend. Reset bảng xếp hạng xử lý lịch sử chung, còn lịch sử cá nhân lưu riêng.

## Dữ liệu cho Wrapped 2027

`account_listening_intervals` lưu khoảng nghe theo tài khoản, phiên phòng, lần phát và video. Server lấy phần tăng từ các báo cáo `listening:progress` liên tiếp, kể cả lượt nghe chưa đủ ngưỡng xếp hạng. Khoảng nghe được ước lượng theo cửa sổ giữa hai báo cáo. PostgreSQL gộp các khoảng trùng trong mỗi khối 15 phút để một lần ghi lại hoặc hai tab báo cùng lúc không cộng trùng khoảng đó.

Khi tạo Wrapped, hợp các khoảng của một tài khoản để tính tổng phút và giờ nghe nhiều nhất. Giao khoảng của hai người trong cùng phòng và cùng lần phát để tính người nghe cùng lâu nhất và bài nghe chung lâu nhất. Cắt thống kê từ 00:00 ngày `2027-01-01` đến trước 00:00 ngày `2028-01-01` theo `Asia/Ho_Chi_Minh`. Top 5 bài dùng lượt đủ ngưỡng từ `account_music_playbacks`. Top 5 nghệ sĩ dùng tổng thời gian nghe. Khoảng nghe trước khi triển khai không thể dựng lại, và dữ liệu này chỉ ở backend.

Phần cuối gồm 12 trang, lướt qua lại từ tháng 1 đến tháng 12. Mỗi trang hiển thị tên bài, nghệ sĩ và tổng thời gian nghe trong tháng của bài đứng đầu theo thời gian nghe. Tháng trống vẫn có trang riêng. Sau khi bật âm thanh, lúc đổi trang thì dừng đoạn đang phát và phát điệp khúc của tháng vừa mở. Mốc bắt đầu và kết thúc điệp khúc cần được xác nhận và lưu theo YouTube video ID vì mỗi bản thu có thể dùng mốc khác nhau. Khi thiếu mốc, vẫn hiển thị thống kê và có thể cho người dùng bấm nghe bài từ đầu.

## Bỏ dữ liệu chuẩn bị cho game (2026-09-28)

Theo yêu cầu người dùng, bỏ views `music_quiz_candidates`, `music_catalog`; bỏ các cột `song_title`, `title_source`, `album_tracks`, `duration_seconds`, `thumbnail_url` trong lịch sử nhạc. Bỏ helper tạo track album và hàm nhập metadata cho đáp án. Thời lượng/ảnh hiển thị player vẫn lấy từ dữ liệu bài trong phòng, không phụ thuộc các cột đã bỏ.

Migration trong `config/musicHistory.sql` giữ nguyên video nguồn và bản ghi nghe, chạy lại được. Trước khi triển khai phải sao lưu metadata cũ và đối chiếu lượt nghe từng video trong cùng transaction. Dữ liệu track album và lượt được ghi nhận thủ công cho game bị bỏ; lượt phát thực của video nguồn được giữ.

## Reset

### Điều chỉnh Từ Vực Thẳm Đến Rìa Ánh Sáng + thêm lượt Đồng Hồ Cát (2026-10-17)

User chốt +2 lượt cho 8 bài rồi xóa lượt album `WKVJAMarzCc`; đồng thời +1 lượt cho 6 bài đợt Đồng Hồ Cát trước. Đã thêm 16 playback từ 4.648.295 ms album, xóa 8 playback album (4 lượt đạt 30 giây); tổng các bài Treo/Soạn/Chuyến xe trung chuyển/Intermission: Rượu vang/November/Playlist/Đừng đi/Cơn mưa rào năm ấy lần lượt 22/14/3/2/12/2/14/8. Hai bài chưa có metadata được thêm theo kết quả tìm kiếm video chính thức: `OA-PMZMVd-s`, `E5kfpSIOkiU`. Sáu bài Đồng Hồ Cát tăng thêm 1: tổng Trôi/Nhà phê bình/March/1999/Đồng hồ cát/Dừng chân là 7/8/13/7/11/6; chia lại chính thời gian 3 bản ghi thủ công trước thành 4, không tăng thời gian. Giữ nguyên playback thật; tổng thời gian nghệ sĩ giữ nguyên. Đây là lượt phân bổ thủ công, không chứng minh phát thực tế từng track. Không schema/Notes/source/build/restart. Backup duy nhất local/host release-latest.tar.gz chứa cassette-light-hourglass-before.json (metadata/playback 15 video liên quan trước sửa, danh sách metadata chưa tồn tại), thay backup trước. Helper .deploy-local/allocate-cassette-light.cjs, UUID riêng ngăn chạy lại.

### Điều chỉnh thủ công Đồng Hồ Cát (2026-10-17)

Theo yêu cầu user: xóa 10 lượt album nguồn `BrA049xZJHU`, cộng thêm đúng 3 lượt cho mỗi bài Trôi (`F4f4Hjm-DWg`), Nhà phê bình (`fujMRLpsBj0`), March (`sbmlvnbt9aE`), 1999 (`A4BvJed4Zb4`), Đồng hồ cát (`WuR7S4RetvI`), Dừng chân (`pT9BibDb4gQ`). Giữ lượt nghe riêng cũ: tổng sau điều chỉnh lần lượt 6/7/12/6/10/5. Chia đều 5.667.118 ms của album vào 18 bản ghi điều chỉnh để giữ tổng thời gian nghệ sĩ; đây là phân bổ thủ công, không chứng minh từng bài đã phát thực tế. UUID xác định theo tác vụ, session riêng cho điều chỉnh; giữ mốc thời gian đầu/cuối nguồn. Xóa bản ghi playback album, giữ metadata video; lượt nghe album mới sau này vẫn được ghi bình thường. Không đổi cách ghi nhận tự động/schema/Notes. Transaction đối chiếu số lượt và tổng ms trước commit. Backup duy nhất local/host `release-latest.tar.gz` chứa `cassette-hourglass-before.json` gồm 7 metadata và playback trước sửa; thay backup task trước. Helper riêng `.deploy-local/allocate-cassette-hourglass.cjs`, không chạy lại để cộng lần nữa.

Nút **Xóa database** vẫn yêu cầu mật khẩu, sao lưu rồi xóa dữ liệu nghe và các bảng tổng kết phiên cũ trong một transaction. Không xóa tài khoản/cấu hình. Phòng đang hoạt động có thể tiếp tục ghi dữ liệu sau reset.
