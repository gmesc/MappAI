"""Genera le schede A4 MappAI per stampa fronte-retro sul lato lungo."""
import json
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "output/pdf"
FONT = "AtkinsonHyperlegibleBold"
W, H = A4
CELL = 20.5 * mm


def lettere(pdf, retro):
    cap = pdfmetrics.getFont(FONT).face.capHeight * 31 / 1000
    for lato, lettera in enumerate("ADCB" if retro else "ABCD"):
        raggio = (W if lato % 2 else H) / 2
        base = raggio - 8 * mm - cap if retro else 83.3 * mm
        pdf.saveState()
        pdf.translate(W / 2, H / 2)
        pdf.rotate(-90 * lato)
        pdf.setFont(FONT, 31)
        pdf.drawCentredString(0, base, lettera)
        pdf.restoreState()


def marcatore(pdf, bits):
    righe = ["111111"] + ["1" + bits[i:i + 4] + "1" for i in range(0, 16, 4)] + ["111111"]
    for y, riga in enumerate(righe):
        for x, bit in enumerate(riga):
            if bit == "1":
                pdf.rect(W / 2 + (x - 3) * CELL, H / 2 + (2 - y) * CELL, CELL, CELL, stroke=0, fill=1)


def stampa(nome, numeri, codici):
    pdf = Canvas(str(OUT / nome), pagesize=A4, invariant=1, initialFontName=FONT)
    pdf.setTitle("MappAI · Cartoncini A–D")
    pdf.setAuthor("MappAI")
    pdf.setCreator("MappAI")
    pdf.setViewerPreference("Duplex", "DuplexFlipLongEdge")
    pdf.setViewerPreference("PrintScaling", "None")
    for numero in numeri:
        marcatore(pdf, codici[numero - 1])
        lettere(pdf, False)
        pdf.showPage()
        lettere(pdf, True)
        x, y = 20 * mm, H - 20 * mm
        pdf.circle(x, y, 10 * mm, stroke=0, fill=1)
        pdf.setFillGray(1)
        pdf.setFont(FONT, 24)
        altezza = pdfmetrics.getFont(FONT).face.capHeight * 24 / 1000
        pdf.drawCentredString(x, y - altezza / 2, f"{numero:02d}")
        pdf.showPage()
    pdf.save()


if __name__ == "__main__":
    pdfmetrics.registerFont(TTFont(FONT, str(ROOT / "public/fonts/Atkinson-Bold.ttf")))
    codici = json.loads((ROOT / "tests/fixtures/cartoncini/mazzo-30.json").read_text())
    OUT.mkdir(parents=True, exist_ok=True)
    stampa("mazzo-cartoncini-mappai-a4.pdf", range(1, len(codici) + 1), codici)
    stampa("prova-cartoncini-12-17.pdf", (12, 17), codici)
