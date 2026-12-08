# SpeakUp trên Cloudflare – luyện nói, chấm điểm và tự bổ sung bài

Bản này chạy hoàn toàn trên Cloudflare: không cần máy chủ riêng, không cần bật máy tính ở trường. Học sinh mở một địa chỉ web (HTTPS nên micro dùng được trên điện thoại và laptop).

## Có gì trong bản này

| Chức năng | Cách hoạt động |
|---|---|
| Website học sinh | Thư mục `public/` (HTML, CSS, JS) do Cloudflare phục vụ |
| Ngân hàng bài | CSDL **D1**. Lần chạy đầu tự nạp 17 bài mẫu đã duyệt |
| Coach AI + chấm điểm | **Workers AI** (không cần API key) |
| Chấm điểm | AI chấm 4 tiêu chí (trôi chảy, từ vựng, ngữ pháp, nội dung) + điểm phát âm đo từ phần "nhắc lại". Có rào chắn theo độ dài và tốc độ nói. Nếu AI lỗi thì chuyển sang chấm cơ bản (tối đa 7/10) |
| Lưu kết quả | Bảng `attempts` trong D1: tên/biệt danh, mã lớp, điểm, nội dung chữ (không lưu âm thanh) |
| Tự bổ sung bài | **Cron Trigger** chạy mỗi 3 giờ: chọn tổ hợp (lớp, trình độ, chủ đề, dạng bài) đang ít bài nhất, nhờ AI viết, tự kiểm tra rồi lưu |
| Trang giáo viên | `/admin.html`: xem điểm theo lớp, duyệt hoặc ẩn bài AI, tạo bài ngay, xuất CSV mở bằng Excel |
| Bảo vệ hạn mức | Mã lớp (tùy chọn) và giới hạn lượt hỏi AI mỗi học sinh mỗi ngày |

## Cấu trúc thư mục

```
speakup-cloudflare/
├── wrangler.jsonc        Cấu hình Cloudflare (tên, D1, AI, cron, biến)
├── package.json          Cài công cụ wrangler
├── public/               Giao diện: index.html, app.js, style.css, admin.html, admin.js
├── src/
│   ├── index.js          Các API (chat, chấm điểm, tiến bộ, giáo viên) + cron
│   ├── gen.js            Tự sinh bài, kiểm tra chất lượng
│   ├── grade.js          Chấm điểm + rào chắn + chấm cơ bản dự phòng
│   ├── prompts.js        Prompt của Coach và giám khảo (sửa được)
│   ├── ai.js, db.js, schema.js, util.js
│   └── seed.js           17 bài mẫu
├── data/seed_bank.json   Bài mẫu để giáo viên chỉnh sửa
├── tools/build_seed.py   Tạo lại seed.js từ data/seed_bank.json
├── schema.sql            Cấu trúc bảng (tham khảo)
└── .dev.vars.example     Mẫu mã giáo viên khi chạy thử trên máy
```

---
## PHẦN 1. CHUẨN BỊ (làm một lần)

1. **Tài khoản Cloudflare** miễn phí: https://dash.cloudflare.com/sign-up
2. **Node.js** (bản LTS): https://nodejs.org . Cài xong mở CMD/Terminal và kiểm tra `node --version`.
3. Giải nén `speakup-cloudflare.zip`, mở CMD/Terminal **trong thư mục đó** (Windows: vào thư mục, gõ `cmd` vào thanh địa chỉ rồi Enter).

## PHẦN 2. TRIỂN KHAI (khoảng 10 phút)

**Bước 1. Cài công cụ**
```
npm install
```

**Bước 2. Đăng nhập Cloudflare** (trình duyệt sẽ mở, bấm Allow)
```
npx wrangler login
```

**Bước 3. Tạo cơ sở dữ liệu D1**
```
npx wrangler d1 create speakup-db
```
Lệnh in ra một đoạn có dòng `database_id`. Nếu nó hỏi "Would you like Wrangler to add it on your behalf?", hãy chọn **No** (để tránh tạo cấu hình trùng). Sau đó mở file `wrangler.jsonc`, thay chữ `REPLACE_WITH_YOUR_D1_DATABASE_ID` bằng `database_id` vừa nhận. Giữ nguyên `"binding": "DB"`.

**Bước 4. Đặt mã giáo viên** (mật khẩu vào trang giáo viên)
```
npx wrangler secret put ADMIN_TOKEN
```
Nhập một chuỗi dài, khó đoán, rồi Enter. Nếu hỏi tạo Worker mới thì chọn Yes. Ghi nhớ chuỗi này.

