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

## Run locally on Windows

Use Python 3.11 in a virtual environment. Install the CPU-only PyTorch wheels first, then the remaining packages:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.4.1 torchvision==0.19.1
python -m pip install -r requirements.txt
```

Set the Preview service environment values in your local terminal/session before starting the server. Do not commit them to GitHub or paste access tokens or secret values into chat. The public Supabase anon/publishable key is intended for client use, but keep environment configuration out of source control.

Start the service:

```powershell
uvicorn app:app --host 127.0.0.1 --port 7860
```

Health check: `GET http://127.0.0.1:7860/health`

OCR: `POST /ocr` as multipart form field `file`, with `Authorization: Bearer <Supabase access token>`.

## Container deployment

The Dockerfile installs CPU-only PyTorch and starts Uvicorn on port 7860. Configure the three environment variables above in the hosting provider's environment settings. Use the host's HTTPS service URL as `window.POCKETTRACK_HANDWRITING_OCR_ENDPOINT` in the PocketTrack Preview frontend only after the service health check succeeds.

## Important

This service is not part of the Vercel static frontend deployment. It must be deployed as a separate Python container and the resulting HTTPS endpoint configured in the PocketTrack frontend. Do not add Supabase service-role keys, Hugging Face tokens, or other secrets to frontend code or this repository.

The first version is a Hindi handwriting specialist, not a custom-trained PocketTrack model. Fine-tuning on additional properly licensed and consented receipt samples is a later phase.
