FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    JOB_STORAGE_DIR=/data/jobs \
    MODE=demucs

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libsndfile1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN python -m pip install --no-cache-dir --upgrade pip && \
    python -m pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch torchaudio && \
    python -m pip install --no-cache-dir -r requirements.txt
COPY . .
RUN mkdir -p /data/jobs
EXPOSE 8000
VOLUME ["/data/jobs"]
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000"]
