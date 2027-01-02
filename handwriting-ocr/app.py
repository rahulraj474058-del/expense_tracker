import io
import os
import threading
from typing import Any

import cv2
import httpx
import numpy as np
import torch
from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, ImageOps
from pillow_heif import register_heif_opener
from peft import PeftModel
from transformers import AutoTokenizer, TrOCRProcessor, ViTImageProcessor, VisionEncoderDecoderModel

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.environ.get("SUPABASE_ANON_KEY", "")
ALLOWED_ORIGINS = [
    item.strip()
    for item in os.environ.get(
        "ALLOWED_ORIGINS", "https://preview.pockettrack.dpdns.org"
    ).split(",")
    if item.strip()
]
MAX_UPLOAD_BYTES = 8 * 1024 * 1024
BASE_MODEL_ID = "paudelanil/trocr-devanagari-2"
ADAPTER_MODEL_ID = "manishw10/devgen-trocr-devanagari-lora"

register_heif_opener()

app = FastAPI(title="PocketTrack Hindi Handwriting OCR", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["POST", "GET", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

_model_lock = threading.Lock()
_inference_lock = threading.Lock()
Image.MAX_IMAGE_PIXELS = 20_000_000
_model: Any = None
_processor: Any = None


async def verify_supabase_user(token: str) -> None:
    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        raise HTTPException(status_code=503, detail="OCR authentication is not configured.")
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            response = await client.get(
                f"{SUPABASE_URL}/auth/v1/user",
                headers={
                    "apikey": SUPABASE_ANON_KEY,
                    "Authorization": f"Bearer {token}",
                },
            )
    except httpx.HTTPError:
        raise HTTPException(status_code=503, detail="Could not verify the signed-in session.")
    if response.status_code != 200:
        raise HTTPException(status_code=401, detail="Please sign in again before scanning.")


def load_model() -> None:
    global _model, _processor
    if _model is not None and _processor is not None:
        return
    with _model_lock:
        if _model is not None and _processor is not None:
            return
        image_processor = ViTImageProcessor.from_pretrained(BASE_MODEL_ID)
        tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL_ID)
        _processor = TrOCRProcessor(
            image_processor=image_processor,
            tokenizer=tokenizer,
        )
        base_model = VisionEncoderDecoderModel.from_pretrained(BASE_MODEL_ID)
        _model = PeftModel.from_pretrained(base_model, ADAPTER_MODEL_ID)
        _model.to("cpu")
        _model.eval()


def find_text_lines(rgb_image: np.ndarray) -> list[Image.Image]:
    """Split a receipt page into horizontal text bands for the word/phrase model."""
    height, width = rgb_image.shape[:2]
    gray = cv2.cvtColor(rgb_image, cv2.COLOR_RGB2GRAY)
    if max(height, width) > 2400:
        scale = 2400 / max(height, width)
        gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        rgb_image = cv2.resize(rgb_image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        height, width = gray.shape[:2]

    threshold = cv2.adaptiveThreshold(
        gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY_INV, 31, 13
    )
    row_ink = np.count_nonzero(threshold, axis=1)
    active = row_ink >= max(2, int(width * 0.001))
    bands: list[tuple[int, int]] = []
    start = None
    for y, is_active in enumerate(active):
        if is_active and start is None:
            start = y
        elif not is_active and start is not None:
            if y - start >= 7:
                bands.append((start, y))
            start = None
    if start is not None and height - start >= 7:
        bands.append((start, height))

    # Merge nearby bands to keep Devanagari matras and connected strokes together.
    merged: list[list[int]] = []
    for top, bottom in bands:
        if merged and top - merged[-1][1] <= max(8, int(height * 0.008)):
            merged[-1][1] = bottom
        else:
            merged.append([top, bottom])

    if not merged or len(merged) > 45:
        return [Image.fromarray(rgb_image)]
    result = []
    for top, bottom in merged:
        pad = max(5, int((bottom - top) * 0.25))
        y1, y2 = max(0, top - pad), min(height, bottom + pad)
        result.append(Image.fromarray(rgb_image[y1:y2, :]))
    return result or [Image.fromarray(rgb_image)]


def recognize_line(image: Image.Image) -> str:
    pixels = _processor(images=image.convert("RGB"), return_tensors="pt").pixel_values
    with _inference_lock, torch.inference_mode():
        generated = _model.generate(
            pixels,
            max_new_tokens=96,
            num_beams=3,
            early_stopping=True,
        )
    return _processor.batch_decode(generated, skip_special_tokens=True)[0].strip()


@app.get("/health")
def health():
    return {"status": "ok", "model_loaded": _model is not None}


@app.post("/ocr")
async def handwriting_ocr(
    authorization: str | None = Header(default=None),
    file: UploadFile = File(...),
):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="A signed-in PocketTrack session is required.")
    await verify_supabase_user(authorization.split(" ", 1)[1].strip())

    if file.content_type not in {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"}:
        raise HTTPException(status_code=415, detail="Please upload a JPG, PNG, WebP or HEIC receipt image.")
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    await file.close()
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Receipt image must be 8 MB or smaller.")
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded image is empty.")

    try:
        image = Image.open(io.BytesIO(content))
        image = ImageOps.exif_transpose(image).convert("RGB")
        if image.width < 100 or image.height < 60:
            raise HTTPException(status_code=400, detail="The receipt image is too small to read.")
        rgb = np.asarray(image)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=400, detail="The uploaded file is not a supported image.")

    try:
        load_model()
        lines = find_text_lines(rgb)
        recognized = [recognize_line(line) for line in lines]
        text = "\n".join(line for line in recognized if line).strip()
    except Exception:
        raise HTTPException(status_code=503, detail="Handwriting OCR is temporarily unavailable.")

    return {
        "text": text,
        "engine": "devgen-trocr-devanagari-lora",
        "language": "hi",
        "modality": "handwritten",
        "line_count": len(lines),
    }
