from __future__ import annotations

from sqlalchemy import Column, Integer, String, Text, DateTime, func
from .db import Base


class File(Base):
    __tablename__ = "files"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String(512), nullable=False, index=True)
    extracted_json = Column(Text, nullable=False, default="")
    original_file = Column(Text, nullable=False)  # base64-encoded file contents
    file_type = Column(String(10), nullable=False)  # e.g., "pdf" or "xlsx"

    # server-side timestamps; onupdate for updated_at
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)


