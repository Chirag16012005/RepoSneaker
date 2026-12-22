from datetime import UTC, datetime
from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel

from app.config import get_settings


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: str
    version: str
    environment: str
    timestamp: str


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="RepoSneaker AI Service",
        description="Phase 0 health and configuration foundation for the Python AI service.",
        version=settings.version,
    )

    @app.get("/health", response_model=HealthResponse, tags=["health"])
    def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            service=settings.service_name,
            version=settings.version,
            environment=settings.env,
            timestamp=datetime.now(UTC).isoformat(),
        )

    return app


app = create_app()
