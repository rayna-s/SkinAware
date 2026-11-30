# SkinAware

A visual reference for how common injuries and conditions present on **light**, **medium**, and **dark** skin. Built for school nurses, public health staff, and first-aid educators.

Search like a clinic note: `bruise on dark skin`, `eczema on medium skin`, `hypoxia on dark skin`.

## Run locally

```bash
npm install
npm test
npm run dev
```

Then open the URL Vite prints (usually `http://localhost:5173`).

## How to search

Light, medium, and dark each cover two Fitzpatrick types:

| SkinAware | Fitzpatrick | Logo slice |
| --- | --- | --- |
| Light | I–II | Light peach |
| Medium | III–IV | Wheatish / tawny |
| Dark | V–VI | Deep brown |

There is also a **visual check** on the home screen if you are not sure of the name.

## Reference plates

Drop captioned source plates into `raw/` and run:

```bash
python3 -m pip install -r scripts/requirements-plates.txt
sudo apt-get install -y tesseract-ocr   # macOS: brew install tesseract
python3 scripts/process_plates.py raw public/images
```

The script splits stacked pages, crops caption bars, and writes `{condition}-{tone}.jpg` files. Until those files are in `public/images/`, the app shows a tone-matched plate so the rest of the interface still works.

## Ask SkinAware (chat)

`#/ask` lets someone describe what they are seeing in plain words. An OpenAI model picks up to three matching SkinAware pages, and the app renders those pages from its own data. Emergency signs are also checked locally in the browser, so the emergency banner does not depend on the model.

The OpenAI key never reaches the browser. The page calls a small server-side proxy, `api/chat.ts` (a web-standard `POST(request)` function), which holds the key and calls OpenAI.

| Variable | Where | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | proxy host only, secret | OpenAI key. Unset means the proxy returns a labelled sample answer from local keyword matching. |
| `OPENAI_MODEL` | proxy host, optional | Defaults to `gpt-4o-mini`. |
| `ALLOWED_ORIGINS` | proxy host, optional | Comma-separated browser origins allowed to call the proxy. Defaults to `https://rayna-s.github.io`. Same-origin calls are always allowed. |
| `CHAT_RATE_LIMIT_PER_MINUTE`, `CHAT_GLOBAL_LIMIT_PER_MINUTE`, `OPENAI_TIMEOUT_MS` | proxy host, optional | Defaults: 8 per client, 60 overall, 15000 ms. |
| `CHAT_API_URL` | GitHub repository variable, public | Full URL of the deployed proxy, baked into the Pages build as `VITE_CHAT_API_URL`. |

Locally, `npm run dev` serves the same handler at `/api/chat`. Without a key it answers with sample data. To try the real model on your own machine, start the dev server with the key in your shell environment (`OPENAI_API_KEY=... npm run dev`). Never commit it or put it in a `VITE_` variable.

SkinAware is a reference, not a diagnosis.
