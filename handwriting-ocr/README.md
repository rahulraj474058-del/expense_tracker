# PocketTrack Hindi Handwriting OCR

This is a separate Python inference service for the Hindi Devanagari handwriting path. The existing browser-based Tesseract OCR remains the fallback and continues to handle English/printed receipts.

## Model

- Base: `paudelanil/trocr-devanagari-2`
- Adapter: `manishw10/devgen-trocr-devanagari-lora`
- Adapter license shown on its model card: MIT.
- The adapter is trained for Devanagari handwritten words and short phrases. It does not provide full-page layout detection, so this service adds a basic line-band segmentation step. Real receipt photos must be evaluated before claiming production accuracy.

Model card: https://huggingface.co/manishw10/devgen-trocr-devanagari-lora

## Required service environment

- `SUPABASE_URL`: the Preview Supabase project URL.
- `SUPABASE_ANON_KEY`: the Preview project's public anon/publishable key. Never use a service-role key here.
- `ALLOWED_ORIGINS`: comma-separated allowed PocketTrack web origins; default is the Preview domain.

The service checks each request's Supabase access token against Supabase Auth. It does not save uploaded images to disk; image bytes are processed in memory and discarded after the request.

## Run locally

```bash
pip install -r requirements.txt
uvicorn app:app --host 127.0.0.1 --port 7860
```

Health check: `GET /health`

OCR: `POST /ocr` as multipart form field `file`, with `Authorization: Bearer <Supabase access token>`.

## Important

This service is not part of the Vercel static frontend deployment. It must be deployed as a separate Python container and the resulting HTTPS endpoint configured in the PocketTrack frontend. Do not add Supabase service-role keys, Hugging Face tokens, or other secrets to frontend code or this repository.

The first version is a Hindi handwriting specialist, not a custom-trained PocketTrack model. Fine-tuning on additional properly licensed and consented receipt samples is a later phase.
