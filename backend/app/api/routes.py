from fastapi import APIRouter, UploadFile, File as FastAPIFile, HTTPException, Depends
from typing import List
import os
import tempfile
from pathlib import Path
import base64

from app.services.document_processor import process_documents
from app.services.llm_service import extract_field_from_document
from app.core.config import settings
from sqlalchemy.orm import Session
from app.core.db import SessionLocal
from app.core.models import File
from pydantic import BaseModel
from datetime import datetime

router = APIRouter()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


class FileOut(BaseModel):
    id: int
    filename: str
    file_type: str | None = None
    extracted_json: str
    original_file: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    class Config:
        from_attributes = True  # pydantic v2: allow ORM to model conversion


class FileUpdateIn(BaseModel):
    extracted_json: str


@router.post("/process-documents", response_model=dict)
async def process_documents_endpoint(files: List[UploadFile] = FastAPIFile(...), db: Session = Depends(get_db)):
    if not files:
        raise HTTPException(status_code=400, detail="No files uploaded.")

    # We keep per-file data including base64 content and detected type
    temp_map: list[tuple[str, str, str, str]] = []  # (original_filename, temp_path, b64_content, file_type)

    try:
        # 1) Validate and persist to temp files (and capture base64 content)
        for f in files:
            ext = Path(f.filename).suffix.lower()
            if ext not in settings.ALLOWED_DOCUMENT_TYPES:
                raise HTTPException(
                    status_code=400,
                    detail=f"Unsupported file type: {ext}. Allowed: {settings.ALLOWED_DOCUMENT_TYPES}"
                )
            # Create a safe temp path with only the extension as suffix
            with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tf:
                content = await f.read()
                tf.write(content)
                b64 = base64.b64encode(content).decode("utf-8")
                ftype = "pdf" if ext == ".pdf" else "xlsx" if ext == ".xlsx" else ext.lstrip(".")
                temp_map.append((f.filename, tf.name, b64, ftype))

        # 2) For each file, run extraction independently
        out_files: list[dict] = []
        for orig_name, path, b64_content, ftype in temp_map:
            # Use the existing processor but call with a single path so we get per-file text
            doc_data = process_documents([path])

            all_text = doc_data.get("all_text", "")
            if not all_text:
                # Fallback: join any *_text entries if all_text missing/empty
                all_text = "\n\n".join(
                    [v for k, v in doc_data.items() if k.endswith("_text") and v]
                )

            # Edge case: no extractable text (e.g., scanned PDF with no OCR and no XLSX rows)
            # If nothing extractable, we still create a row with an error string
            extracted_str: str
            if not all_text.strip():
                extracted_str = '{"error": "No extractable text found for this file."}'
            else:
                try:
                    extracted_str = extract_field_from_document(all_text)
                except Exception as e:
                    extracted_str = f'{{"error": "LLM extraction failed: {str(e)}"}}'

            # INSERT one row into files
            file_row = File(
                filename=orig_name,
                extracted_json=extracted_str,
                original_file=b64_content,
                file_type=ftype,
            )
            db.add(file_row)
            db.commit()
            db.refresh(file_row)  # ensures we have the generated PK

            # response entry for this file
            out_files.append({
                "id": file_row.id,
                "filename": file_row.filename,
                "file_type": file_row.file_type,
                "extracted_json": file_row.extracted_json,
                "original_file": file_row.original_file,
            })

        # 3) Return list of file records
        return {"files": out_files}

    finally:
        # Always clean up temp files
        for _, p, _, _ in temp_map:
            try:
                os.unlink(p)
            except FileNotFoundError:
                pass


@router.get("/files", response_model=list[FileOut])
def list_files(db: Session = Depends(get_db)):
    """
    Return all files in the DB, newest first (by id).
    """
    rows = db.query(File).order_by(File.id.desc()).all()
    return rows


@router.put("/files/{file_id}", response_model=FileOut)
def update_file(file_id: int, payload: FileUpdateIn, db: Session = Depends(get_db)):
    """
    Update extracted_json for a specific file row.
    """
    row = db.query(File).filter(File.id == file_id).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"File id {file_id} not found")

    row.extracted_json = payload.extracted_json
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.delete("/files/{file_id}", response_model=dict)
def delete_file(file_id: int, db: Session = Depends(get_db)):
    """
    Delete a file row by id.
    """
    row = db.query(File).filter(File.id == file_id).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"File id {file_id} not found")

    db.delete(row)
    db.commit()
    return {"ok": True}
