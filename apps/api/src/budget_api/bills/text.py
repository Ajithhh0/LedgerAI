"""Reading the words off a photo, on this computer. The photo is never stored or sent on."""

import sys
from dataclasses import dataclass
from io import BytesIO
from typing import Any

from PIL import Image, ImageOps, UnidentifiedImageError

from budget_api.core.errors import AppError

MAX_PIXELS = 40_000_000
LONGEST_SIDE = 3000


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
    if sys.platform != "darwin":
        raise AppError(
            422, "no_scanner", "Scanning needs the server to run on a Mac. Enter the bill by hand."
        )
    try:
        image = Image.open(BytesIO(photo))
        if image.width * image.height > MAX_PIXELS:
            raise AppError(422, "too_big", "That photo is too large. Take a smaller one.")
        upright = ImageOps.exif_transpose(image).convert("RGB")
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError) as exc:
        raise AppError(422, "not_a_photo", "That file isn't a photo that can be read.") from exc
    upright.thumbnail((LONGEST_SIDE, LONGEST_SIDE))
    buffer = BytesIO()
    upright.save(buffer, "PNG", compress_level=1)
    return _recognise(buffer.getvalue(), upright.width, upright.height)


def _recognise(png: bytes, width: int, height: int) -> list[Word]:
    import Vision  # only exists on a Mac

    request: Any = Vision.VNRecognizeTextRequest.alloc().init()
    request.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
    request.setRecognitionLanguages_(["en-US"])
    request.setUsesLanguageCorrection_(False)  # it would "correct" prices and dish names
    handler: Any = Vision.VNImageRequestHandler.alloc().initWithData_options_(png, None)
    done, _ = handler.performRequests_error_([request], None)
    if not done:
        raise AppError(422, "unreadable", "That photo couldn't be read. Try again in better light.")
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
