"""Structured JSON logging, correlation ID context, and error taxonomy."""

import contextvars
import json
import logging
import sys
from datetime import datetime, timezone
from typing import Any, Dict

correlation_id_var: contextvars.ContextVar[str] = contextvars.ContextVar("correlation_id", default="-")


class AppError(Exception):
    code = "APP_ERROR"
    status_code = 500

    def __init__(self, message: str, *, details: Dict[str, Any] | None = None):
        super().__init__(message)
        self.message = message
        self.details = details or {}


class DataQualityError(AppError):
    code = "DATA_QUALITY_ERROR"
    status_code = 422


class AuthError(AppError):
    code = "AUTH_ERROR"
    status_code = 401


class JobConflictError(AppError):
    code = "JOB_CONFLICT"
    status_code = 409


class ProviderUnavailableError(AppError):
    code = "PROVIDER_UNAVAILABLE"
    status_code = 503


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: Dict[str, Any] = {
            "ts": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "correlation_id": correlation_id_var.get(),
            "msg": record.getMessage(),
        }
        if hasattr(record, "extra_fields") and isinstance(record.extra_fields, dict):
            payload.update(record.extra_fields)
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)


def configure_logging(level: str = "INFO") -> logging.Logger:
    logger = logging.getLogger("sinyalbei")
    if not logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(JsonFormatter())
        logger.addHandler(handler)
        logger.propagate = False
    logger.setLevel(getattr(logging, level.upper(), logging.INFO))
    return logger


logger = configure_logging()


def log_event(event: str, *, level: str = "INFO", **fields: Any) -> None:
    log_fn = getattr(logger, level.lower(), logger.info)
    log_fn(event, extra={"extra_fields": fields})