**Bước 5. Chỉnh cấu hình (tùy chọn)** trong phần `vars` của `wrangler.jsonc`:
- `CLASS_CODES`: ví dụ `"10A1,10A2,11B"`. Chỉ học sinh nhập đúng mã lớp mới dùng được AI. **Nên đặt** để tránh người lạ dùng hết hạn mức AI.
- `DAILY_STUDENT_LIMIT`: số lượt hỏi AI mỗi học sinh mỗi ngày (mặc định 40).
- `AUTO_PUBLISH`: `"true"` = bài AI tạo hiện ngay cho học sinh kèm nhãn "chưa duyệt"; `"false"` = chờ giáo viên duyệt.
- `TARGET_PER_COMBO`: mỗi tổ hợp có đủ bao nhiêu bài thì ngừng tự sinh (mặc định 6).

**Bước 6. Triển khai**
```
npx wrangler deploy
```
Cuối lệnh sẽ in địa chỉ dạng `https://speakup.<tên-của-bạn>.workers.dev`. Mở địa chỉ đó: đây là website của bạn. Lần truy cập đầu tiên hệ thống tự tạo bảng và nạp 17 bài mẫu.

Trang giáo viên: thêm `/admin.html` sau địa chỉ, nhập mã ở Bước 4.

## PHẦN 3. CÁCH DÙNG

**Học sinh:** nhập tên/biệt danh (và mã lớp nếu giáo viên cấp) → chọn lớp, chủ đề, dạng bài → "Câu hỏi mới" → bấm 🎤 nói (Chrome/Edge) hoặc gõ → **Chấm điểm & nhận xét**. Có thể luyện "nghe rồi nhắc lại" để có điểm phát âm, hoặc hội thoại với Coach. Mục "Tiến bộ của tôi" hiện lịch sử.

**Giáo viên (`/admin.html`):**
- *Tổng quan*: số bài, điểm trung bình theo lớp, nhật ký tự sinh bài.
- *Duyệt bài AI*: kiểm tra câu hỏi, bài mẫu, phiên âm IPA; bấm Duyệt hoặc Ẩn.
- *Bài chấm của học sinh*: lọc theo lớp hoặc tên, xem lời nói và nhận xét; "Xuất CSV" để mở bằng Excel.
- *Tạo bài ngay*: nhờ AI viết thêm bài cho tổ hợp bạn chọn.

## PHẦN 4. TỰ ĐỘNG BỔ SUNG NỘI DUNG HOẠT ĐỘNG THẾ NÀO

Cron Trigger (cấu hình `triggers.crons` trong `wrangler.jsonc`, mặc định `0 */3 * * *`, giờ UTC) gọi Worker mỗi 3 giờ. Mỗi lần:
1. Đếm số bài của từng tổ hợp, chọn tổ hợp ít bài nhất.
2. Dừng nếu mọi tổ hợp đã đủ `TARGET_PER_COMBO` (không tốn hạn mức AI).
3. Nhờ AI viết `GEN_PER_RUN` bài (mặc định 2) theo JSON schema.
4. Tự kiểm tra: độ dài bài mẫu theo trình độ, có từ vựng và IPA, không trùng câu hỏi, không có từ nhạy cảm.
5. Bài đạt thì lưu vào D1 (hiện hoặc chờ duyệt tùy `AUTO_PUBLISH`), bài không đạt bị loại và ghi vào nhật ký.

Muốn nhiều bài hơn: tăng `TARGET_PER_COMBO` rồi `npx wrangler deploy` lại. Muốn đổi tần suất: sửa biểu thức cron.

## PHẦN 5. HẠN MỨC MIỄN PHÍ VÀ CHI PHÍ

