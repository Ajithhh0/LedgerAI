"""A made-up SBI Card statement. Run this file to rebuild the copy the browser tests upload."""

from pathlib import Path

from fpdf import FPDF
from fpdf.enums import AccessPermission

ROWS = """GSTIN of SBI Card : 00XXXXX0000X0XX Tax Invoice
ASHA SAMPLE Credit Card Number
XXXX XXXX XXXX XX42
*Total Amount Due
2,868.00
**Minimum Amount Due
STMT No. : X000 1,250.00
Credit Limit Cash Limit Statement Date
50,000.00 10,000.00 15 Dec 2026
Available Credit Limit Available Cash Limit Payment Due Date
40,000.00 10,000.00 04 Jan 2027
ACCOUNT SUMMARY
2,000.00 2,100.00 11,800.00 168.00 11,868.00
02 Dec 26 PAYMENT RECEIVED 000UP0000000001 2,000.00 C
05 Dec 26 MANUFACTURER CASHBACK CR 100.00 C
15 Dec 26 FP EMI 01/10(EXCL TAX 10.00) 1,100.00 M
15 Dec 26 INTEREST ON EMI 100.00 D
15 Dec 26 LATE FEE 50.00 D
IGST DB @ 18.00% 18.00 D
TRANSACTIONS FOR ASHA SAMPLE
20 Nov 26 SWIGGY PVT LTD IN 250.00 D
20 Nov 26 SWIGGY PVT LTD IN 250.00 D
22 Nov 26 #CROMA IN 10,000.00 D
23 Nov 26 TRANSFER TO MERCHANT EMI 10,000.00
01 Dec 26 SAMPLE FUEL STATION IN 500.00 D
03 Dec 26 RAVI KUMAR IN 800.00 D""".splitlines()


def sample_pdf(rows: list[str] = ROWS, password: str = "") -> bytes:
    pdf = FPDF()
    pdf.add_page()
    pdf.set_font("Helvetica", size=9)
    for row in rows:
        pdf.cell(text=row, new_x="LMARGIN", new_y="NEXT")
    if password:
        pdf.set_encryption("owner", password, permissions=AccessPermission.none())
    return bytes(pdf.output())


if __name__ == "__main__":
    target = Path(__file__).parents[2] / "web/e2e/sample-statement.pdf"
    target.write_bytes(sample_pdf())
