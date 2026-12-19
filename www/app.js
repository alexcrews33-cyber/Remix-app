"use strict";

const form = document.querySelector("#remix-form");
const fileInput = document.querySelector("#audio-file");
const backendInput = document.querySelector("#backend-url");
const promptInput = document.querySelector("#prompt");
const generateButton = document.querySelector("#generate-button");
const statusMessage = document.querySelector("#status-message");
const uploadZone = document.querySelector("#upload-zone");
const uploadTitle = document.querySelector("#upload-title");
const uploadHint = document.querySelector("#upload-hint");
const originalPlayer = document.querySelector("#original-player");
const originalAudio = document.querySelector("#original-audio");
const originalName = document.querySelector("#original-name");
const resultPanel = document.querySelector("#result-panel");
const remixAudio = document.querySelector("#remix-audio");
const downloadButton = document.querySelector("#download-button");
const MAX_FILE_BYTES = 200 * 1024 * 1024;
const POLL_INTERVAL_MS = 2000;
const MAX_POLL_DURATION_MS = 30 * 60 * 1000;
let selectedGenre = "Country-Pop";
let originalObjectUrl = null;
let activeRemixObjectUrl = null;

backendInput.value = localStorage.getItem("remix.backendUrl") || "";

backendInput.addEventListener("change", saveBackendUrl);
backendInput.addEventListener("blur", saveBackendUrl);
fileInput.addEventListener("change", () => selectFile(fileInput.files?.[0]));

for (const chip of document.querySelectorAll(".genre-chip")) {
  chip.addEventListener("click", () => {
    selectedGenre = chip.dataset.genre;
    for (const option of document.querySelectorAll(".genre-chip")) {
      const selected = option === chip;
      option.classList.toggle("selected", selected);
      option.setAttribute("aria-pressed", String(selected));
    }
  });
}

uploadZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  uploadZone.classList.add("dragging");
});
uploadZone.addEventListener("dragleave", () => uploadZone.classList.remove("dragging"));
uploadZone.addEventListener("drop", (event) => {
  event.preventDefault();
  uploadZone.classList.remove("dragging");
  const file = event.dataTransfer?.files?.[0];
  if (!file) return;
  const transfer = new DataTransfer();
  transfer.items.add(file);
  fileInput.files = transfer.files;
  selectFile(file);
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = fileInput.files?.[0];
  const backendUrl = normalizeBackendUrl(backendInput.value);
  if (!file) return showMessage("Choose an audio file to continue.", true);
  if (!backendUrl) return showMessage("Enter the URL of your Remix backend first.", true);
  if (!validateFile(file)) return;

  const body = new FormData();
  body.append("audio", file, file.name);
  body.append("target_genre", selectedGenre);
  body.append("prompt", promptInput.value.trim());

  setBusy(true);
  resultPanel.classList.add("hidden");
  showMessage("Uploading your track…");
  try {
    const response = await fetch(`${backendUrl}/api/remix`, { method: "POST", body });
    const job = await readJsonResponse(response);
    if (!job.job_id) throw new Error("The backend did not return a job ID.");
    showMessage("Your track is in the queue…");
    const finished = await pollJob(backendUrl, job.job_id);
    const remixUrl = resolveApiUrl(backendUrl, finished.outputs?.remix);
    if (!remixUrl) throw new Error("The job completed without a remix WAV.");
    setAudioSource(remixAudio, remixUrl);
    document.querySelector("#remix-name").textContent = `${selectedGenre} remix`;
    downloadButton.href = remixUrl;
    downloadButton.download = "remix.wav";
    resultPanel.classList.remove("hidden");
    resultPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    showMessage("Your remix is ready. Download the WAV or listen here.");
  } catch (error) {
    showMessage(error.message || "Remix generation failed.", true);
  } finally {
    setBusy(false);
  }
});

function saveBackendUrl() {
  const value = backendInput.value.trim();
  if (!value) {
    localStorage.removeItem("remix.backendUrl");
    return;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Invalid URL");
    localStorage.setItem("remix.backendUrl", url.origin + url.pathname.replace(/\/+$/, ""));
  } catch {
    showMessage("Use a valid HTTP or HTTPS backend URL.", true);
  }
}

function normalizeBackendUrl(value) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function selectFile(file) {
  if (!file || !validateFile(file)) return;
  if (originalObjectUrl) URL.revokeObjectURL(originalObjectUrl);
  originalObjectUrl = URL.createObjectURL(file);
  uploadTitle.textContent = file.name;
  uploadHint.textContent = `${formatBytes(file.size)} · ready to remix`;
  originalName.textContent = file.name;
  setAudioSource(originalAudio, originalObjectUrl);
  originalPlayer.classList.remove("hidden");
  resultPanel.classList.add("hidden");
  showMessage("Your original stays yours. Only send audio to a backend you trust.");
}

function validateFile(file) {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (!["wav", "mp3"].includes(extension)) {
    showMessage("Choose a WAV or MP3 file.", true);
    return false;
  }
  if (file.size === 0 || file.size > MAX_FILE_BYTES) {
    showMessage("Choose a non-empty audio file smaller than 200 MB.", true);
    return false;
  }
  return true;
}

async function pollJob(baseUrl, jobId) {
  const startedAt = Date.now();
  let latestStatus = "";
  while (Date.now() - startedAt < MAX_POLL_DURATION_MS) {
    await new Promise((resolve) => window.setTimeout(resolve, POLL_INTERVAL_MS));
    const response = await fetch(`${baseUrl}/api/jobs/${encodeURIComponent(jobId)}`);
    const job = await readJsonResponse(response);
    if (job.status !== latestStatus) {
      latestStatus = job.status;
      showMessage(statusLabel(job.status));
    }
    if (job.status === "done") return job;
    if (job.status === "error") throw new Error(job.error || "The backend could not generate this remix.");
  }
  throw new Error("This remix is taking longer than expected. Check the backend for job status.");
}

function statusLabel(status) {
  const labels = {
    queued: "Your track is in the queue…",
    separating: "Separating the parts of your track…",
    remixing: "Building the new genre arrangement…",
    mixing: "Preparing your WAV export…",
    done: "Your remix is ready.",
  };
  return labels[status] || "Working on your remix…";
}

async function readJsonResponse(response) {
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`The backend returned an unreadable response (${response.status}).`);
  }
  if (!response.ok) {
    const detail = typeof data.detail === "string" ? data.detail : "The backend request failed.";
    throw new Error(detail);
  }
  return data;
}

function resolveApiUrl(baseUrl, path) {
  if (!path) return "";
  try {
    const url = new URL(path, `${baseUrl}/`);
    const baseOrigin = new URL(baseUrl).origin;
    if (url.origin !== baseOrigin) throw new Error("The backend returned an unsafe file URL.");
    return url.href;
  } catch (error) {
    throw new Error(error.message || "The backend returned an invalid file URL.");
  }
}

function setAudioSource(audio, source) {
  if (audio === remixAudio && activeRemixObjectUrl) URL.revokeObjectURL(activeRemixObjectUrl);
  audio.src = source;
  audio.load();
  if (audio === remixAudio && source.startsWith("blob:")) activeRemixObjectUrl = source;
}

function setBusy(busy) {
  generateButton.disabled = busy;
  generateButton.innerHTML = busy
    ? '<span class="spinner" aria-hidden="true"></span> Creating your remix…'
    : '<span>✦</span> Generate remix <span class="button-arrow">↗</span>';
}

function showMessage(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle("error", isError);
}

function formatBytes(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
}
