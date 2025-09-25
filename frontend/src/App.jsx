import { useEffect, useState } from "react";
import { processDocs, listFiles, deleteFile, updateFile } from "./api";
import { buildXlsxPreview } from "./xlsxPreview";

// Helper: strip ```json ... ``` fences and pretty-print JSON if possible
function normalizeLLMOutput(text) {
  if (!text || typeof text !== "string") return "";
  let t = text.trim();

  // Strip leading code fence (```json or ```), and trailing ```
  if (t.startsWith("```")) {
    // Remove opening fence with optional "json"
    t = t.replace(/^```(?:json)?\s*/i, "");
    // Remove trailing fence if present at the very end
    t = t.replace(/```$/, "").trim();
  }

  // Try to parse JSON; if it fails, return the raw string
  try {
    const obj = JSON.parse(t);
    return JSON.stringify(obj, null, 2);
  } catch {
    return t;
  }
}

// Remove leading/trailing ``` fences (with optional "json") and trim
function stripCodeFences(text) {
  if (!text || typeof text !== "string") return "";
  let t = text.trim();
  if (t.startsWith("```") ) {
    t = t.replace(/^```(?:json)?\s*/i, "");
    t = t.replace(/```$/, "").trim();
  }
  return t;
}

function base64ToBlobUrl(b64, mime) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mime });
  return URL.createObjectURL(blob);
}

