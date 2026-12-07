# TakmirLog Python Schedule Extractor (`cv2` + `numpy` + `easyocr`)

Utilitas opsional untuk mengekstrak jadwal sholat masjid dari foto cetak ke format JSON berdasarkan **posisi kolom & warna HSV sel** secara lokal tanpa API key. Hasil JSON dapat langsung diunggah atau ditempel pada tab **Update Jadwal** di aplikasi web TakmirLog.

## 1. Jalankan via CLI (Lokal / Batch)

```bash
cd python
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

python extract_schedule.py --image path/to/foto-jadwal.jpg --pretty --output hasil.json
```

## 2. Jalankan sebagai Microservice HTTP (Opsional)

```bash
python extract_schedule.py --serve --port 8000
```

Endpoint yang tersedia:
- `GET /health` — Cek status layanan.
- `POST /extract` — Terima `{ "imageBase64": "...", "roster": [...] }` dan kembalikan JSON jadwal terstruktur.
