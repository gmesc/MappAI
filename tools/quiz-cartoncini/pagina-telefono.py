"""Crea lo ZIP dei soli file statici da caricare per la prova via browser."""
import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def crea(destinazione):
    root = Path(__file__).resolve().parents[2]
    scanner = root / "public" / "quiz-cartoncini"
    hotspot = scanner / "hotspot"
    fonti = {nome: hotspot / nome for nome in
             ("index.html", "mobile.js", "hotspot.css", "sw.js", "segnale.js", "licenza-qr.txt")}
    fonti.update({
        "rtc.js": scanner / "rtc.js",
        "telefono.css": scanner / "telefono.css",
        "ui.css": root / "public/css/mappai-ui.css",
        "Atkinson-Regular.ttf": root / "public/fonts/Atkinson-Regular.ttf",
        "Atkinson-Bold.ttf": root / "public/fonts/Atkinson-Bold.ttf",
        "OFL-Atkinson.txt": root / "public/fonts/OFL-Atkinson.txt",
        "qrcode.js": root / "public/js/vendor/qrcode-generator.js",
        "licenza-mappai.txt": root / "LICENSE",
    })
    destinazione.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(destinazione, "w") as archivio:
        for nome, sorgente in sorted(fonti.items()):
            voce = ZipInfo("cartoncini/" + nome, date_time=(2026, 1, 1, 0, 0, 0))
            voce.external_attr = 0o100644 << 16
            archivio.writestr(voce, sorgente.read_bytes(), compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destinazione", type=Path)
    crea(parser.parse_args().destinazione)
