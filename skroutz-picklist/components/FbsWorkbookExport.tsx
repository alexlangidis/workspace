import { useRef, useState } from "react";
import { Download } from "lucide-react";
import { XLSX_MAX_BYTES } from "@/lib/xlsx/parseStockList";
import type { StoredOrder } from "@/types/product";

export function FbsWorkbookExport({ order, onAttach }: { order: StoredOrder; onAttach: (file: File, parsedAt: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const exportingRef = useRef(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  async function download(attachment?: File) {
    const source = attachment ?? order.fbsWorkbook;
    if (!source || exportingRef.current) return;
    setError("");
    if (attachment && (!attachment.name.toLowerCase().endsWith(".xlsx") || attachment.size > XLSX_MAX_BYTES)) {
      setError("Επίλεξε το αρχικό αρχείο XLSX έως 20 MB.");
      return;
    }

    exportingRef.current = true;
    setExporting(true);
    try {
      const { exportFbsPickList } = await import("@/lib/xlsx/exportFbsPickList");
      const file = await exportFbsPickList(source, order.products, !!attachment);
      if (attachment) onAttach(attachment, order.parsedAt);

      const url = URL.createObjectURL(file);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${order.sourceName.replace(/\.xlsx$/i, "")}-FBS.xlsx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Δεν ήταν δυνατή η εξαγωγή XLSX.");
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  }

  return (
    <div className="mt-4">
      <button
        type="button"
        disabled={exporting}
        onClick={() => { if (order.fbsWorkbook) void download(); else inputRef.current?.click(); }}
        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-teal/20 bg-white px-3 text-sm font-bold text-teal transition hover:bg-mint disabled:opacity-60"
      >
        <Download size={17} aria-hidden="true" />
        {exporting ? "Γίνεται εξαγωγή…" : "Εξαγωγή XLSX"}
      </button>
      {!order.fbsWorkbook && <p className="mt-2 text-xs text-muted">Για αυτή την αποθηκευμένη λίστα, επίλεξε το αρχικό XLSX μία φορά για να γίνει η εξαγωγή.</p>}
      {error && <p role="alert" className="mt-2 text-sm text-coral">{error}</p>}
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        aria-label="Αρχικό XLSX για εξαγωγή"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void download(file);
          event.target.value = "";
        }}
      />
    </div>
  );
}
