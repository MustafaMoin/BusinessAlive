FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
# /app stays writable for the SQLite fallback used when PRIMARY_DATABASE_URL is not set.
RUN useradd --system --uid 10001 --no-create-home app && chown app /app
USER app
EXPOSE 8081
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8081}"]
