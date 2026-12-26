"""Reading the words off a photo with macOS, or with Tesseract on other systems.

It happens on this computer. The photo is never stored or sent on.
"""

import csv
import shutil
import subprocess
import sys
from array import array
from collections import defaultdict
from dataclasses import dataclass, replace
from io import BytesIO, StringIO
from itertools import pairwise
from statistics import linear_regression, median
from typing import Any

from PIL import (
    Image,
    ImageChops,
    ImageFilter,
    ImageOps,
    UnidentifiedImageError,
)

from budget_api.core.errors import AppError

MAX_PIXELS = 40_000_000
LONGEST_SIDE = 3000
SMALL = 1000  # pixels; enlarged first
MOST_TILT = 12  # degrees
SLOWEST = 45  # seconds
LEAST_SURE = 50  # percent; below this Tesseract is guessing at smudges
UNREADABLE = AppError(422, "unreadable", "That photo couldn't be read. Try again in better light.")


@dataclass(frozen=True)
class Word:
    """A piece of printed text. Positions are pixels from the top left."""

    text: str
    left: float
    right: float
    top: float
    bottom: float
    slope: float = 0.0  # how much its line falls per pixel to the right


def read_words(photo: bytes) -> list[Word]:
    if not can_scan():
        raise AppError(
            422, "no_scanner", "This server has no text reader installed. Enter the bill by hand."
        )
    try:
        image = Image.open(BytesIO(photo))
        if image.width * image.height > MAX_PIXELS:
            raise AppError(422, "too_big", "That photo is too large. Take a smaller one.")
        upright = ImageOps.exif_transpose(image).convert("RGB")
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError) as exc:
        raise AppError(422, "not_a_photo", "That file isn't a photo that can be read.") from exc
    upright.thumbnail((LONGEST_SIDE, LONGEST_SIDE))
    if sys.platform != "darwin":
        upright = clean(upright)
    buffer = BytesIO()
    upright.save(buffer, "PNG", compress_level=1)
    if sys.platform == "darwin":
        return _read_with_vision(buffer.getvalue(), upright.width, upright.height)
    return _read_with_tesseract(buffer.getvalue())


def tilt_of(photo: Image.Image) -> float:
    """Degrees to turn a photo so that its lines are level.

    Level text has a sharp step from paper to ink at the top and bottom of every line, so the
    right angle is the one where neighbouring rows of pixels differ most.
    """
    small = photo.convert("L")
    small.thumbnail((900, 900))
    # Only fine detail counts, so that shadows and the table's edge don't.
    ink = ImageChops.difference(small, small.filter(ImageFilter.GaussianBlur(6)))

    def contrast(angle: float) -> float:
        turned = ink.rotate(angle, Image.Resampling.BILINEAR)
        column = turned.convert("F").resize((1, turned.height), Image.Resampling.BOX)
        rows = array("f", column.tobytes())
        return sum((above - below) ** 2 for above, below in pairwise(rows))

    rough = max(range(-MOST_TILT, MOST_TILT + 1), key=contrast)
    return max((rough + step / 5 for step in range(-5, 6)), key=contrast)


def clean(photo: Image.Image) -> Image.Image:
    """Level black print on white, which Tesseract needs and Vision doesn't."""
    if max(photo.size) < SMALL:
        photo = photo.resize((photo.width * 2, photo.height * 2), Image.Resampling.LANCZOS)
    grey = photo.convert("L")
    # Taking away the light around each spot leaves the print, whatever the light was like.
    paper = grey.filter(ImageFilter.GaussianBlur(max(grey.size) / 60))
    ink = ImageOps.autocontrast(ImageChops.subtract(paper, grey), cutoff=(0, 0.5))
    level = ImageOps.invert(ink)
    angle = tilt_of(level)
    if abs(angle) < 0.3:
        return level
    return level.rotate(angle, Image.Resampling.BICUBIC, expand=True, fillcolor="white")


def can_scan() -> bool:
    return sys.platform == "darwin" or shutil.which("tesseract") is not None


def _read_with_tesseract(png: bytes) -> list[Word]:
    command = ["tesseract", "stdin", "stdout", "-l", "eng", "--psm", "11", "--dpi", "300", "tsv"]
    try:
        done = subprocess.run(  # noqa: S603  (nothing from the user is in the command)
            command, input=png, capture_output=True, check=True, timeout=SLOWEST
        )
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
        raise UNREADABLE from exc
    return words_from_tsv(done.stdout.decode())


def words_from_tsv(table: str) -> list[Word]:
    """Tesseract's words. It gives upright boxes, so the tilt comes from how its lines fall."""
    lines: dict[tuple[str, ...], list[Word]] = defaultdict(list)
    for row in csv.DictReader(StringIO(table), delimiter="\t", quoting=csv.QUOTE_NONE):
        text = (row["text"] or "").strip()
        if not text or float(row["conf"]) < LEAST_SURE:
            continue
        left, top = float(row["left"]), float(row["top"])
        right, bottom = left + float(row["width"]), top + float(row["height"])
        line = (row["block_num"], row["par_num"], row["line_num"])
        lines[line].append(Word(text, left, right, top, bottom))
    slopes = []
    for words in lines.values():
        centres = [((w.left + w.right) / 2, (w.top + w.bottom) / 2) for w in words]
        if len(words) > 1 and centres[-1][0] - centres[0][0] > words[0].bottom - words[0].top:
            slopes.append(linear_regression(*zip(*centres, strict=True)).slope)
    tilt = median(slopes) if slopes else 0.0
    return [replace(word, slope=tilt) for words in lines.values() for word in words]


def _read_with_vision(png: bytes, width: int, height: int) -> list[Word]:
    import Vision  # only exists on a Mac

    request: Any = Vision.VNRecognizeTextRequest.alloc().init()
    request.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
    request.setRecognitionLanguages_(["en-US"])
    request.setUsesLanguageCorrection_(False)  # it would "correct" prices and dish names
    handler: Any = Vision.VNImageRequestHandler.alloc().initWithData_options_(png, None)
    done, _ = handler.performRequests_error_([request], None)
    if not done:
        raise UNREADABLE
    words = []
    for found in request.results() or []:
        # Vision counts from the bottom left, in fractions of the photo.
        start, end, below = found.topLeft(), found.topRight(), found.bottomLeft()
        run = (end.x - start.x) * width
        words.append(
            Word(
                text=str(found.topCandidates_(1)[0].string()),
                left=start.x * width,
                right=end.x * width,
                top=(1 - start.y) * height,
                bottom=(1 - below.y) * height,
                slope=(start.y - end.y) * height / run if run > 0 else 0.0,
            )
        )
    return words
