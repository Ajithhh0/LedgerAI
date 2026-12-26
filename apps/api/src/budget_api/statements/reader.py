"""From an uploaded PDF to a parsed statement. Works in memory; nothing is kept."""

from collections.abc import Callable
from io import BytesIO

import pdfplumber
from pdfminer.pdfdocument import PDFPasswordIncorrect

from budget_api.core.errors import AppError
from budget_api.statements.parsers import federal_bank, icici_card, sbi_card
from budget_api.statements.parsers.base import Statement

# Each knows its own statements by sight, and how to read them.
PARSERS: tuple[tuple[Callable[[str], bool], Callable[[str], Statement]], ...] = (
    (sbi_card.recognises, sbi_card.parse),
    (federal_bank.recognises, federal_bank.parse),
    (icici_card.recognises, icici_card.parse),
)
MAX_PAGES = 40


def read_statement(file: bytes, password: str) -> Statement:
    text = _text(file, password)
    for recognises, parse in PARSERS:
        if recognises(text):
            return parse(text)
    raise AppError(422, "unsupported", "This isn't a statement the app can read yet.")


def _text(file: bytes, password: str) -> str:
    try:
        with pdfplumber.open(BytesIO(file), password=password) as pdf:
            if len(pdf.pages) > MAX_PAGES:
                raise AppError(422, "too_long", "That file has too many pages for a statement.")
            return "\n".join(page.extract_text() for page in pdf.pages)
    except AppError:
        raise
    except Exception as exc:
        # The library wraps its own errors, and a damaged file can fail in many ways.
        if any(isinstance(error, PDFPasswordIncorrect) for error in (exc, *exc.args)):
            if password:
                raise AppError(422, "wrong_password", "That password didn't open it.") from exc
            raise AppError(422, "password_needed", "This file needs its password.") from exc
        raise AppError(422, "not_a_pdf", "That file couldn't be opened as a PDF.") from exc
