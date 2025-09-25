import * as XLSX from "xlsx";

const MAX_ROWS = 50;   // safety cap for preview
const MAX_COLS = 12;   // safety cap for preview

function normalizeCell(v) {
    if (v == null) return "";
    const s = String(v);
    return s.length > 400 ? s.slice(0, 400) + "…" : s;
}

/**
 * Parse an XLSX File into a preview structure:
 * {
 *   filename: string,
 *   sheets: [
 *     { name: string, rows: string[][] }  // limited rows/cols for preview
 *   ]
 * }
 */
export async function buildXlsxPreview(file) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array", cellDates: true, cellText: false });

    const sheets = wb.SheetNames.map((name) => {
        const ws = wb.Sheets[name];
        // Convert worksheet to 2D array
        const full = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true });
        const rows = [];
        const rMax = Math.min(full.length, MAX_ROWS);
        for (let r = 0; r < rMax; r++) {
            const row = full[r] || [];
            const cMax = Math.min(row.length, MAX_COLS);
            const out = [];
            for (let c = 0; c < cMax; c++) {
                out.push(normalizeCell(row[c]));
            }
            rows.push(out);
        }
        return { name, rows };
    });

    return { filename: file.name, sheets };
}


