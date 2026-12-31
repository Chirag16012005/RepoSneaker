from collections.abc import Iterator
from contextlib import contextmanager

import psycopg
from pgvector.psycopg import register_vector
from psycopg.rows import dict_row

from app.config import get_settings


@contextmanager
def get_db_connection(database_url: str | None = None) -> Iterator[psycopg.Connection]:
    """Open a PostgreSQL connection with dict rows and pgvector registered when present."""
    url = database_url or get_settings().database_url
    if not url:
        raise RuntimeError("DATABASE_URL is not configured for ai-service")

    conn = psycopg.connect(url, row_factory=dict_row, connect_timeout=5)
    try:
        try:
            register_vector(conn)
        except Exception:
            # Allow health/non-vector queries even before migrations create the vector type.
            conn.rollback()
        yield conn
    finally:
        conn.close()


def check_database_health() -> tuple[bool, str]:
    settings = get_settings()
    if not settings.database_url:
        return False, "DATABASE_URL not configured"
    try:
        with get_db_connection(settings.database_url) as conn, conn.cursor() as cur:
            cur.execute("SELECT 1")
            cur.fetchone()
        return True, "connected"
    except Exception as exc:
        return False, "Database connection failed"
