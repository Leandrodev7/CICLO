FROM python:3.13.14-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHON_DOTENV_DISABLED=1

WORKDIR /opt/macchina

COPY backend/requirements-linux.lock ./requirements-linux.lock
RUN python -m pip install --no-cache-dir --require-hashes --only-binary=:all: \
    -r requirements-linux.lock

COPY backend/app ./backend/app
COPY backend/migrations ./backend/migrations
COPY backend/alembic.ini ./backend/alembic.ini
COPY frontend ./frontend

WORKDIR /opt/macchina/backend
USER 10001:10001
EXPOSE 8000

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]
