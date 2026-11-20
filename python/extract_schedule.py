#!/usr/bin/env python3
"""
TakmirLog — Computer Vision & EasyOCR Schedule Extractor
Ready-to-run script using OpenCV (cv2), NumPy, EasyOCR, and collections.Counter.

Usage (CLI):
  python extract_schedule.py --image ../public/assets/aistudio/PHOTO-2026-11-10-21-57-08_e6f633fb.jpg --pretty

Usage (Optional Microservice API for PYTHON_OCR_URL):
  python extract_schedule.py --serve --port 8000
"""

from __future__ import annotations

import argparse
import base64
import difflib
import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import cv2
import easyocr
import numpy as np

PRINTED_DAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Ahad"]
PRAYER_ORDER = ["Subuh", "Dzuhur", "Ashar", "Maghrib", "Isya"]

DEFAULT_ROSTER = [
    "Amrul", "Fadel", "Nabiel", "Nafhan", "Nurdin", "Malik",
    "Mujahid", "Raihan", "Septian", "Wildan", "Yusuf", "Zufar",
    "Bpk-bpk", "Khatib", "Arga", "Arya", "Abdur", "Cahyo",
    "Hasim", "Miqdad", "Nazar", "Pak Hafid", "Pak Zaid", "Pak Fuad",
]

_READER: Optional[easyocr.Reader] = None


def get_ocr_reader(gpu: bool = False) -> easyocr.Reader:
    global _READER
    if _READER is None:
        _READER = easyocr.Reader(["id", "en"], gpu=gpu, verbose=False)
    return _READER


def classify_hsv_pixel(h: int, s: int, v: int) -> str:
    """OpenCV HSV ranges: H in [0..179], S in [0..255], V in [0..255]."""
    if v < 90:
        return "dark"
    if s < 25 and v > 232:
        return "white"
    if 55 <= h <= 84 and s >= 90 and v >= 115:
        return "green"
    if 87 <= h <= 102 and s >= 105 and v >= 130:
        return "cyan"
    if 118 <= h <= 148 and s >= 30 and v >= 140:
        return "purple"
    if 19 <= h <= 34 and s >= 90 and v >= 170:
        return "yellow"
    if 99 <= h <= 119:
        if s >= 70 and v >= 120:
            return "dark_blue"
        if 14 <= s < 70 and v >= 198:
            return "light_blue"
    if (h >= 158 or h <= 9) and 20 <= s <= 125 and v >= 190:
        return "pink"
    if 9 <= h <= 23 and 15 <= s <= 90 and v >= 205:
        return "cream"
    return "unknown"


def dominant_cell_color(bgr_img: np.ndarray, box: Tuple[int, int, int, int]) -> Tuple[str, float]:
    """Use collections.Counter over inset ROI HSV pixels to classify cell role color."""
    x1, y1, x2, y2 = box
    px = max(2, int((x2 - x1) * 0.12))
    py = max(2, int((y2 - y1) * 0.14))
    roi = bgr_img[max(0, y1 + py):max(1, y2 - py), max(0, x1 + px):max(1, x2 - px)]
    if roi.size == 0:
        return "unknown", 0.0

    hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
    sampled = hsv[::2, ::2].reshape(-1, 3)

    counter: Counter[str] = Counter()
    for h, s, v in sampled:
        cls = classify_hsv_pixel(int(h), int(s), int(v))
        if cls != "dark":
            counter[cls] += 1

    if not counter:
        return "unknown", 0.0
    best_color, count = counter.most_common(1)[0]
    total = sum(counter.values())
    return best_color, (count / total if total else 0.0)


def cluster_line_positions(indices: np.ndarray, max_gap: int = 8) -> List[int]:
    if len(indices) == 0:
        return []
    groups: List[List[int]] = [[int(indices[0])]]
    for idx in indices[1:]:
        idx_int = int(idx)
        if idx_int - groups[-1][-1] <= max_gap:
            groups[-1].append(idx_int)
        else:
            groups.append([idx_int])
    return [int(round(sum(g) / len(g))) for g in groups]


