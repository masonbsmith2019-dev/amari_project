// Returns { files: [...] } where each entry is a DB row-like object
export async function processDocs(files) {
    if (!files || files.length === 0) {
        throw new Error("Please select at least one file.");
    }
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f));

    const base = import.meta.env.VITE_API_BASE;
    if (!base) {
        throw new Error("VITE_API_BASE is not set. Please check your .env file.");
    }

    const res = await fetch(`${base}/process-documents`, {
        method: "POST",
        body: fd,
    });
    if (!res.ok) {
        const txt = await res.text().catch(() => "");
        throw new Error(txt || `Upload failed with status ${res.status}`);
    }
    const data = await res.json();
    return data; // { files: [...] }
}

// Returns an array of DB rows:
// [{ id, filename, extracted_json, created_at, updated_at }, ...]
export async function listFiles() {
    const base = import.meta.env.VITE_API_BASE;
    if (!base) throw new Error("VITE_API_BASE is not set. Please check your .env file.");

    const res = await fetch(`${base}/files`);
    if (!res.ok) {
        const txt = await res.text().catch(() => "");
        throw new Error(txt || `GET /files failed with status ${res.status}`);
    }
    return await res.json();
}

export async function deleteFile(id) {
    if (id == null) throw new Error("deleteFile: id is required");
    const base = import.meta.env.VITE_API_BASE;
    if (!base) throw new Error("VITE_API_BASE is not set. Please check your .env file.");
    const res = await fetch(`${base}/files/${id}`, { method: "DELETE" });
    if (!res.ok) {
        const txt = await res.text().catch(() => "");
        throw new Error(txt || `DELETE /files/${id} failed with status ${res.status}`);
    }
    return await res.json(); // { ok: true }
}

export async function updateFile(id, extracted_json) {
    const base = import.meta.env.VITE_API_BASE;
    if (!base) throw new Error("VITE_API_BASE is not set. Please check your .env file.");

    const res = await fetch(`${base}/files/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ extracted_json }),
    });
    if (!res.ok) {
        const txt = await res.text().catch(() => "");
        throw new Error(txt || `PUT /files/${id} failed with status ${res.status}`);
    }
    return await res.json(); // updated row { id, filename, extracted_json, created_at, updated_at }
}
