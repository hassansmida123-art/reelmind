# ReelMind

A MERN web app that turns a one-line prompt into a narrated video with images,
word-by-word captions and motion — built on free AI tiers.

```
  prompt ──▶ SCRIPT AI ──▶ IMAGE AI ──▶ VOICE AI ──▶ FFMPEG ──▶ final.mp4
             (Gemini)      (Cloudflare)  (ElevenLabs)  (assembly)
```

Supports both **9:16** (Shorts / Reels / TikTok) and **16:9** (YouTube), in six
visual styles from photoreal to stick-figure doodle.

---

## Quick start

Prerequisites: Node 22.12 or newer, MongoDB, and FFmpeg with FFprobe, the
`gradients` and `drawtext` filters, and the `libx264` encoder.

```powershell
npm run install:all
Copy-Item .env.example server/.env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

On macOS or Linux, use `cp .env.example server/.env` in place of `Copy-Item`.
Paste the generated value into `JWT_SECRET` in `server/.env`. If FFmpeg and
FFprobe are outside PATH, set `FFMPEG_PATH` and `FFPROBE_PATH` there as well.
Run `npm run doctor`, then `npm run dev`. The API listens on port 5000 and
the Vite client on port 5173.

Open <http://localhost:5173>.

For a Windows demo without provider credentials, set `SCRIPT_PROVIDERS=mock`,
`IMAGE_PROVIDERS=mock`, and `VOICE_PROVIDERS=sapi,mock` in `server/.env`.
This produces playable MP4s with placeholder images and local narration when
a suitable Windows voice is installed. The mock voice provider produces silence
when used as a fallback. See the [CS324 presentation and demo guide](CS324-DEMO.md).

---

## Demo accounts

Open the app and choose **Create an account**. Use an email address and a password
of 12–128 characters. Signup validates email format without sending a verification email.

- Standard accounts start with 3 video credits. **Try Premium** raises the total
  to 20 for the free demo, with previous usage carried over.
- Each newly queued video uses one credit. Retrying a failed video reuses its
  credit. Credits do not reset, and deleting a video does not restore a credit.
- Admins have unlimited credits, can view the shared video library, and can change
  standard and premium roles from **Accounts**. Videos created before accounts were
  introduced appear in the admin library.

To create the first admin, set **ADMIN_EMAIL** and **ADMIN_PASSWORD** in
**server/.env** to an unused email and a password of at least 12 characters. Restart
the server and use the regular sign-in form. The environment values create the
account on first startup. Changing the password there later does not reset it.

If you deploy the demo, serve the client, **/api**, and **/media** on one HTTPS
origin and set **CLIENT_ORIGIN** to that origin. Production cookies require HTTPS.
Serve the client's `index.html` for frontend paths such as `/videos/:id` so
direct links and reloads work. Route `/api` and `/media` before the frontend fallback.

Sign-in issues a seven-day signed JWT in an HttpOnly cookie. MongoDB stores a
hash of each issued token so logout can revoke it. Protected requests read the
current role from the user record. Existing accounts can sign in with their
current credentials. Users with a pre-JWT session need to sign in again.

## How it works

### The pipeline

Four steps, in `server/src/pipeline/steps/`:

| Step | File | What it does |
|---|---|---|
| 1 | `1-script.js` | Prompt → structured JSON scene list (narration + image prompt per scene) |
| 2 | `2-images.js` | One still image per scene |
| 3 | `3-voice.js`  | One narration clip per scene, duration measured with `ffprobe` |
| 4 | `4-assemble.js` | Ken Burns motion, burned-in captions, concat, mux |

The captions themselves are built in `pipeline/captions.js` — see below.

**Why audio is generated per scene, not as one file.** Each clip's measured
length is what decides how long its still image stays on screen. One combined
audio file would leave nothing to synchronise against.

### Visual styles

| Key | Look |
|---|---|
| `realistic` | Cinematic photography *(default)* |
| `stickman` | Simple black stick-figure doodles on white |
| `cartoon` | Flat 2D vector animation |
| `anime` | Cel-shaded |
| `render3d` | Stylised 3D render |
| `storybook` | Soft watercolour |

A style reaches the pipeline in **two** places, and it has to, or the output
fights itself:

- `scriptHint` steers what the script model *writes* as each scene's image
  prompt. Asking for stick figures while the model writes "shallow depth of
  field, 35mm" produces a muddle.
- `suffix` is appended at generation time, so the look holds even when the
  script model drifts or the offline writer is in use.

Add a style by adding one entry to `server/src/pipeline/styles.js`. The API,
the validation and the UI picker all read from that object.

### Why there is a job queue

A render takes one to four minutes. That is far longer than a browser or a
reverse proxy will hold an HTTP request open, so `POST /api/videos` returns
**202 Accepted** immediately with a job id, and the client polls
`GET /api/videos/:id` until the status is terminal.

The job *is* the video document in MongoDB — `status`, `progress`, `error` and
a `log` array all live on it. The worker claims jobs with a single
`findOneAndUpdate`, which is what makes it safe to run more than one worker
process later.

### Provider fallback

Each stage runs an ordered chain and falls through on failure:

```
SCRIPT_PROVIDERS=gemini,groq,openrouter,mock
IMAGE_PROVIDERS=cloudflare,pollinations,mock
VOICE_PROVIDERS=elevenlabs,sapi,mock
```

One mechanism covers three separate problems: a provider out of free quota, a
provider that is down, and a provider with no key configured yet.

> **Note on quota.** This falls back across *different providers*, never across
> multiple accounts of the same one. Rotating keys to get past a single
> vendor's rate limit breaks their terms of service and risks every linked
> account. Using a different vendor instead does not.

Add a new OpenAI-compatible vendor (Together, Cerebras, local Ollama) by adding
a config entry in `providers/script/index.js` — not a new file.

---

## Providers

| Stage | Provider | Key needed | Notes |
|---|---|---|---|
| Script | `groq` | `GROQ_API_KEY` | Free tier, fastest — runs first. **Verified working.** |
| Script | `gemini` | `GEMINI_API_KEY` | Free tier, native structured output. **Verified working.** |
| Script | `openrouter` | `OPENROUTER_API_KEY` | Has `:free` models |
| Script | `opencode` | `OPENCODE_API_KEY` | OpenCode Zen gateway, ~70 models. **Pay-as-you-go** |
| Script | `omniroute` | `OMNIROUTE_API_KEY` | Local gateway on port 20128; must be started first |
| Script | `ollama` | — | Local model, no quota, works offline. **Verified working.** |
| Script | `mock` | — | Offline template, deterministic |
| Image | `aihorde` | `AIHORDE_API_KEY` | Crowdsourced, free, ~300 models, per-style model choice. Async. **Verified working.** |
| Image | `huggingface` | `HUGGINGFACE_API_KEY` | FLUX.1-schnell on the HF router. **Unverified — no token yet** |
| Image | `cloudflare` | account id + token | Workers AI. Only ~5 images/day free — see below. |
| Image | `pollinations` | — | **Returned HTTP 402 as of 2026-12-02** — appears to require auth now |
| Image | `mock` | — | FFmpeg-drawn placeholder, fully offline |
| Voice | `elevenlabs` | `ELEVENLABS_API_KEY` | Best quality, **very small free tier**, see caveat below |
| Voice | `sapi` | — | Windows built-in TTS, offline, unlimited |
| Voice | `mock` | — | Correctly-timed silence, never fails |

### AI Horde — free, but priced in kudos

[AI Horde](https://aihorde.net) is a volunteer GPU pool: people donate
spare compute and you spend "kudos" to use it. Free, no daily reset, and
unlike every single-model API it exposes a few hundred community models —
so `anime` can run on an anime model and `realistic` on a photography one
instead of nudging one general model with prompt suffixes. That mapping
lives in `STYLE_MODELS` in `src/providers/image/aihorde.js`.

Three things make it unlike the other providers:

**It is asynchronous.** Submit, poll, then fetch. Roughly 30-45 seconds
per image depending on who is online, against a few seconds elsewhere.
The provider polls internally and cancels its own job if it gives up, so
a volunteer is not left rendering a result nobody collects.

**The size limit is on AREA, not edges.** Above 576x576 = 331,776 total
pixels, the horde requires the account to *already hold* the kudos for the
job, and a new account holds about 25. Measured directly: 448x768
(344k px) is refused, 384x640 (246k px) costs 10 kudos. So generate under
the cap and use the server-side `RealESRGAN_x4plus` pass — about 2 extra
kudos — to get back to 1536x2816, comfortably above the 1080x1920 output.

**Sizing has to be searched, not scaled.** Both edges must be multiples of
64, which at these small sizes is a coarse grid. Scaling 1350x2400 down
and rounding each edge lands on 384x768 — a 0.50 aspect against the 0.5625
requested, cropping away an eighth of the frame. The provider instead
searches the grid for the largest box within 5% of the target aspect,
which picks 384x704 at 3% error. Smaller aspect error is available
(320x576, 1.2%) but costs a third of the pixels, and diffusion models
degrade badly below their native resolution, so the extra pixels are worth
more than the last two points of aspect accuracy.

**Budget:** ~8-10 kudos per image, so ~25-30 for a three-scene video. A new
account's ~25 kudos is about one video. Kudos accrue slowly when idle;
running a worker earns them properly.

### Ollama — the provider that cannot run out

Every hosted free tier in this project has now failed at least once:
Cloudflare spent its neurons, ElevenLabs refused library voices, OpenCode
wanted credit, Pollinations stopped being keyless. For a class demo that is
the real risk — not that the code is wrong, but that a quota resets at the
wrong moment.

[Ollama](https://ollama.com) runs the model on this machine, so it has no
key, no quota, no rate limit, and works with the network unplugged. It sits
last in `SCRIPT_PROVIDERS` before `mock`: the final stop that still writes
a real script instead of filling in a template.

    ollama pull qwen3:4b-instruct

The trade-off is speed and quality. A 4B model on CPU takes roughly 30
seconds for three scenes (hence `OLLAMA_TIMEOUT_MS=180000`), and it is
noticeably weaker than the hosted models — in testing it produced the
confident sentence *"blue light travels faster and bounces off air
molecules"*, which is wrong about why the sky is blue. It is a safety net,
not a first choice. `gemma3:1b` was also tried and could not hold the JSON
format at all, aborting with a token-repeat error.

### OmniRoute

[OmniRoute](https://github.com/diegosouzapw/OmniRoute) is an
OpenAI-compatible gateway that also runs locally, by default on port 20128,
and fans out to many upstream providers behind one endpoint. Because it
speaks the OpenAI dialect it needs no new code — just the config entry in
`env.js`.

It is wired up but **unverified**: the gateway was not installed on the dev
machine when this was added, so every request fails with `fetch failed` and
the chain moves on. Start the gateway, then confirm with:

    curl http://127.0.0.1:20128/v1/models -H "Authorization: Bearer $OMNIROUTE_API_KEY"

Worth reading up on a gateway that proxies hundreds of providers before
depending on it, since some of those upstream free tiers have terms about
exactly this kind of access.

### OpenCode Zen

`https://opencode.ai/zen/v1` is one OpenAI-compatible endpoint in front of
roughly seventy models — Claude, GPT, Gemini, DeepSeek, Grok, Qwen, Mistral
and others — so it drops straight into the existing adapter. Set
`OPENCODE_MODEL` to any id from `GET /v1/models`.

