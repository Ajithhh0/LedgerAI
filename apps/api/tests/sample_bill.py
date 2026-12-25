"""A made-up restaurant bill. Run this file to rebuild the photo the browser tests upload."""

from datetime import date
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROWS = [
    ("SAMPLE KITCHEN", "", "", ""),
    ("12 Test Road, Sampletown", "", "", ""),
    ("GSTIN: 00XXXXX0000X0XX", "", "", ""),
    ("Bill No: 1043   Table: 7", "", "", ""),
    ("Date: {date}", "", "", ""),
    ("Item", "Qty", "Rate", "Amount"),
    ("Paneer Tikka", "1", "280.00", "280.00"),
    ("Butter Naan", "4", "45.00", "180.00"),
    ("Veg Biryani", "2", "220.00", "440.00"),
    ("Lime Soda", "2", "50.00", "100.00"),
    ("Sub Total", "", "", "1,000.00"),
    ("CGST 2.5%", "", "", "25.00"),
    ("SGST 2.5%", "", "", "25.00"),
    ("Grand Total", "", "", "1,050.00"),
    ("Thank you, visit again", "", "", ""),
]


def draw_bill(billed_on: date, tilt: float = 1.5) -> bytes:
    font = ImageFont.load_default(34)
    image = Image.new("RGB", (900, 80 + 66 * len(ROWS)), "#f6f3ec")
    draw = ImageDraw.Draw(image)
    for number, (name, *columns) in enumerate(ROWS):
        y = 40 + number * 66
        draw.text((50, y), name.format(date=billed_on.strftime("%d/%m/%Y")), "#222222", font)
        for text, right in zip(columns, (470, 640, 850), strict=True):
            draw.text((right - draw.textlength(text, font), y), text, "#222222", font)
    buffer = BytesIO()
    image.rotate(tilt, expand=True, fillcolor="#777777").save(buffer, "JPEG", quality=85)
    return buffer.getvalue()


if __name__ == "__main__":
    target = Path(__file__).parents[2] / "web/e2e/sample-bill.jpg"
    target.write_bytes(draw_bill(date(2026, 12, 20)))
