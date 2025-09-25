import os
from pathlib import Path
from typing import Iterable

from app.utils.pdf_utils import extract_text_from_pdf

try:
    from openpyxl import load_workbook
except Exception:
    load_workbook = None  # if openpyxl isn't available, we'll fail gracefully

def _normalize_cell(v) -> str:
    """Convert any cell value to a clean string."""
    if v is None:
        return ""
    s = str(v).strip()
    return s

def _sheet_to_lines(ws) -> Iterable[str]:
    """
    Yield lines for a worksheet as TSV rows (tab-separated).
    We don't guess headers; we just render each row's values.
    """
    for row in ws.iter_rows(values_only=True):
        vals = [_normalize_cell(v) for v in row]
        # Only emit non-empty rows (at least one non-empty value)
        if any(vals):
            yield "\t".join(vals)

def _extract_text_from_xlsx(path: str) -> str:
    """
    Convert an XLSX into a textual representation:
    - A header marker per sheet
    - Tab-separated values per non-empty row
    """
    if load_workbook is None:
        # openpyxl not available (shouldn't happen if deps installed)
        return f"[XLSX:{Path(path).name}]"

    wb = load_workbook(filename=path, data_only=True)
    out_lines: list[str] = []
    for ws in wb.worksheets:
        # Header marker per sheet for determinism:
        out_lines.append(f"[XLSX:{Path(path).name}][SHEET:{ws.title}]")
        for line in _sheet_to_lines(ws):
            out_lines.append(line)
    return "\n".join(out_lines).strip()

def process_documents(file_paths):
    """
    Process different types of documents and extract relevant information.

    Returns dict:
      - 'pdf_text': concatenated text of all PDFs (if any)
      - 'xlsx_text': parsed text from XLSX files (all sheets as TSV; includes filename+sheet markers)
      - 'all_text': combined text (pdf_text + xlsx_text)
    """
    out = {"pdf_text": "", "xlsx_text": "", "all_text": ""}

    for p in file_paths:
        ext = Path(p).suffix.lower()
        if ext == ".pdf":
            t = extract_text_from_pdf(p)
            out["pdf_text"] += (("\n" if out["pdf_text"] else "") + (t or ""))
        elif ext == ".xlsx":
            x = _extract_text_from_xlsx(p)
            out["xlsx_text"] += (("\n" if out["xlsx_text"] else "") + x)

    # Build all_text by joining whichever text parts exist
    parts = []
    if out["pdf_text"]:
        parts.append(out["pdf_text"])
    if out["xlsx_text"]:
        parts.append(out["xlsx_text"])
    out["all_text"] = "\n\n".join(parts) if parts else ""
    return out