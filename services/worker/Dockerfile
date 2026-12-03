# Build context: ./services (worker reuses the continuity app package: models, config, primary client)
FROM python:3.12-slim
WORKDIR /srv
COPY continuity/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
COPY continuity/app ./continuity/app
COPY worker/worker.py ./worker.py
ENV PYTHONUNBUFFERED=1
RUN useradd --system --uid 10001 --no-create-home app
USER app
CMD ["python", "worker.py"]
