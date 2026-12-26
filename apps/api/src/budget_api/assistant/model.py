"""Talking to a language model through Ollama, which by default runs on this same computer."""

import json
from typing import Literal
from urllib.parse import urlsplit

import httpx

from budget_api.core.config import get_settings
from budget_api.core.errors import AppError

# The first question after a while has to load the model, which takes several seconds.
PATIENCE = 50.0
Status = Literal["ready", "no_model", "unreachable"]


def status() -> Status:
    settings = get_settings()
    try:
        answer = httpx.get(f"{settings.ai_url}/api/tags", timeout=2).raise_for_status().json()
        names = {item["name"] for item in answer["models"]}
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        return "unreachable"
    return "ready" if names & {settings.ai_model, f"{settings.ai_model}:latest"} else "no_model"


def elsewhere() -> str | None:
    """The computer the model runs on, unless it's this one."""
    host = urlsplit(get_settings().ai_url).hostname
    return None if host in {None, "localhost", "127.0.0.1", "::1"} else host


def ask(system: str, question: str, answers: dict[str, list[str] | None]) -> dict[str, str]:
    """Ask for one text per key, each from a list of choices if there is one."""
    settings = get_settings()
    body = {
        "model": settings.ai_model,
        "stream": False,
        "format": {
            "type": "object",
            "properties": {
                key: {"type": "string"} | ({"enum": choices} if choices else {})
                for key, choices in answers.items()
            },
            "required": list(answers),
        },
        "options": {"temperature": 0, "num_ctx": 4096},
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": question},
        ],
    }
    try:
        reply = httpx.post(f"{settings.ai_url}/api/chat", json=body, timeout=PATIENCE)
        found = json.loads(reply.raise_for_status().json()["message"]["content"])
        return {key: value for key, value in found.items() if isinstance(value, str)}
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError) as error:
        raise AppError(503, "ai_unavailable", "The AI didn't answer. Try again later.") from error
