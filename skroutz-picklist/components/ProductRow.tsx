import { useId, useRef, useState } from "react";
import { Check, Minus, Package, Pencil, Plus, RotateCcw, ScanLine, ShieldQuestion, Trash2, Undo2, X } from "lucide-react";
import Image from "next/image";
import { destinationLabels, editFbsQuantity, getDestinationProgress, isProductComplete, type PickDestination } from "@/lib/picking";
import { XLSX_DEFAULT_CATEGORY } from "@/lib/xlsx/parseStockList";
import type { Product } from "@/types/product";

type ProductRowProps = {
  product: Product;
  onChangeQuantity: (id: string, nextQuantity: number) => void;
  onCollect: (id: string, destination?: PickDestination) => void;
  onAdjustDestination?: (id: string, destination: PickDestination, change: number) => void;
  onEditFbsQuantity?: (id: string, quantity: number) => void;
  onToggleCompletion?: (id: string) => void;
  onSetRemoved?: (product: Product, removed: boolean) => void;
  onReturnToPending?: (id: string) => void;
};

const destinations = ["store", "fbs"] as const;

function FbsQuantityEditor({ product, onSave, onClose }: {
  product: Product;
  onSave: (id: string, quantity: number) => void;
  onClose: () => void;
}) {
  const inputId = useId();
  const fbs = getDestinationProgress(product, "fbs");
  const [draft, setDraft] = useState(String(fbs.quantity));
  const quantity = Number(draft);
  const valid = draft !== "" && Number.isSafeInteger(quantity) && quantity >= 0 && quantity <= product.quantity;
  const updated = valid ? editFbsQuantity(product, quantity) : product;
  const moved = getDestinationProgress(updated, "fbs").pickedQuantity - fbs.pickedQuantity;
  function step(change: number) {
    const base = Number.isSafeInteger(quantity) ? Math.min(product.quantity, Math.max(0, quantity)) : 0;
    setDraft(String(Math.min(product.quantity, Math.max(0, base + change))));
  }
  return (
    <form className="grid gap-2 border-t border-line bg-cream/70 px-3 py-2.5" onSubmit={(event) => {
      event.preventDefault();
      if (!valid) return;
      onSave(product.id, quantity);
      onClose();
    }}>
      <div className="flex items-center gap-2">
        <label htmlFor={inputId} className="sr-only">Τεμάχια προς FBS</label>
        <div className={`flex h-11 overflow-hidden rounded-xl border bg-white transition ${valid ? "border-line hover:border-teal focus-within:border-teal focus-within:ring-2 focus-within:ring-teal/30" : "border-coral focus-within:ring-2 focus-within:ring-coral/30"}`}>
          <button type="button" onClick={() => step(-1)} disabled={draft === "0"} aria-label="Μείωση τεμαχίων FBS" className="grid w-10 place-items-center text-muted transition hover:bg-cream hover:text-ink disabled:cursor-not-allowed disabled:opacity-40">
            <Minus size={16} aria-hidden="true" />
          </button>
          <input id={inputId} type="number" inputMode="numeric" min={0} max={product.quantity} step={1} required autoFocus aria-invalid={!valid} value={draft} onChange={(event) => setDraft(event.target.value)} className="w-12 border-0 bg-transparent text-center text-base font-semibold tabular-nums text-ink outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
          <button type="button" onClick={() => step(1)} disabled={draft === String(product.quantity)} aria-label="Αύξηση τεμαχίων FBS" className="grid w-10 place-items-center text-teal transition hover:bg-mint disabled:cursor-not-allowed disabled:text-muted disabled:opacity-40">
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>
        <span className={`text-xs font-semibold ${valid ? "text-muted" : "text-coral"}`}>0–{product.quantity}</span>
      </div>
      {moved !== 0 && <p className="text-xs font-semibold leading-snug text-ink">Μετέφερε {Math.abs(moved)} ήδη συλλεγμένα τεμ. {moved < 0 ? "από FBS στο κατάστημα" : "από το κατάστημα στο FBS"}.</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="submit" disabled={!valid} className="h-11 rounded-xl bg-teal text-sm font-bold text-white disabled:bg-line disabled:text-muted">Αποθήκευση</button>
        <button type="button" onClick={onClose} className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-ink/15 bg-white text-sm font-bold text-ink transition hover:border-ink">
          <X size={15} aria-hidden="true" /> Ακύρωση
        </button>
      </div>
    </form>
  );
}

export function ProductRow({ product, onChangeQuantity, onCollect, onAdjustDestination, onEditFbsQuantity, onToggleCompletion, onSetRemoved, onReturnToPending }: ProductRowProps) {
  const [editingFbs, setEditingFbs] = useState(false);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const showStock = !!onToggleCompletion;
  const showAllocation = !!product.fbsAllocation && !!onAdjustDestination;
  const removed = showStock && product.removedFromStockList === true;
  const isComplete = !removed && isProductComplete(product);
  const canReturnToPending = isComplete && product.pickedQuantity === product.quantity && !!onReturnToPending;
  const marketplaceStock = product.marketplaceStock ?? product.quantity;
  const PlaceholderIcon = showStock || showAllocation ? Package : ShieldQuestion;

  function closeFbsEditor() {
    setEditingFbs(false);
    editButtonRef.current?.focus();
  }

  return (
    <article className={`product-row group gap-4 rounded-[22px] border bg-white p-4 transition sm:flex-row ${showAllocation ? "grid grid-cols-[auto_minmax(0,1fr)] items-center sm:flex sm:items-start" : "flex flex-col sm:items-center"} ${onSetRemoved ? "relative sm:pr-14" : ""} ${isComplete ? "border-teal/30" : "border-line hover:border-teal/35 hover:shadow-[0_12px_35px_rgba(15,28,26,0.06)]"}`}>
      {onSetRemoved && !removed && (
        <button
          type="button"
          onClick={() => onSetRemoved(product, true)}
          title="Αφαίρεση από τη λίστα"
          aria-label={`Αφαίρεση από τη λίστα: ${product.title}`}
          className="absolute right-3 top-3 grid size-10 place-items-center rounded-xl border border-line bg-white text-muted transition hover:border-coral/50 hover:bg-coral/10 hover:text-coral"
        >
          <Trash2 size={17} />
        </button>
      )}
      <div className={`relative grid size-[92px] shrink-0 place-items-center overflow-hidden rounded-2xl ${isComplete ? "bg-mint" : product.image ? "bg-white" : "bg-[#eef1e9]"}`}>
        {product.image ? <Image src={product.image} alt="" width={92} height={92} unoptimized className="size-full object-contain p-2" /> : <PlaceholderIcon size={28} className="text-muted/60" />}
        {isComplete && <span className="absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-teal text-white"><Check size={14} strokeWidth={3} /></span>}
      </div>
      <div className={`min-w-0 flex-1 ${showAllocation ? "max-sm:text-right" : ""}`}>
        <h3 className="font-display text-[16px] font-semibold leading-snug tracking-[-0.025em] text-ink sm:text-[17px]">{product.title}</h3>
        {showAllocation && <p className="mt-1 text-sm font-medium text-ink/75">Σύνολο <strong className="font-bold tabular-nums">{product.quantity} τεμ.</strong></p>}
        {isComplete && <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-mint px-2.5 py-1 text-xs font-bold text-teal"><Check size={13} strokeWidth={3} /> Ολοκληρώθηκε</p>}
        {showStock && product.category && product.category !== XLSX_DEFAULT_CATEGORY && (
          <p className="mt-1 text-xs font-medium leading-snug text-muted">{product.category}</p>
        )}
        {!showAllocation && <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-muted">
          {!showStock && <span><b className="font-bold text-ink/70">MPN:</b> {product.mpn}</span>}
          <span className="inline-flex items-center gap-1"><b className="font-bold text-ink/70">EAN:</b> <span className="font-mono tracking-[0.06em] text-ink/80">{product.ean}</span></span>
          {showStock && <span><b className="font-bold text-ink/70">Stock καταστήματος:</b> {marketplaceStock}</span>}
        </div>}
        {!removed && onToggleCompletion && product.pickedQuantity < product.quantity && (
          <button
            type="button"
            onClick={() => onToggleCompletion(product.id)}
            disabled={product.pickedQuantity === 0}
            className={`mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg border px-2.5 text-xs font-bold transition ${product.completedManually
              ? "border-line bg-white text-teal hover:border-teal/40 hover:bg-mint"
              : "border-transparent bg-teal text-white hover:bg-ink disabled:cursor-not-allowed disabled:border-line disabled:bg-white disabled:text-muted/70"
            }`}
          >
            {product.completedManually ? <Undo2 size={15} /> : <Check size={15} />}
            {product.completedManually ? "Ξανά στα εκκρεμή" : product.pickedQuantity > 0 ? `Ολοκλήρωση με ${product.pickedQuantity} τεμ.` : "Ολοκλήρωση"}
          </button>
        )}
      </div>
      {showAllocation ? (
        <div className={`col-span-2 w-full overflow-hidden rounded-2xl border bg-white sm:w-[320px] ${editingFbs ? "border-teal/40" : "border-line"}`}>
          {destinations.map((destination) => {
            const { quantity, pickedQuantity } = getDestinationProgress(product, destination);
            const label = destinationLabels[destination];
            const complete = pickedQuantity === quantity;
            const isFbs = destination === "fbs";
            const showStepper = !isFbs || quantity > 0;
            const originalQuantity = product.fbsAllocation?.originalQuantity ?? quantity;
            return (
              <div key={destination} className={isFbs ? "border-t border-line bg-mint/70" : ""}>
                <div className="flex items-center gap-2 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-ink">{label}</p>
                    <p className={`font-display text-lg font-semibold leading-none tabular-nums ${complete && quantity > 0 ? "text-teal" : "text-ink"}`}>{pickedQuantity}<span className="text-sm font-medium text-muted"> / {quantity}</span></p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <div className="flex items-center gap-1">
                  {isFbs && onEditFbsQuantity && (
                    <button
                      ref={editButtonRef}
                      type="button"
                      onClick={() => setEditingFbs(!editingFbs)}
                      title="Επεξεργασία FBS"
                      aria-label={`Επεξεργασία ποσότητας FBS: ${product.ean}`}
                      aria-expanded={editingFbs}
                      className={`rounded-xl border border-violet-200 bg-violet-100 text-violet-800 transition hover:bg-violet-200 aria-expanded:border-violet-700 aria-expanded:bg-violet-700 aria-expanded:text-white ${showStepper
                        ? "grid size-10 place-items-center"
                        : "inline-flex h-10 items-center gap-1.5 px-3 text-xs font-bold"}`}
                    >
                      <Pencil size={15} aria-hidden="true" />
                      {!showStepper && <span>Τεμάχια</span>}
                    </button>
                  )}
                  {showStepper && <>
                    {complete ? (
                      <span className={`grid size-10 place-items-center rounded-xl border ${quantity > 0
                        ? "border-lime-600/50 bg-lime text-ink shadow-[0_2px_0_#769c2d,inset_0_1px_0_#ffffffb3]"
                        : "border-line bg-cream text-muted"}`}>
                        {quantity > 0 ? <Check size={20} strokeWidth={3} aria-hidden="true" /> : <Minus size={16} aria-hidden="true" />}
                        <span className="sr-only">{quantity > 0 ? "Ολοκληρώθηκε η συλλογή" : "Δεν υπάρχουν τεμάχια"}</span>
                      </span>
                    ) : (
                      <button type="button" onClick={() => onCollect(product.id, destination)} aria-label={`Σάρωση για ${label}: ${product.ean}`} className="grid size-10 place-items-center rounded-xl border border-sky-200 bg-sky-100 text-sky-900 transition hover:bg-sky-200">
                        <ScanLine size={17} aria-hidden="true" />
                      </button>
                    )}
                    <button type="button" onClick={() => onAdjustDestination(product.id, destination, -1)} disabled={pickedQuantity === 0} aria-label={`Μείωση για ${label}: ${product.ean}`} className="grid size-10 place-items-center rounded-xl border border-coral/35 bg-coral/15 text-[#9c352c] transition enabled:hover:bg-coral/25 disabled:cursor-not-allowed disabled:border-line disabled:bg-cream disabled:text-muted">
                      <Minus size={16} aria-hidden="true" />
                    </button>
                    <button type="button" onClick={() => onAdjustDestination(product.id, destination, 1)} disabled={complete} aria-label={`Αύξηση για ${label}: ${product.ean}`} className="grid size-10 place-items-center rounded-xl bg-teal text-white transition hover:bg-ink disabled:cursor-not-allowed disabled:bg-line disabled:text-muted">
                      <Plus size={16} aria-hidden="true" />
                    </button>
                  </>}
                  </div>
                  {isFbs && onEditFbsQuantity && quantity !== originalQuantity && (
                    <button type="button" onClick={() => { onEditFbsQuantity(product.id, originalQuantity); closeFbsEditor(); }} aria-label={`Επαναφορά αρχικής ποσότητας FBS: ${product.ean}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-100 px-2.5 text-[11px] font-bold text-amber-900 transition hover:bg-amber-200">
                      <RotateCcw size={13} aria-hidden="true" /> Επαναφορά
                    </button>
                  )}
                  </div>
                </div>
              </div>
            );
          })}
          {editingFbs && onEditFbsQuantity && <FbsQuantityEditor product={product} onSave={onEditFbsQuantity} onClose={closeFbsEditor} />}
          {canReturnToPending && (
            <button type="button" onClick={() => onReturnToPending?.(product.id)} aria-label={`Επιστροφή στα εκκρεμή: ${product.ean}`} className="inline-flex h-11 w-full items-center justify-center gap-2 border-t border-teal/20 bg-teal/10 text-sm font-bold text-teal transition hover:bg-teal/20 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-teal">
              <Undo2 size={16} aria-hidden="true" /> Στα εκκρεμή
            </button>
          )}
        </div>
      ) : removed ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
          <span className="text-sm font-medium text-muted">Συλλέχθηκαν {product.pickedQuantity} / {product.quantity}</span>
          <button type="button" onClick={() => onSetRemoved?.(product, false)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-line px-2.5 text-sm font-bold text-teal hover:bg-mint">
            <Undo2 size={16} /> Επαναφορά
          </button>
        </div>
      ) : <div className="flex items-center justify-between gap-4 border-t border-line pt-3 sm:w-[154px] sm:flex-col sm:items-stretch sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
        <button
          type="button"
          onClick={() => onCollect(product.id)}
          disabled={isComplete}
          aria-label={isComplete ? `Το ${product.title} είναι ολοκληρωμένο` : `Σάρωση EAN για ${product.title}`}
          className={`flex items-center gap-2 rounded-lg px-2 py-1 text-sm font-bold transition ${isComplete ? "cursor-default text-teal" : "text-muted hover:bg-mint hover:text-teal"}`}
        >
          {isComplete ? <Check size={16} strokeWidth={3} /> : <ScanLine size={16} />}
          <span>{isComplete ? "Έτοιμο" : "Συλλογή"}</span>
        </button>
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={() => onChangeQuantity(product.id, product.pickedQuantity - 1)} disabled={product.pickedQuantity === 0 || product.completedManually} aria-label={`Μείωση ποσότητας για ${product.title}`} className="grid size-10 place-items-center rounded-xl border border-line bg-white text-muted transition hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"><Minus size={17} /></button>
          <span className={`min-w-[48px] text-center font-display text-xl font-semibold tracking-[-0.04em] ${isComplete ? "text-teal" : "text-ink"}`}>{product.pickedQuantity}<span className="text-sm font-medium text-muted"> / {product.quantity}</span></span>
          <button type="button" onClick={() => onChangeQuantity(product.id, product.pickedQuantity + 1)} disabled={isComplete} aria-label={`Αύξηση ποσότητας για ${product.title}`} className="grid size-10 place-items-center rounded-xl bg-teal text-white transition hover:bg-ink disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"><Plus size={18} /></button>
        </div>
        {canReturnToPending && (
          <button type="button" onClick={() => onReturnToPending?.(product.id)} aria-label={`Επιστροφή στα εκκρεμή: ${product.title}`} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white text-sm font-bold text-ink transition hover:bg-cream">
            <Undo2 size={16} aria-hidden="true" /> Στα εκκρεμή
          </button>
        )}
      </div>}
    </article>
  );
}
