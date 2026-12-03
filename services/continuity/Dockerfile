FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY alembic ./alembic
COPY alembic.ini .
ENV PYTHONUNBUFFERED=1
# Run as an unprivileged user.
RUN useradd --system --uid 10001 --no-create-home app
USER app
EXPOSE 8080
# Apply migrations, then serve. Seeding is a separate explicit step (python -m app.seed).
# PORT is set by most hosting platforms; uvicorn trusts X-Forwarded-For only from FORWARDED_ALLOW_IPS.
CMD ["sh", "-c", "python -m app.db.migrate && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080}"]