- Workers AI cho **10.000 Neurons mỗi ngày miễn phí**; muốn nhiều hơn cần gói Workers Paid. Mỗi lần chat, chấm điểm hay sinh bài đều tiêu hao Neurons; xem mức dùng thực tế ở mục Workers AI trong dashboard Cloudflare.
- Khi hết hạn mức, Coach báo lỗi, chấm điểm tự chuyển sang chấm cơ bản, và tự sinh bài tạm dừng; ngày hôm sau dùng lại bình thường.
- Cách tiết kiệm: đặt `CLASS_CODES`, giảm `DAILY_STUDENT_LIMIT`, giảm `GEN_PER_RUN`/`TARGET_PER_COMBO`.
- Model mặc định `@cf/meta/llama-3.1-8b-instruct` nhẹ và hỗ trợ JSON mode. Muốn chấm chính xác hơn, đổi `MODEL_JSON` sang `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (cũng hỗ trợ JSON mode nhưng tốn Neurons hơn). Tên model có thể thay đổi, hãy xem danh sách ở https://developers.cloudflare.com/workers-ai/models/ .

## PHẦN 6. CHẠY THỬ TRÊN MÁY (tùy chọn)

```
copy .dev.vars.example .dev.vars        (Mac/Linux: cp)
npx wrangler dev
```
Mở `http://localhost:8787`. Chạy cục bộ dùng D1 cục bộ (tách biệt dữ liệu thật). Phần AI có thể vẫn gọi AI thật của Cloudflare và tính vào hạn mức.

## PHẦN 7. CHỈNH SỬA

| Muốn làm gì | Sửa ở đâu |
|---|---|
| Cách Coach nói chuyện, tiêu chí chấm | `src/prompts.js` |
| Rào chắn chấm điểm, điểm cơ bản | `src/grade.js` |
| Luật kiểm tra bài AI sinh | `validate()` trong `src/gen.js` |
| Thêm hoặc sửa bài mẫu | sửa `data/seed_bank.json`, chạy `python tools/build_seed.py`, rồi deploy. Worker tự cập nhật bài mẫu vào D1 |
| Giao diện | `public/` |

Sau mỗi lần sửa: `npx wrangler deploy`.

## PHẦN 8. LỖI THƯỜNG GẶP

| Hiện tượng | Cách xử lý |
|---|---|
| `Chưa gắn cơ sở dữ liệu D1` | `database_id` trong `wrangler.jsonc` chưa đúng hoặc binding không phải `DB` |
| `Chưa đặt ADMIN_TOKEN` | Chạy lại Bước 4, sau đó deploy lại |
| `Mã lớp không đúng` | Học sinh nhập sai mã, hoặc giáo viên chưa thêm mã vào `CLASS_CODES` |
| Chấm điểm báo "chấm cơ bản" | AI lỗi hoặc hết hạn mức, hoặc bài nói quá ngắn (dưới 8 từ) |
| `AI không trả về JSON hợp lệ` hoặc lỗi JSON mode | Model không đáp ứng schema (Cloudflare nói có thể xảy ra), thử lại hoặc đổi model |
| Micro không chạy | Dùng Chrome/Edge, cho phép micro, kiểm tra Internet |
| Tự sinh bài không thấy chạy | Xem tab Tổng quan > Nhật ký. Cron chỉ chạy trên bản đã triển khai (`wrangler deploy`), không chạy khi `wrangler dev` |
| Muốn xóa dữ liệu một học sinh | Dùng API giáo viên `delete_student` hoặc: `npx wrangler d1 execute speakup-db --remote --command "DELETE FROM attempts WHERE student='Ten' AND class_code='10A1'"` |

## PHẦN 9. QUYỀN RIÊNG TƯ

- Chỉ lưu tên/biệt danh, mã lớp, nội dung bài nói dạng chữ, điểm. **Không lưu âm thanh.** Nên dùng biệt danh thay vì họ tên thật.
- Thông báo cho học sinh và phụ huynh (nhà trường) về việc lưu dữ liệu học tập.
- Nhận giọng nói do trình duyệt (Chrome/Edge) thực hiện, âm thanh có thể được gửi tới dịch vụ của trình duyệt.
- Điểm do AI chấm chỉ để tham khảo, không dùng làm điểm chính thức nếu chưa được giáo viên kiểm tra.
- Không có đăng nhập mật khẩu cho học sinh: ai biết tên và mã lớp có thể xem tiến bộ của tên đó. Với lớp thật, nên dùng mã lớp và biệt danh riêng.

## PHẦN 10. ĐƯA LÊN GITHUB

```
git init
git add .
git commit -m "SpeakUp Cloudflare"
git branch -M main
git remote add origin https://github.com/<tên-bạn>/<tên-repo>.git
git push -u origin main
```
Không có bí mật nào trong repo: mã giáo viên nằm ở Cloudflare Secret, file `.dev.vars` đã bị `.gitignore` chặn. `database_id` không phải mật khẩu, nhưng bạn vẫn có thể để repo ở chế độ Private nếu muốn.
