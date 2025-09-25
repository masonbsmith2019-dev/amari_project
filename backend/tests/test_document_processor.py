import pytest
from pathlib import Path
from app.services.document_processor import process_documents

# Test fixtures are located relative to this file:
#   tests/air_shipment/...
#   tests/ocean_shipment/...

DEBUG_DIR = Path(__file__).parent / "debug"

def _ensure_debug_dir() -> Path:
    DEBUG_DIR.mkdir(parents=True, exist_ok=True)
    return DEBUG_DIR

def _p(*parts) -> Path:
    """Build a path relative to this test file."""
    return Path(__file__).parent.joinpath(*parts).resolve()

def _write_debug_artifacts(result: dict, name: str) -> None:
    """
    Persist processor outputs to tests/debug/ for visual inspection.
    Creates three files:
      - <name>__pdf_text.txt
      - <name>__xlsx_text.txt
      - <name>__all_text.txt
    """
    outdir = _ensure_debug_dir()
    def _write(relname: str, content: str) -> None:
        (outdir / relname).write_text(content or "", encoding="utf-8")

    _write(f"{name}__pdf_text.txt", result.get("pdf_text", ""))
    _write(f"{name}__xlsx_text.txt", result.get("xlsx_text", ""))
    _write(f"{name}__all_text.txt", result.get("all_text", ""))

def test_process_documents_air_concatenates_pdfs():
    """
    Given three PDFs (air waybill, invoice, packing list),
    the processor should concatenate their text into pdf_text,
    leave xlsx_text empty, and produce a non-empty all_text.
    Also persist debug artifacts for manual inspection.
    """
    awb = _p("air_shipment", "air_waybill.pdf")
    inv = _p("air_shipment", "invoice.pdf")
    pl  = _p("air_shipment", "PACKING_LIST.pdf")

    # Ensure fixtures exist so failures are informative
    assert awb.exists(), f"Missing fixture: {awb}"
    assert inv.exists(), f"Missing fixture: {inv}"
    assert pl.exists(),  f"Missing fixture: {pl}"

    # Full set
    result = process_documents([str(awb), str(inv), str(pl)])

    # Persist debug outputs
    _write_debug_artifacts(result, "air_concatenation")

    assert isinstance(result, dict)
    for key in ("pdf_text", "xlsx_text", "all_text"):
        assert key in result, f"Missing key '{key}' in result"

    # With only PDFs, xlsx_text should be empty
    assert isinstance(result["pdf_text"], str) and len(result["pdf_text"]) > 0
    assert isinstance(result["xlsx_text"], str) and result["xlsx_text"] == ""
    assert isinstance(result["all_text"], str) and len(result["all_text"]) > 0

    # Sanity: removing one PDF should reduce concatenated length
    result_two_pdfs = process_documents([str(awb), str(inv)])
    _write_debug_artifacts(result_two_pdfs, "air_two_pdfs")

    assert len(result["pdf_text"]) > len(result_two_pdfs["pdf_text"]), \
        "Expected more text when processing 3 PDFs vs 2 PDFs"

def test_process_documents_ocean_parses_xlsx_text():
    """
    Given one B/L PDF (may be scanned) and one XLSX (invoice+packing list),
    the processor should:
      - handle the PDF even if it has no extractable text
      - parse the XLSX into textual TSV with deterministic markers:
        * must include '[XLSX:Demo-Invoice-PackingList_1.xlsx]'
        * must include at least one '[SHEET:' marker
      - include the XLSX text inside all_text
    Also persist debug artifacts for manual inspection.
    """
    bl   = _p("ocean_shipment", "BL-COSU534343282.pdf")
    xlsx = _p("ocean_shipment", "Demo-Invoice-PackingList_1.xlsx")

    assert bl.exists(), f"Missing fixture: {bl}"
    assert xlsx.exists(), f"Missing fixture: {xlsx}"

    result = process_documents([str(bl), str(xlsx)])

    # Persist debug outputs
    _write_debug_artifacts(result, "ocean_xlsx_parsing")

    assert isinstance(result, dict)
    for key in ("pdf_text", "xlsx_text", "all_text"):
        assert key in result, f"Missing key '{key}' in result"
        assert isinstance(result[key], str), f"Expected '{key}' to be a string"

    # We do NOT require pdf_text to be non-empty (scanned PDFs yield "")
    # XLSX must be parsed and non-empty with markers
    placeholder = "[XLSX:Demo-Invoice-PackingList_1.xlsx]"
    assert len(result["xlsx_text"]) > 0, "xlsx_text should be non-empty after parsing XLSX"
    assert placeholder in result["xlsx_text"], "Expected filename marker in xlsx_text"
    assert "[SHEET:" in result["xlsx_text"], "Expected a sheet marker in xlsx_text"

    # all_text must include the xlsx_text
    assert result["xlsx_text"] in result["all_text"], "xlsx_text should be part of all_text"
    assert len(result["all_text"]) > 0, "all_text should not be empty when XLSX was provided"
