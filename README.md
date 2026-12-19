# Remix

Remix is a mobile-first dark-mode web app and Capacitor Android shell. With an empty backend URL, its built-in Web Audio engine renders a genre-specific effects chain on-device and exports uncompressed 16-bit PCM WAV. Audio stays on the device in this mode. This is audio DSP rather than AI stem generation or a new arrangement. Enter a backend URL to switch to cloud processing and job polling.

## Web and Android

The backend URL is optional and saved in this device's `localStorage`. Leave it blank for the built-in local engine; enter an HTTP(S) URL to use a backend. No API key is stored in the frontend. The backend must allow the app's origin through `CORS_ORIGINS`.
For Android, the build config permits cleartext HTTP only for `127.0.0.1` and `localhost` so a backend running in Termux on the same device can be used. Use HTTPS for remote backends.

```sh
npm ci
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
```

The GitHub Actions workflow builds the same debug APK on every push and uploads it as the `remix-debug-apk` artifact. The Android project is generated in CI and is intentionally not checked in.

Run the local engine unit tests with `npm test`. On-device rendering uses `OfflineAudioContext`; exceptionally long audio is limited to 15 minutes to avoid exhausting mobile memory.

## Backend

Build and run with Docker:

```sh
docker build -t remix-backend ./backend
docker run --rm -p 8000:8000 -v remix-jobs:/data/jobs \
  -e MODE=demucs \
  -e REMIX_HOOK_URL=https://your-audio-transformation-service.example/remix \
  remix-backend
```

The API accepts `POST /api/remix` as multipart fields `audio`, `target_genre`, and `prompt`, then returns a job ID. Poll `GET /api/jobs/{job_id}`. Output files are served under the `outputs` URLs once available. The WAV export is normalized to uncompressed 16-bit PCM.

### Adapters

- `MODE=musicgpt` uses `MUSICGPT_API_URL` as the provider's multipart remix endpoint and `MUSICGPT_API_KEY` as a bearer token. The endpoint accepts `audio`, `target_genre`, and `prompt`; its JSON response includes `job_id`. It can include `status_url` (otherwise the adapter polls `jobs/{job_id}` relative to the endpoint). A completed response includes `remix_url` or `audio_url`, with optional `vocals_url` and `instrumental_url`. The provider must serve status and audio URLs on the same host as the configured endpoint.
- `MODE=demucs` runs `htdemucs` stem separation, then posts the original, vocals, instrumental, genre, and prompt to `REMIX_HOOK_URL`. The hook must perform the actual genre transformation and return JSON with a `remix_url` on the same host. Demucs separates stems; it does not itself transform genres. If the hook is not configured or does not return real audio, the job reports an error rather than presenting unchanged or fabricated audio as a remix.

Jobs and source audio are stored beneath `JOB_STORAGE_DIR` (default `/data/jobs`). Job status is held in process memory; use one backend process and durable storage for this starter implementation. Set `CORS_ORIGINS` to a comma-separated list of trusted web origins (default `*`) and `MAX_UPLOAD_MB` to adjust the upload limit (default `200`).

## Environment variables

- `MODE`
- `MUSICGPT_API_URL`
- `MUSICGPT_API_KEY`
- `REMIX_HOOK_URL`
- `JOB_STORAGE_DIR`
- `MAX_UPLOAD_MB`
- `CORS_ORIGINS`
