# TakmirLog Python Schedule Extractor (`cv2` + `numpy` + `easyocr` + `Counter`)

Script siap pakai untuk mengekstrak jadwal sholat masjid dari foto cetak berdasarkan **posisi kolom & warna HSV sel** tanpa Gemini AI atau API key.

## 1. Jalankan via CLI (Lokal / Batch)
```bash
cd python
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

python extract_schedule.py --image ../public/assets/aistudio/PHOTO-2026-11-10-21-57-08_e6f633fb.jpg --pretty --output hasil.json
```

## 2. Jalankan sebagai Microservice HTTP (Opsional untuk `PYTHON_OCR_URL`)
Karena bundle PyTorch + EasyOCR berukuran ~2 GB (melebihi batas 250 MB Vercel Serverless Functions), jalankan script ini di Docker / Railway / Render / Cloud Run jika ingin pemrosesan server-side Python:

```bash
python extract_schedule.py --serve --port 8000
```
Lalu pasang `PYTHON_OCR_URL=https://url-python-ocr-anda` pada environment variable Vercel agar endpoint `/api/schedule/extract` otomatis meneruskan proses ke layanan Python ini. Tanpa `PYTHON_OCR_URL`, aplikasi web TakmirLog tetap dapat mengekstrak jadwal langsung di browser menggunakan Computer Vision + WebAssembly OCR (`tesseract.js`) secara offline tanpa API key apa pun.