Two things to know before relying on it:

- **It is pay-as-you-go.** With no credit every request returns HTTP 402
  (*"Insufficient balance"*), and the chain falls through to the next
  provider.
- **The `-free` models are not free over the API.** Ids ending in `-free`
  return HTTP 429: *"Free models work in OpenCode; subscribe to OpenCode Go
  to keep going."* They are reserved for the OpenCode app, and an OpenCode
  Go subscription does not cover API calls.

The catalogue also lists image models (`gemini-nano-banana-2.1`,
`grok-imagine-image-2.0`, `gpt-image-2.5-sunburst`) and video models
(`grok-imagine-video-1.5`). None are wired up yet — the image ones would be
a natural second vendor for `IMAGE_PROVIDERS` once the account has credit,
and would remove the Cloudflare daily-quota problem outright.

### Choosing a Cloudflare image model

Not all Workers AI image models take `width`/`height`, and it changes the output:

| Model | Aspect control | Notes |
|---|---|---|
| `@cf/black-forest-labs/flux-1-schnell` | **no** | **default** — ~77 neurons an image, but always 1024x1024 |
| `@cf/leonardo/lucid-origin` | yes | strong contrast, reads well on a phone; ~1,420 neurons an image |
| `@cf/leonardo/phoenix-1.0` | yes | softer, more muted; ~2,160 neurons an image |

