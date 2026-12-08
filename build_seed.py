#!/usr/bin/env python3
"""Tạo lại src/seed.js từ data/seed_bank.json (sau khi giáo viên thêm/sửa bài mẫu).
Chạy: python tools/build_seed.py   rồi   npx wrangler deploy
Sau khi deploy, Worker tự nhận ra seed.js đã đổi và cập nhật bài mẫu vào D1 ở lần truy cập đầu tiên
(không ghi đè trạng thái duyệt/ẩn của giáo viên, không đụng tới bài do AI tạo)."""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
data = json.load(open(os.path.join(ROOT, "data", "seed_bank.json"), encoding="utf-8"))
ids = [i["id"] for i in data]
assert len(ids) == len(set(ids)), "Có id bị trùng"
for i in data:
    for k in ("id", "grade", "cefr", "theme", "module", "question"):
        assert i.get(k), "Thiếu trường %s ở %s" % (k, i.get("id"))
out = "// Bài mẫu đã duyệt. Tự nạp vào D1 ở lần chạy đầu tiên.\nexport default " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n"
open(os.path.join(ROOT, "src", "seed.js"), "w", encoding="utf-8", newline="\n").write(out)
print("Đã tạo src/seed.js với", len(data), "bài")
