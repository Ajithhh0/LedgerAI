"""Made-up statements. Run this file to rebuild the copies the browser tests upload."""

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
03 Dec 26 RAVI KUMAR IN 800.00 D
MERCHANT EMI(10 MONTHS)(Dec.'26) Sep 27 10000.00 1100.00(1000.00+100.00)""".splitlines()


BANK_ROWS = """Name : ASHA SAMPLE Branch Name : Sampletown
Address Last Updated On : 01/01/2026 Account Number : 00000100001234
Statement of Account for the period 2026-11-25 to 2026-12-10
Date Value Date Particulars Tran ID Cheque Details Withdrawals Deposits Balance
Opening Balance 1000.00 Cr
25-NOV-2026 25-NOV-2026 NFT/SAMPLE EMPLOYER FT S1000001 40000.00 41000.00 Cr
/IN00000000000001/SOME BANK
26-NOV-2026 26-NOV-2026 UPIOUT/600000000001 TFR S1000002 300.00 40700.00 Cr
/samplesupermarket.1@okax/5411
26-NOV-2026 26-NOV-2026 UPIOUT/600000000002/paytm. TFR S1000003 30.00 40670.00 Cr
s1sample@pty/NO REM/5812
27-NOV-2026 27-NOV-2026 UPIOUT/600000000003/paytm. TFR S1000004 30.00 40640.00 Cr
s1sample@pty/NO REM/5812
28-NOV-2026 28-NOV-2026 UPIOUT/600000000004 TFR S1000005 1.00 40639.00 Cr
/somebroker@hdfcbank/UP/7413
28-NOV-2026 28-NOV-2026 UPIOUT/600000000004 TFR S1000006 1.00 40640.00 Cr
/UPI3SampleZuA/7413
01-DEC-2026 01-DEC-2026 UPIOUT/600000000005 TFR S1000007 12000.00 28640.00 Cr
/samplelandlord@oksbi/UPI/0000
The Federal Bank Ltd. Corporate Office: Federal Towers
Page 1 of 2
02-DEC-2026 02-DEC-2026 TO ATM/600000000006/SAMPLE TFR S1000008 2000.00 26640.00 Cr
ROAD BR \\SAMPLETOWN
03-DEC-2026 03-DEC-2026 UPIOUT/600000000007 TFR S1000009 600.00 26040.00 Cr
/upiswiggy@icici/NO REM/5812
04-DEC-2026 04-DEC-2026 UPI IN/600000000008/samplefriend TFR S1000010 200.00 26240.00 Cr
@okicici/UPI/0000
05-DEC-2026 05-DEC-2026 CHRG/MOB ALERT/NOV26 TFR S1000011 1.50 26238.50 Cr
06-DEC-2026 06-DEC-2026 POS/600009 TFR S1000012 1500.00 24738.50 Cr
/SAMPLETOWN
CIT\\SAMPLE BOOKS/17:41
GRAND TOTAL 16462.50 40201.00
The Federal Bank Ltd. Corporate Office: Federal Towers""".splitlines()


ICICI_ROWS = """VIEW CURRENT STATEMENT
My Credit Card Details for ASHA SAMPLE-400000******0042
Card Holder Name ASHA SAMPLE Card Type primary
Available Credit Limit INR 0 Total Credit Limit INR 0
Available Cash Limit INR 0 Total Cash Limit INR 0
Total Amount Due INR 0 Purchases and Other Charges INR 3405.9
Cash Advances INR 0 Payments and Other Credits INR 1300.07
Statement Date 20-12-2026 Previous Balance INR 1250.07
Statement Period 21-11-2026 TO 20-12-2026
Transaction Details
Transaction Date Details Amount (INR) Reward Points Reference Number
18-12-2026 RAZ*Swiggy - 206 Dr. 2 10000000001
Sampletown ST
17-12-2026 Sample Hypermarket, 705.1 Dr. 7 10000000002
SAMPLETOWN, IN
17-12-2026 SAMPLE APPS -SAMPLETOWN 1 95 Dr. 1 10000000003
16-12-2026 SAMPLE CORNER 2,299.8 Dr. 8 10000000004
STORE -
SAMPLETOWN
05-12-2026 BBPS Payment received 1250.07 Cr. 0 10000000005
04-12-2026 REFUND FROM SHOP 50 Cr. -1 10000000006""".splitlines()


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
    target = Path(__file__).parents[2] / "web/e2e"
    (target / "sample-card-statement.pdf").write_bytes(sample_pdf())
    (target / "sample-icici-statement.pdf").write_bytes(sample_pdf(ICICI_ROWS))
    (target / "sample-bank-statement.pdf").write_bytes(sample_pdf(BANK_ROWS))