`flux-1-schnell` rejects `width`/`height` outright and only emits squares, so
a 9:16 render has to crop away about 43% of the frame. The provider detects
the model family and sends the right payload either way, and for a non-square
frame it also appends a composition hint asking for a centred subject with
margin on all sides, so the crop takes empty space rather than the subject.
The hint is skipped when the target frame is itself square.

The SDXL models that most tutorials reference (`stable-diffusion-xl-base-1.0`,
`stable-diffusion-xl-lightning`) were **deprecated on 2026-11-20** and now
return HTTP 410. List what is actually live for your account with:

```bash
curl -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN"   "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/ai/models/search?per_page=200"
```

### Multiple Cloudflare accounts

The free allocation is **10,000 neurons per account per day**, resetting at
00:00 UTC. One ~5-scene video plus a little testing spends it.

Extra accounts use a numeric suffix and are tried in order:

```
CLOUDFLARE_ACCOUNT_ID=...    CLOUDFLARE_API_TOKEN=...
CLOUDFLARE_ACCOUNT_ID2=...   CLOUDFLARE_API_TOKEN2=...
```

An account that reports "out of neurons" is skipped for the rest of the day
rather than re-probed on every scene, and one whose token is rejected is
skipped for the run. `GET /api/meta` reports the state of each.