def detect_table_bands(bgr_img: np.ndarray) -> List[Tuple[int, int]]:
    gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY)
    h, _ = gray.shape
    non_white_ratio = np.mean(gray < 242, axis=1)
    active = non_white_ratio >= 0.35

    bands: List[Tuple[int, int]] = []
    in_band = False
    start = 0
    min_h = max(16, int(h * 0.03))
    for y in range(h):
        if active[y] and not in_band:
            in_band = True
            start = y
        elif not active[y] and in_band:
            in_band = False
            if y - start >= min_h:
                bands.append((start, y - 1))
    if in_band and h - start >= min_h:
        bands.append((start, h - 1))
    return bands


def detect_grid_lines_morph(
    bgr_img: np.ndarray, y1: int, y2: int
) -> Tuple[List[int], List[int], int, int]:
    """Use OpenCV morphological kernels to extract pure horizontal & vertical table borders."""
    band = bgr_img[y1:y2 + 1, :]
    gray = cv2.cvtColor(band, cv2.COLOR_BGR2GRAY)
    bh, bw = gray.shape

    non_white_cols = np.where(np.mean(gray < 238, axis=0) > 0.1)[0]
    x_start = int(non_white_cols[0]) if len(non_white_cols) else 0
    x_end = int(non_white_cols[-1]) if len(non_white_cols) else bw - 1

    # Dark border mask
    dark_mask = (gray < 105).astype(np.uint8) * 255

    h_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (max(25, (x_end - x_start) // 16), 1))
    v_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(25, bh // 12)))

    h_lines_img = cv2.morphologyEx(dark_mask, cv2.MORPH_OPEN, h_kernel, iterations=1)
    v_lines_img = cv2.morphologyEx(dark_mask, cv2.MORPH_OPEN, v_kernel, iterations=1)

    h_indices = np.where(np.mean(h_lines_img[:, x_start:x_end + 1] > 0, axis=1) >= 0.38)[0] + y1
    v_indices = np.where(np.mean(v_lines_img > 0, axis=0) >= 0.45)[0]

    h_lines = cluster_line_positions(h_indices, max_gap=max(5, int(bh * 0.015)))
    v_lines = cluster_line_positions(v_indices, max_gap=max(5, int((x_end - x_start) * 0.01)))
    return h_lines, v_lines, x_start, x_end


def find_inner_split_x(gray: np.ndarray, x1: int, x2: int, y1: int, y2: int) -> int:
    span = x2 - x1
    s, e = x1 + int(span * 0.35), x1 + int(span * 0.65)
    roi = gray[y1 + 3:max(y1 + 4, y2 - 3), s:e + 1]
    if roi.size == 0:
        return (x1 + x2) // 2
    scores = np.mean(roi < 105, axis=0)
    best_idx = int(np.argmax(scores))
    return (s + best_idx) if scores[best_idx] >= 0.42 else (x1 + x2) // 2


def find_inner_split_y(gray: np.ndarray, x1: int, x2: int, y1: int, y2: int) -> int:
    span = y2 - y1
    s, e = y1 + int(span * 0.35), y1 + int(span * 0.65)
    roi = gray[s:e + 1, x1 + 3:max(x1 + 4, x2 - 3)]
    if roi.size == 0:
        return (y1 + y2) // 2
    scores = np.mean(roi < 105, axis=1)
    best_idx = int(np.argmax(scores))
    return (s + best_idx) if scores[best_idx] >= 0.38 else (y1 + y2) // 2


def preprocess_cell_for_easyocr(bgr_img: np.ndarray, box: Tuple[int, int, int, int]) -> np.ndarray:
    x1, y1, x2, y2 = box
    ix = max(3, int((x2 - x1) * 0.04))
    iy = max(3, int((y2 - y1) * 0.06))
    roi = bgr_img[max(0, y1 + iy):max(1, y2 - iy), max(0, x1 + ix):max(1, x2 - ix)]
    if roi.size == 0:
        return np.full((64, 128), 255, dtype=np.uint8)

    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    scale = 3.0 if roi.shape[1] < 140 else 2.0
    upscaled = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)

    bg_lum = float(np.percentile(upscaled, 72))
    thresh = max(85.0, bg_lum - 42.0)
    cleaned = np.where(upscaled < thresh, np.clip((upscaled / thresh) * 110.0, 0, 255), 255).astype(np.uint8)

    padded = cv2.copyMakeBorder(cleaned, 18, 18, 18, 18, cv2.BORDER_CONSTANT, value=255)
    return padded


def ocr_cell(
    reader: easyocr.Reader,
    bgr_img: np.ndarray,
    box: Tuple[int, int, int, int],
    multiline: bool = False,
) -> Tuple[str, float]:
    prep = preprocess_cell_for_easyocr(bgr_img, box)
    results = reader.readtext(prep, detail=1, paragraph=False)
    if not results:
        return "", 0.0
    # Sort top-to-bottom, left-to-right
    results.sort(key=lambda item: (min(pt[1] for pt in item[0]), min(pt[0] for pt in item[0])))
    if multiline:
        # Group lines by y-center
        lines: List[List[Tuple[float, str]]] = []
        for bbox, text, conf in results:
            yc = sum(pt[1] for pt in bbox) / 4.0
            xc = min(pt[0] for pt in bbox)
            if not lines or abs(yc - lines[-1][0][0]) > 18:
                lines.append([(yc, f"{xc:06.1f}::{text}")])
            else:
                lines[-1].append((yc, f"{xc:06.1f}::{text}"))
        joined_lines = []
        for line in lines:
            parts = sorted(line, key=lambda x: x[1])
            joined_lines.append(" ".join(p.split("::", 1)[1] for p in parts))
        avg_conf = float(np.mean([r[2] for r in results]))
        return "\n".join(joined_lines), avg_conf

    text = " ".join(r[1] for r in results).strip()
    avg_conf = float(np.mean([r[2] for r in results]))
    return text, avg_conf


def normalize_field(
    raw_text: str,
    conf: float,
    roster: List[str],
    expected_color: str,
    detected_color: str,
    edge_clipped: bool,
) -> Dict[str, Any]:
    cleaned = " ".join(raw_text.replace("|", " ").split()).strip()
    if not cleaned or cleaned in {"-", "—", "."}:
        return {
            "value": "",
            "confidence": "missing",
            "note": "Sel terpotong di tepi foto atau kosong." if edge_clipped else 'Sel kosong atau "-".',
        }

    if "/" in cleaned and len(cleaned.split("/")) >= 2:
        return {
            "value": cleaned,
            "confidence": "low",
            "note": "Berisi beberapa nama/singkatan, perlu verifikasi admin.",
        }

    matches = difflib.get_close_matches(cleaned, roster, n=1, cutoff=0.72)
    value = matches[0] if matches else cleaned
    color_mismatch = detected_color not in {"unknown", "white", expected_color}

    notes: List[str] = []
    if edge_clipped:
        final_conf = "low"
        notes.append("Tepi kanan kolom terpotong")
    elif conf < 0.55 and not matches:
        final_conf = "low"
        notes.append(f"Skor EasyOCR rendah ({conf:.2f})")
    elif matches or conf >= 0.72:
        final_conf = "medium" if color_mismatch else "high"
    else:
        final_conf = "medium"

    if color_mismatch:
        notes.append(f"Warna terdeteksi {detected_color}, diharapkan {expected_color}")

    out: Dict[str, Any] = {"value": value, "confidence": final_conf}
    if notes:
        out["note"] = " · ".join(notes)
    return out


def extract_schedule(
    bgr_img: np.ndarray,
    roster: Optional[List[str]] = None,
    gpu: bool = False,
    on_progress: Optional[Callable[[int, str, str], None]] = None,
) -> Dict[str, Any]:
    def emit(pct: int, stage: str, detail: str = "") -> None:
        if on_progress:
            on_progress(pct, stage, detail)

    emit(5, "Menormalisasi gambar & mendeteksi blok tabel...", "")
    h, w, _ = bgr_img.shape
    if w < 1400:
        scale = min(2.2, 1400.0 / w)
        bgr_img = cv2.resize(bgr_img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
        h, w, _ = bgr_img.shape

    gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY)
    bands = detect_table_bands(bgr_img)
    if not bands:
        raise ValueError("Tabel jadwal tidak terdeteksi pada gambar.")

    main_band = max(bands, key=lambda b: b[1] - b[0])
    h_lines, v_lines, x_start, x_end = detect_grid_lines_morph(bgr_img, main_band[0], main_band[1])

    warnings = [
        "Tanggal periode tidak tercetak pada gambar; periksa Label Periode & Rotasi K1/K2 sebelum menyimpan."
    ]

    # Separate 7 full-width horizontal lines in main table
    col0_end = v_lines[1] if len(v_lines) >= 2 else x_start + int((x_end - x_start) * 0.11)
    full_h_lines = [
        y for y in h_lines
        if np.mean(gray[y, x_start + 4:max(x_start + 5, col0_end - 4)] < 105) >= 0.45
    ]

    row_bounds: List[Tuple[int, int]] = []
    if len(full_h_lines) >= 7:
        picked = [full_h_lines[0], *full_h_lines[1:6], full_h_lines[-1]]
        row_bounds = [(picked[i], picked[i + 1]) for i in range(6)]
    else:
        total_h = main_band[1] - main_band[0]
        header_h = int(total_h * 0.115)
        prayer_h = (total_h - header_h) / 5.0
        row_bounds = [(main_band[0], main_band[0] + header_h)] + [
            (int(main_band[0] + header_h + i * prayer_h), int(main_band[0] + header_h + (i + 1) * prayer_h))
            for i in range(5)
        ]
        warnings.append("Sebagian garis horizontal baris kurang jelas; menggunakan estimasi proporsional.")

    col_bounds: List[Tuple[int, int, bool]] = []
    if len(v_lines) >= 8:
        lines = list(v_lines)
        if len(lines) == 8:
            lines.append(x_end)
        lines = lines[:9]
        for i in range(8):
            clipped = (i == 7 and lines[i + 1] >= w - 4)
            col_bounds.append((lines[i], lines[i + 1], clipped))
    else:
        total_w = x_end - x_start
        label_w = int(total_w * 0.10)
        day_w = (total_w - label_w) / 7.0
        col_bounds = [(x_start, x_start + label_w, False)]
        for i in range(7):
            cx1 = int(x_start + label_w + i * day_w)
            cx2 = int(x_start + label_w + (i + 1) * day_w)
            col_bounds.append((cx1, cx2, i == 6 and cx2 >= w - 4))
        warnings.append("Sebagian garis vertikal kolom kurang jelas; menggunakan estimasi kolom.")

    lower_bands = [b for b in bands if b[0] > main_band[1] + 6]
    extra_band = next((b for b in lower_bands if (b[1] - b[0]) > h * 0.14), None)
    piket_band = next(
        (b for b in lower_bands if b != extra_band and h * 0.035 <= (b[1] - b[0]) <= h * 0.11),
        None,
    )

    emit(15, "Memuat model EasyOCR & memetakan warna sel HSV...", "")
    reader = get_ocr_reader(gpu=gpu)
    known_roster = list(dict.fromkeys((roster or []) + DEFAULT_ROSTER))

    days_out: Dict[str, Any] = {}
    tasks: List[Tuple[str, Tuple[int, int, int, int], bool, Callable[[str, float], None]]] = []

    for day in PRINTED_DAYS:
        days_out[day] = {
            "Subuh": {"muadzinK1": {}, "muadzinK2": {}, "imam": {}, "badal": {}},
            "Dzuhur": {"muadzin": {}, "imam": {}, "badal": {}},
            "Ashar": {"muadzin": {}, "imam": {}, "badal": {}},
            "Maghrib": {"muadzin": {}, "imam": {}, "badal": {}},
            "Isya": {"muadzin": {}, "imam": {}, "badal": {}},
            "extraTasks": {"haditsSubuh": {}, "mc": [], "poster": [], "streamer": [], "piket": {}},
        }

    for d_idx, day in enumerate(PRINTED_DAYS):
        cx1, cx2, clipped = col_bounds[d_idx + 1]

        # Subuh (4-quadrant: Purple K1, Yellow K2, Dark Blue Imam, Light Blue Badal)
        sy1, sy2 = row_bounds[1]
        smx = find_inner_split_x(gray, cx1, cx2, sy1, sy2)
        smy = find_inner_split_y(gray, cx1, cx2, sy1, sy2)
        sub_specs = [
            ("muadzinK1", (cx1, sy1, smx, smy), "purple"),
            ("muadzinK2", (cx1, smy, smx, sy2), "yellow"),
            ("imam", (smx, sy1, cx2, smy), "dark_blue"),
            ("badal", (smx, smy, cx2, sy2), "light_blue"),
        ]
        for key, rect, expected_col in sub_specs:
            det_col, _ = dominant_cell_color(bgr_img, rect)

            def _cb(txt: str, c: float, d=day, k=key, ec=expected_col, dc=det_col, cl=clipped) -> None:
                days_out[d]["Subuh"][k] = normalize_field(txt, c, known_roster, ec, dc, cl)

            tasks.append((f"{day} · Subuh {key}", rect, False, _cb))

        # Dzuhur .. Isya
        for p_idx, prayer in enumerate(PRAYER_ORDER[1:], start=1):
            py1, py2 = row_bounds[p_idx + 1]
            pmx = find_inner_split_x(gray, cx1, cx2, py1, py2)
            pmy = find_inner_split_y(gray, pmx, cx2, py1, py2)
            p_specs = [
                ("muadzin", (cx1, py1, pmx, py2), "cyan"),
                ("imam", (pmx, py1, cx2, pmy), "dark_blue"),
                ("badal", (pmx, pmy, cx2, py2), "light_blue"),
            ]
            for key, rect, expected_col in p_specs:
                det_col, _ = dominant_cell_color(bgr_img, rect)

                def _cb(txt: str, c: float, d=day, p=prayer, k=key, ec=expected_col, dc=det_col, cl=clipped) -> None:
                    days_out[d][p][k] = normalize_field(txt, c, known_roster, ec, dc, cl)

                tasks.append((f"{day} · {prayer} {key}", rect, False, _cb))

    if extra_band:
        eh_lines, _, _, _ = detect_grid_lines_morph(bgr_img, extra_band[0], extra_band[1])
        if len(eh_lines) >= 5:
            picked = [eh_lines[0], *eh_lines[1:4], eh_lines[-1]]
            e_rows = [(picked[i], picked[i + 1]) for i in range(4)]
        else:
            step = (extra_band[1] - extra_band[0]) / 4.0
            e_rows = [
                (int(extra_band[0] + i * step), int(extra_band[0] + (i + 1) * step))
                for i in range(4)
            ]

        for d_idx, day in enumerate(PRINTED_DAYS):
            cx1, cx2, clipped = col_bounds[d_idx + 1]
            right_clip = clipped or cx2 >= w - 6
            if right_clip and day == "Ahad":
                warnings.append("Sebagian kolom tugas tambahan Ahad terpotong di tepi kanan foto.")

            h_rect = (cx1, e_rows[0][0], min(w - 1, cx2), e_rows[0][1])
            det_col, _ = dominant_cell_color(bgr_img, h_rect)

            def _hadits_cb(txt: str, c: float, d=day, dc=det_col, rc=right_clip) -> None:
                days_out[d]["extraTasks"]["haditsSubuh"] = normalize_field(
                    txt, c, known_roster, "pink", dc, rc
                )

            tasks.append((f"{day} · Hadits Subuh", h_rect, False, _hadits_cb))

            for k_idx, kind in enumerate(["mc", "poster", "streamer"], start=1):
                k_rect = (cx1, e_rows[k_idx][0], min(w - 1, cx2), e_rows[k_idx][1])

                def _extra_cb(txt: str, c: float, d=day, kd=kind, rc=right_clip) -> None:
                    items = []
                    for line in txt.splitlines():
                        line = line.strip()
                        if not line or line in {"-", "—"}:
                            continue
                        label = ""
                        body = line
                        if line.endswith(")") and "(" in line:
                            idx = line.rfind("(")
                            tag = line[idx + 1:-1].strip().lower()
                            if tag in {"s", "m", "j", "p"}:
                                label = tag
                                body = line[:idx].strip()
                        fld = normalize_field(body, c, known_roster, "cream", "cream", rc)
                        if fld["value"]:
                            items.append({"label": label, "field": fld})
                    days_out[d]["extraTasks"][kd] = items

                tasks.append((f"{day} · {kind.upper()}", k_rect, True, _extra_cb))

    if piket_band:
        for d_idx, day in enumerate(PRINTED_DAYS):
            cx1, cx2, clipped = col_bounds[d_idx + 1]
            p_rect = (cx1, piket_band[0], min(w - 1, cx2), piket_band[1])
            det_col, _ = dominant_cell_color(bgr_img, p_rect)

            def _piket_cb(txt: str, c: float, d=day, dc=det_col, cl=clipped) -> None:
                parts = [
                    normalize_field(p, c, known_roster, "green", dc, cl)["value"]
                    for p in txt.split("|")
                ]
                joined = " | ".join([p for p in parts if p])
                days_out[d]["extraTasks"]["piket"] = {
                    "value": joined,
                    "confidence": "high" if (joined and c >= 0.55) else ("low" if joined else "missing"),
                }

            tasks.append((f"{day} · Piket", p_rect, False, _piket_cb))

    total = len(tasks)
    for idx, (label, rect, multiline, callback) in enumerate(tasks, start=1):
        txt, conf = ocr_cell(reader, bgr_img, rect, multiline=multiline)
        callback(txt, conf)
        pct = min(98, 18 + int((idx / max(1, total)) * 80))
        emit(pct, "Membaca sel jadwal dengan CV & EasyOCR...", f"{label} ({idx}/{total})")

    emit(100, "Selesai", f"{total} sel berhasil diekstrak")
    return {
        "detectedPeriodLabel": "Jadwal Mingguan Masjid",
        "detectedDates": [],
        "detectedRotationHint": "unknown",
        "warnings": list(dict.fromkeys(warnings)),
        "days": days_out,
    }


def serve_api(host: str, port: int, gpu: bool) -> None:
    from fastapi import FastAPI, HTTPException
    from pydantic import BaseModel
    import uvicorn

    app = FastAPI(title="TakmirLog Python CV + EasyOCR Extractor")

    class ExtractPayload(BaseModel):
        imageBase64: str
        roster: Optional[List[str]] = None

    @app.get("/health")
    def health() -> Dict[str, Any]:
        return {"ok": True, "engine": "cv2+easyocr"}

    @app.post("/extract")
    def extract_endpoint(payload: ExtractPayload) -> Dict[str, Any]:
        raw_b64 = payload.imageBase64.split(",", 1)[1] if "," in payload.imageBase64 else payload.imageBase64
        arr = np.frombuffer(base64.b64decode(raw_b64), dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if img is None:
            raise HTTPException(status_code=400, detail="Gambar tidak dapat didekode.")
        return extract_schedule(img, roster=payload.roster, gpu=gpu)

    uvicorn.run(app, host=host, port=port)


def main() -> None:
    parser = argparse.ArgumentParser(description="TakmirLog CV + EasyOCR Schedule Extractor")
    parser.add_argument("--image", help="Path to printed schedule image")
    parser.add_argument("--output", help="Optional path to save extracted JSON")
    parser.add_argument("--pretty", action="store_true", help="Pretty-print JSON")
    parser.add_argument("--gpu", action="store_true", help="Enable CUDA GPU for EasyOCR")
    parser.add_argument("--serve", action="store_true", help="Run HTTP FastAPI server")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    if args.serve:
        serve_api(args.host, args.port, args.gpu)
        return

    if not args.image:
        parser.error("--image wajib diisi jika tidak memakai --serve")

    img = cv2.imread(args.image)
    if img is None:
        print(f"Gagal membaca gambar: {args.image}", file=sys.stderr)
        sys.exit(1)

    def print_progress(pct: int, stage: str, detail: str) -> None:
        print(f"[{pct:3d}%] {stage} {detail}".strip(), file=sys.stderr)

    result = extract_schedule(img, gpu=args.gpu, on_progress=print_progress)
    output_str = json.dumps(result, indent=2 if args.pretty else None, ensure_ascii=False)
    if args.output:
        Path(args.output).write_text(output_str, encoding="utf-8")
        print(f"Tersimpan ke {args.output}", file=sys.stderr)
    else:
        print(output_str)


if __name__ == "__main__":
    main()
