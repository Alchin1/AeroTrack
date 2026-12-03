# Production image for the AeroTrack API (long-running host with background ingestion).
FROM python:3.13-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    AEROTRACK_ENVIRONMENT=production \
    AEROTRACK_INGEST_MODE=background \
    AEROTRACK_TRUST_PROXY_HEADERS=true

WORKDIR /srv
RUN useradd --create-home --uid 10001 aerotrack
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY app ./app

USER aerotrack
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health').status == 200 else 1)"
# A single worker owns background ingestion; scale out with Redis + extra instances.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