> Pooling free tiers across accounts is against most providers' terms and
> risks every linked account being closed at once — which during a demo
> would take all of them out together. A second vendor in `IMAGE_PROVIDERS`
> adds capacity without that exposure.

### Known issue: Cloudflare safety filter false positives

Some benign stickman prompts are rejected with `code 3030`, *"Input prompt
contains NSFW content"*. Observed on 2026-12-03: two scenes rejected on
three consecutive attempts, while a near-identical prompt passed four times
in a row. The trigger was **not** isolated before the daily quota ran out.

Current mitigation: one automatic retry, then fall through to the next
image provider. The word "childlike" was removed from the stickman style as
a precaution, but is **unconfirmed** as the cause.

**TODO:** with fresh quota, bisect the stickman suffix one clause at a time
to find the actual trigger.

### ElevenLabs on a free account

Two separate things block the free tier, and they produce different errors:

- **HTTP 402 `paid_plan_required`** — "Free users cannot use library voices via
  the API." The default voice id in `.env.example` is a Voice Library voice.
  Pick a voice from your own VoiceLab instead and set `ELEVENLABS_VOICE_ID`.
- **HTTP 401 `missing_permissions`** — API keys are scoped. A key without
  `voices_read` cannot list voices and one without `user_read` cannot report
  remaining quota. Regenerate the key with those scopes ticked.

Until that is sorted the chain falls through to `sapi`, so renders still
finish with narration.

### Budget warning: ElevenLabs

The free tier is on the order of ten minutes of audio **per month**, and every
test render spends from it. A single afternoon of iterating will exhaust it.

Develop with `sapi`, then switch to `elevenlabs` for the final render:

```bash
VOICE_PROVIDERS=sapi,mock          # while building
VOICE_PROVIDERS=elevenlabs,sapi    # for the demo
```

Check their current limits and licence terms before using output beyond
coursework.

---

## API

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/health` | Mongo + worker status |
| `GET` | `/api/meta` | Formats, toolchain, which providers are usable |
| `POST` | `/api/videos` | Queue a render → `202` + job id |
| `GET` | `/api/videos` | List |
| `GET` | `/api/videos?view=summary` | Library list without scene arrays or logs |
| `GET` | `/api/videos/:id` | Poll one job |
| `PATCH` | `/api/videos/:id` | Rename a finished video with `{ "title": "New title" }` |
| `POST` | `/api/videos/:id/retry` | Requeue a failed job |
| `POST` | `/api/videos/:id/cancel` | Stop a queued or active job and return its credit |
| `DELETE` | `/api/videos/:id` | Delete job and its media |

Generated media is served from `/media/<bucket>/<file>`.

---

## Project layout

```
server/
  src/
    config/env.js          all configuration, one place
    models/               User, Session and Video schemas
    providers/
      chain.js             the fallback runner
      script/ image/ voice/
    pipeline/
      worker.js            claim → run → save
      steps/               the four stages
      formats.js           9:16 and 16:9 presets
    storage/index.js       local disk now, R2 later
    routes/ controllers/
  scripts/sapi-tts.ps1     offline Windows TTS
client/
  src/
    main.jsx, App.jsx     React Router, sign-in and admin guards
    api/client.js          every server call
    hooks/usePolling.js    job watching
    components/