function XlsxTables({ preview }) {
  if (!preview || !Array.isArray(preview.sheets) || preview.sheets.length === 0) {
    return <div style={{ padding: 12, color: "#6b7280" }}>No visible rows.</div>;
  }
  return (
    <div style={{ padding: 12 }}>
      {preview.sheets.map((sh) => (
        <div key={sh.name} style={{ marginBottom: 20 }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>{sh.name}</div>
          <div style={{ overflow: "auto", maxHeight: 480, border: "1px solid #e5e7eb", borderRadius: 8 }}>
            <table style={{ borderCollapse: "collapse", width: "100%" }}>
              <tbody>
                {sh.rows.map((row, ri) => (
                  <tr key={ri}>
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        style={{
                          border: "1px solid #e5e7eb",
                          padding: "6px 8px",
                          fontSize: 13,
                          verticalAlign: "top",
                          whiteSpace: "pre-wrap",
                        }}
                        title={cell}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ color: "#6b7280", fontSize: 12, marginTop: 4 }}>
            Showing up to 50 rows × 12 columns (preview)
          </div>
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // items we render: [{ id, filename, extracted, pdfUrl?, xlsxPreview? }]
  const [items, setItems] = useState([]);
  // Editing state
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState("");
  const [editErr, setEditErr] = useState("");

  // Build previews for newly selected files
  async function buildPreviewsFor(files) {
    const pdfs = {};
    const xlsxs = {};
    for (const f of files) {
      const nameLower = f.name.toLowerCase();
      if (nameLower.endsWith(".pdf")) {
        pdfs[f.name] = URL.createObjectURL(f);
      } else if (nameLower.endsWith(".xlsx")) {
        try {
          xlsxs[f.name] = await buildXlsxPreview(f);
        } catch (e) {
          console.error("Failed to parse XLSX:", f.name, e);
          xlsxs[f.name] = { filename: f.name, sheets: [] };
        }
      }
    }
    return { pdfs, xlsxs };
  }

  function clearPreviews(previewMap) {
    Object.values(previewMap).forEach((url) => URL.revokeObjectURL(url));
  }

  async function onChoose(e) {
    const arr = Array.from(e.target.files || []);
    setFiles(arr);
    setErr("");
    // Do not clear existing items; user may want to keep viewing DB-backed ones.
  }

  async function onUpload() {
    if (files.length === 0) return;
    setBusy(true); setErr("");

    // Build previews for the just-selected files
    let previews = { pdfs: {}, xlsxs: {} };
    try {
      previews = await buildPreviewsFor(files);
      // POST to backend; now returns { files: [...] }
      const r = await processDocs(files);
      console.log("Response:", r);

      // Normalize array into items; attach previews where available
      const newItems = (r.files || []).map((row) => {
        const raw = row?.extracted_json || row?.extracted || "";
        const clean = stripCodeFences(raw);
        return {
          id: row.id,
          filename: row.filename,
          extracted: clean,
          pdfUrl: previews.pdfs[row.filename],
          xlsxPreview: previews.xlsxs[row.filename],
        };
      });

      // Prepend and always sort by id desc to keep stable order
      setItems((prev) => {
        const merged = [...newItems, ...prev];
        merged.sort((a, b) => (b.id || 0) - (a.id || 0));
        return merged;
      });
    } catch (e) {
      setErr(e?.message || "Upload failed");
      // cleanup previews if we created any PDFs (avoid leaks)
      clearPreviews(previews.pdfs || {});
    } finally {
      setBusy(false);
    }
  }

  // Initial load: fetch all files from DB and show them (no previews available)
  useEffect(() => {
    let cancelled = false;
    async function loadAll() {
      try {
        const rows = await listFiles(); // [{ id, filename, extracted_json, ... }]
        // Newest first by id descending
        rows.sort((a, b) => (b.id || 0) - (a.id || 0));
        const initial = [];
        for (const r of rows) {
          let pdfUrl;
          let xlsxPreview;
          if (r.file_type === "pdf" && r.original_file) {
            try {
              pdfUrl = base64ToBlobUrl(r.original_file, "application/pdf");
            } catch {
              pdfUrl = undefined;
            }
          } else if (r.file_type === "xlsx" && r.original_file) {
            try {
              const bin = atob(r.original_file);
              const len = bin.length;
              const bytes = new Uint8Array(len);
              for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
              const blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
              const file = new File([blob], r.filename || "file.xlsx", { type: blob.type });
              xlsxPreview = await buildXlsxPreview(file);
            } catch {
              xlsxPreview = undefined;
            }
          }

          initial.push({
            id: r.id,
            filename: r.filename,
            extracted: stripCodeFences(r.extracted_json || ""),
            pdfUrl,
            xlsxPreview,
          });
        }
        if (!cancelled) setItems(initial);
      } catch (e) {
        if (!cancelled) setErr(e?.message || "Failed to load saved files");
      }
    }
    loadAll();
    return () => { cancelled = true; };
  }, []);

  // Revoke object URLs when component unmounts or items change (only for those items with pdfUrl)
  useEffect(() => {
    return () => {
      items.forEach((it) => { if (it.pdfUrl) URL.revokeObjectURL(it.pdfUrl); });
    };
  }, [items]);

  async function onDelete(it) {
    if (!it || !it.id) {
      console.error("Invalid file object passed to delete:", it);
      return;
    }
    const ok = window.confirm(`Delete "${it.filename}" (#${it.id})? This cannot be undone.`);
    if (!ok) return;

    // optimistic removal
    setItems((prev) => prev.filter((p) => p.id !== it.id));

    try {
      await deleteFile(it.id);
      if (it.pdfUrl) {
        try { URL.revokeObjectURL(it.pdfUrl); } catch {}
      }
    } catch (e) {
      // rollback
      setItems((prev) => {
        const merged = [it, ...prev];
        merged.sort((a, b) => (b.id || 0) - (a.id || 0));
        return merged;
      });
      setErr(e?.message || "Delete failed");
    }
  }

  // --- EDIT HANDLERS ---------------------------------------------------------
  function onEditStart(it) {
    setEditingId(it.id);
    setEditErr("");
    // Always remove code fences before parsing or displaying
    const raw = stripCodeFences(it.extracted || "");
    try {
      const parsed = JSON.parse(raw);
      setDraft(JSON.stringify(parsed, null, 2));
    } catch {
      // If not valid JSON, at least present the fence-free raw text
      setDraft(raw);
    }
  }

  function onEditCancel() {
    setEditingId(null);
    setDraft("");
    setEditErr("");
  }

  async function onEditSave(it) {
    setEditErr("");
    try {
      let t = draft.trim();
      if (t.startsWith("```")) {
        t = t.replace(/^```(?:json)?\s*/i, "");
        t = t.replace(/```$/, "").trim();
      }
      JSON.parse(t);
      const updated = await updateFile(it.id, t);
      setItems((prev) => prev.map((p) => (p.id === it.id ? { ...p, extracted: updated.extracted_json || t } : p)));
      setEditingId(null);
      setDraft("");
    } catch (e) {
      const msg = e instanceof SyntaxError ? "Invalid JSON. Please fix the syntax." : e?.message || "Save failed";
      setEditErr(msg);
    }
  }

  // Render
  return (
    <div style={{ padding: 24, fontFamily: "system-ui, sans-serif", maxWidth: 1200, margin: "0 auto" }}>
      <h1 style={{ fontSize: 24, marginBottom: 12 }}>Shipment Docs Extraction</h1>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr auto",
          gap: 12,
          alignItems: "center",
          padding: 16,
          border: "1px solid #e5e7eb",
          borderRadius: 12,
          background: "#fafafa",
        }}
      >
      <div>
          <input
            type="file"
            multiple
            onChange={onChoose}
            style={{ display: "block", marginBottom: 8 }}
          />
          <small style={{ color: "#6b7280" }}>
            Supported file types: pdf, xlsx. Tip: you can upload multiple files at once.
          </small>
      </div>

        <button
          onClick={onUpload}
          disabled={busy || files.length === 0}
          style={{
            padding: "10px 14px",
            borderRadius: 10,
            border: "1px solid #111827",
            background: busy || files.length === 0 ? "#e5e7eb" : "#111827",
            color: busy || files.length === 0 ? "#6b7280" : "white",
            cursor: busy || files.length === 0 ? "not-allowed" : "pointer",
            minWidth: 160,
          }}
          title={files.length === 0 ? "Choose files first" : "Upload & Extract"}
        >
          {busy ? "Processing…" : "Upload & Extract"}
        </button>
      </div>

      {err && (
        <pre style={{ color: "#b91c1c", background: "#fef2f2", padding: 12, borderRadius: 8, marginTop: 16, whiteSpace: "pre-wrap" }}>
{err}
        </pre>
      )}

      {/* Results section */}
      {items.length > 0 && (
        <div style={{ marginTop: 24 }}>
          {items.map((it) => {
            const isXlsx = it.filename.toLowerCase().endsWith(".xlsx");
            const pretty = normalizeLLMOutput(it.extracted || "");
            const isEditing = editingId === it.id;

            return (
              <div key={`${it.id}-${it.filename}`} style={{ marginBottom: 28 }}>
                <div style={{ marginBottom: 8, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                  <div style={{ fontWeight: 600 }}>
                    {it.filename} <span style={{ color: "#6b7280", fontWeight: 400 }}>#{it.id}</span>
                  </div>

                  <div style={{ display: "flex", gap: 8 }}>
                    {!isEditing ? (
                      <>
                        <button
                          onClick={() => onEditStart(it)}
                          style={{
                            padding: "6px 10px",
                            borderRadius: 8,
                            border: "1px solid #111827",
                            background: "#111827",
                            color: "white",
                            cursor: "pointer",
                            fontSize: 14
                          }}
                          title="Edit JSON"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => onDelete(it)}
                          style={{
                            padding: "6px 10px",
                            borderRadius: 8,
                            border: "1px solid #991b1b",
                            background: "#dc2626",
                            color: "white",
                            cursor: "pointer",
                            fontSize: 14
                          }}
                          title="Delete this file"
                        >
                          Delete
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => onEditSave(it)}
                          style={{
                            padding: "6px 10px",
                            borderRadius: 8,
                            border: "1px solid #065f46",
                            background: "#10b981",
                            color: "white",
                            cursor: "pointer",
                            fontSize: 14
                          }}
                          title="Save JSON changes"
                        >
                          Save
                        </button>
                        <button
                          onClick={onEditCancel}
                          style={{
                            padding: "6px 10px",
                            borderRadius: 8,
                            border: "1px solid #6b7280",
                            background: "#e5e7eb",
                            color: "#111827",
                            cursor: "pointer",
                            fontSize: 14
                          }}
                          title="Cancel editing"
                        >
                          Cancel
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 16,
                    alignItems: "stretch",
                  }}
                >
                  {/* Left: PDF or XLSX or note */}
                  <div style={{ border: "1px solid #e5e7eb", borderRadius: 10, overflow: "hidden" }}>
                    {it.pdfUrl ? (
                      <iframe
                        title={`pdf-${it.id}-${it.filename}`}
                        src={it.pdfUrl}
                        style={{ width: "100%", height: 520, border: "none" }}
                      />
                    ) : isXlsx ? (
                      <XlsxTables preview={it.xlsxPreview} />
                    ) : (
                      <div style={{ padding: 12, color: "#6b7280" }}>
                        No preview available for this file.
                      </div>
                    )}
                  </div>

                  {/* Right: JSON view or editor */}
                  <div style={{ border: "1px solid #e5e7eb", borderRadius: 10, overflow: "hidden" }}>
                    {!isEditing ? (
                      <pre
                        style={{
                          background: "#f3f4f6",
                          padding: 14,
                          margin: 0,
                          whiteSpace: "pre-wrap",
                          height: 520,
                          overflow: "auto",
                        }}
                      >
{pretty}
                      </pre>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", height: 520 }}>
                        <textarea
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          style={{
                            flex: 1,
                            width: "100%",
                            padding: 12,
                            border: "none",
                            outline: "none",
                            fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                            fontSize: 13,
                            resize: "none",
                            background: "#ffffff",
                          }}
                          spellCheck={false}
                        />
                        {editErr && (
                          <div style={{ color: "#b91c1c", background: "#fef2f2", padding: 8, fontSize: 13 }}>
                            {editErr}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