```

---

## Captions

Captions use the short-form style: two or three words on one line, bold
uppercase, white with a heavy outline, and a filled violet pill that jumps from
word to word as each one is spoken. They can be switched off per video — the
**Captions** toggle on the form, `subtitles` in the API body.

The build lives in `pipeline/captions.js`; the sizes, position and highlight
colour for each output format are in `pipeline/formats.js`.

**Timings are estimated, not measured.** There are no word-level timestamps to
work from — the voice step only measures each scene's total audio length with
`ffprobe`. That duration is shared out over the scene's words in proportion to
how long each takes to say: a fixed per-word cost plus one unit per letter,
plus a beat on punctuation. Narration is read at an even pace, and the pill
only has to land inside a word's own slot to read as synchronised. True
word-level timing needs a forced aligner, which is on the roadmap.

**Word widths come out of the font file.** Each word is its own `drawtext` at
an explicit `x`, because FFmpeg cannot tell one `drawtext` how wide the one
before it turned out to be. `utils/fontMetrics.js` is a small TrueType reader
that pulls real advances from the font's `hmtx` table. A generic metrics table
is 10% or more off, which is the difference between even word gaps with the
pill hugging its word, and both of them visibly nudged.

---

## Three FFmpeg gotchas worth knowing

All three cost real debugging time:

1. **Windows font paths must be escaped inside filters.**
   `C:\Windows\Fonts\arial.ttf` becomes `C\:/Windows/Fonts/arial.ttf`, or the
   filter parser reads `C:` as the start of a new option. Caption *text* is
   passed via `textfile=` so quotes and apostrophes never need escaping at all.

2. **Inside `drawbox`, `w`/`h` are the box's own dimensions, not the frame's.**
   The frame is `iw`/`ih`. Using `h` silently clamps the box to the top of the
   picture instead of placing it at the bottom. `captions.js` sidesteps this by
   working out every pill's geometry in Node and passing plain numbers.

3. **`drawtext`'s `y` is the top of that string's own ink, not a fixed line.**
   So `ETE` and `ÉTÉ` given the same `y` sit at different heights, and a
   caption line wobbles word to word. `y_align=baseline` fixes it, but it only
   exists from FFmpeg 7.0 and passing an unknown option is a hard error, so
   `drawtextSupportsYAlign()` probes for it once and falls back instead.

---

## Roadmap

- [ ] Background music track with ducking under narration
- [ ] Forced alignment for true word-level caption timing (it is estimated today)
- [ ] Cloudflare R2 storage driver
- [ ] Deployment (needs a container host — serverless cannot run FFmpeg)

## Troubleshooting

Run `npm run doctor` first. It reports FFmpeg, MongoDB, the caption font, and
which provider each stage will actually use.

| Symptom | Cause |
|---|---|
| Every video is a coloured gradient | No image key — `mock` is being used |
| No sound | `mock` voice provider; install a key or use `sapi` on Windows |
| `ECONNREFUSED 27017` | MongoDB is not running |
| Captions missing | No TTF font found; `doctor` will say so |
| Captions show but the highlight pill does not | The image behind it is the same violet; change `caption.highlight` in `formats.js` |
| Caption words unevenly spaced | Font metrics unreadable, so `fontMetrics.js` fell back to its generic table |
| Cloudflare `HTTP 410` | Model deprecated — list live models (see above) |
| Cloudflare `HTTP 400` width/height | Model does not accept dimensions; use a Leonardo model |
| ElevenLabs `HTTP 402` | Free tier cannot use Voice Library voices |
| ElevenLabs `HTTP 401` | API key missing `voices_read` / `user_read` scope |
| Cloudflare `HTTP 429` neurons | Daily free allocation (10,000 neurons) spent; resets 00:00 UTC |
| Pollinations `HTTP 402` | No longer keyless; use cloudflare or mock |
| Script provider `HTTP 404 ... no longer available` | **Retired model id, not a bad key** — see below |
| A provider you configured is never tried | `SCRIPT_PROVIDERS` in `.env` overrides the default chain |
| `ollama` times out | Model not pulled, or `OLLAMA_TIMEOUT_MS` too low for your CPU |

### Retired model ids look like broken keys

Both Gemini and Groq retire model ids every few months, and the failure is
easy to misread: the key is fine, the request is fine, but the id no longer
exists. Gemini is helpful about it —

    HTTP 404  This model models/gemini-2.0-flash is no longer available.
              Please update your code to use models/gemini-3.8-flash

Groq just says the model "does not exist or you do not have access to it",
which reads like a permissions problem. It usually is not. Ask the key what
it can actually reach:

    curl https://api.groq.com/openai/v1/models -H "Authorization: Bearer $GROQ_API_KEY"

The giveaway is the status code: **404 means the model is gone, 401/403 means
the key is wrong.** Worth checking the id before touching the key.

### Two layers of defaults

Every setting lives in two places: a default in `server/src/config/env.js`
and an optional override in `server/.env`. The override wins. Changing only
the default looks like it does nothing, which cost real debugging time here
with both `GEMINI_MODEL` and `SCRIPT_PROVIDERS`. When a change seems to have
no effect, grep `.env` for the name first.

Run `npm run test:providers` to hit every configured provider once and see
exactly which respond. It is frugal with ElevenLabs characters and prints the
remaining quota when the key can read it.
