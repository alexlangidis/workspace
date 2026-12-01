"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import { AlertTriangle, ArrowLeft, ArrowUp, Camera, Check, FilePlus2, RotateCcw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { BarcodeScanner } from "@/components/BarcodeScanner";
import { FbsWorkbookExport } from "@/components/FbsWorkbookExport";
import { FilterControls, type Filter } from "@/components/FilterControls";
import { Logo } from "@/components/Logo";
import { ProductRow } from "@/components/ProductRow";
import { ProgressHeader } from "@/components/ProgressHeader";
import { adjustDestinationProgress, destinationLabels, editFbsQuantity, getDestinationProgress, isProductComplete, resetPickedProgress, type PickDestination } from "@/lib/picking";
import { clearStoredOrder, fbsPickListStorage, readStoredOrder, stockListStorage, storageErrorMessage, writeStoredOrder } from "@/lib/storage";
import type { Product, StoredOrder } from "@/types/product";

type Feedback = { type: "success" | "error"; title: string; detail?: string };

const checklistSources = {
  pdf: {
    storage: { read: readStoredOrder, write: writeStoredOrder, clear: clearStoredOrder },
    home: "/",
    format: "PDF",
    title: "Η λίστα σου.",
    emptyTitle: "Δεν υπάρχει ενεργή παραγγελία",
    emptyDescription: "Ανέβασε ένα PDF λίστας παραγγελίας για να ξεκινήσεις τη συλλογή.",
    newList: "Νέα παραγγελία",
    confirmNewList: "Να διαγραφεί η τρέχουσα παραγγελία και να ανέβει νέα;",
    missingProduct: "Το προϊόν δεν υπάρχει στην παραγγελία",
    warningAdvice: "Έλεγξε το αρχικό PDF πριν ολοκληρώσεις την αποστολή.",
  },
  xlsx: {
    storage: stockListStorage,
    home: "/#xlsx",
    format: "XLSX",
    title: "Λίστα συλλογής αποθέματος FBS",
    emptyTitle: "Δεν υπάρχει ενεργή λίστα XLSX",
    emptyDescription: "Ανέβασε ένα XLSX αποθέματος για να ξεκινήσεις τη συλλογή.",
    newList: "Νέα λίστα XLSX",
    confirmNewList: "Να διαγραφεί η τρέχουσα λίστα XLSX και η πρόοδός της;",
    missingProduct: "Το προϊόν δεν υπάρχει στη λίστα αποθέματος",
    warningAdvice: "Έλεγξε τις γραμμές στο αρχικό XLSX.",
  },
  fbs: {
    storage: fbsPickListStorage,
    home: "/#fbs-pick",
    format: "XLSX",
    title: "Συλλογή για κατάστημα και FBS",
    emptyTitle: "Δεν υπάρχει ενεργή λίστα συλλογής",
    emptyDescription: "Ανέβασε το XLSX με τις ποσότητες για κατάστημα και FBS.",
    newList: "Νέα λίστα συλλογής",
    confirmNewList: "Να διαγραφεί η λίστα συλλογής για κατάστημα και FBS και η πρόοδός της;",
    missingProduct: "Το προϊόν δεν υπάρχει στη λίστα συλλογής",
    warningAdvice: "Έλεγξε τις γραμμές στο αρχικό XLSX.",
  },
} as const;

function normalizeCode(value: string) {
  return value.replace(/\D/g, "");
}

function matchesSearch(product: Product, query: string, isXlsx: boolean) {
  return !query || [product.title, product.ean, isXlsx ? product.category : product.mpn]
    .some((value) => value.toLowerCase().includes(query));
}

export default function ChecklistPage({ source = "pdf" }: { source?: keyof typeof checklistSources }) {
  const router = useRouter();
  const settings = checklistSources[source];
  const { storage } = settings;
  const isXlsx = source === "xlsx";
  const isFbs = source === "fbs";
  const [{ order, exitingIds }, setChecklist] = useState<{ order: StoredOrder | null; exitingIds: ReadonlySet<string> }>({
    order: null,
    exitingIds: new Set(),
  });
  const setOrder = useCallback((action: SetStateAction<StoredOrder | null>) => {
    setChecklist((current) => {
      const next = typeof action === "function" ? action(current.order) : action;
      return next === current.order ? current : { ...current, order: next };
    });
  }, []);
  const [isLoading, setIsLoading] = useState(true);
  const [storageError, setStorageError] = useState("");
  const leavingRef = useRef(false);
  const [filter, setFilter] = useState<Filter>("pending");
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerTargetId, setScannerTargetId] = useState<string | null>(null);
  const [scannerDestination, setScannerDestination] = useState<PickDestination>();
  const [scanDestination, setScanDestination] = useState<PickDestination | "">("");
  const scanInputRef = useRef<HTMLInputElement>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void storage.read().then((stored) => {
      if (!cancelled) setOrder(stored);
    }).catch((error: unknown) => {
      if (!cancelled) setStorageError(storageErrorMessage(error));
    }).finally(() => {
      if (!cancelled) setIsLoading(false);
    });
    return () => { cancelled = true; };
  }, [setOrder, storage]);

  useEffect(() => {
    if (!order || leavingRef.current) return;
    let cancelled = false;
    void storage.write(order).then(() => {
      if (!cancelled) setStorageError("");
    }).catch((error: unknown) => {
      if (!cancelled) setStorageError(`Η τελευταία πρόοδος δεν αποθηκεύτηκε. ${storageErrorMessage(error)}`);
    });
    return () => { cancelled = true; };
  }, [order, storage]);

  useEffect(() => {
    const timeout = feedback ? window.setTimeout(() => setFeedback(null), 3600) : undefined;
    return () => { if (timeout) window.clearTimeout(timeout); };
  }, [feedback]);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 420);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const allProducts = useMemo(() => order?.products ?? [], [order]);
  const products = useMemo(() => isXlsx ? allProducts.filter((product) => !product.removedFromStockList) : allProducts, [allProducts, isXlsx]);
  const unitCount = useMemo(() => products.reduce((sum, product) => sum + (product.completedManually ? product.pickedQuantity : product.quantity), 0), [products]);
  const pickedUnits = useMemo(() => products.reduce((sum, product) => sum + product.pickedQuantity, 0), [products]);
  const completedProducts = useMemo(() => products.filter(isProductComplete).length, [products]);
  const fbsProgress = useMemo(() => {
    if (!isFbs) return null;
    return products.reduce((sum, product) => {
      const progress = getDestinationProgress(product, "fbs");
      return { quantity: sum.quantity + progress.quantity, pickedQuantity: sum.pickedQuantity + progress.pickedQuantity };
    }, { quantity: 0, pickedQuantity: 0 });
  }, [isFbs, products]);

  const updateQuantity = useCallback((id: string, nextQuantity: number) => {
    if (leavingRef.current) return;
    setOrder((current) => current ? { ...current, products: current.products.map((product) => (
      product.id === id && !product.completedManually && !product.removedFromStockList
        ? { ...product, pickedQuantity: Math.max(0, Math.min(product.quantity, nextQuantity)) }
        : product
    )) } : current);
  }, [setOrder]);

  const updateDestination = useCallback((id: string, destination: PickDestination, change: number) => {
    if (leavingRef.current) return;
    const animate = isFbs && filter === "pending" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const query = search.trim().toLowerCase();
    setChecklist((current) => {
      if (!current.order) return current;
      const product = current.order.products.find((item) => item.id === id);
      if (!product) return current;
      const next = adjustDestinationProgress(product, destination, change);
      if (next === product) return current;
      const exits = animate && !isProductComplete(product) && isProductComplete(next) && matchesSearch(next, query, false);
      return {
        order: { ...current.order, products: current.order.products.map((item) => item.id === id ? next : item) },
        exitingIds: exits ? new Set(current.exitingIds).add(id) : current.exitingIds,
      };
    });
  }, [filter, isFbs, search]);

  const updateFbsQuantity = useCallback((id: string, quantity: number) => {
    if (leavingRef.current) return;
    const product = products.find((item) => item.id === id);
    if (!product) return;
    const updated = editFbsQuantity(product, quantity);
    if (updated === product) return;
    setOrder((current) => current ? { ...current, products: current.products.map((product) =>
      product.id === id ? editFbsQuantity(product, quantity) : product,
    ) } : current);
    const previousFbs = getDestinationProgress(product, "fbs");
    const currentFbs = getDestinationProgress(updated, "fbs");
    const moved = currentFbs.pickedQuantity - previousFbs.pickedQuantity;
    setFeedback({
      type: "success",
      title: `FBS · ${product.ean} · ${quantity} τεμ.`,
      detail: moved === 0 ? undefined : `Μετέφερε ${Math.abs(moved)} ήδη συλλεγμένα τεμ. ${moved < 0 ? "από FBS στο κατάστημα" : "από το κατάστημα στο FBS"}.`,
    });
  }, [products, setOrder]);

  function attachFbsWorkbook(file: File, parsedAt: string) {
    if (leavingRef.current) return;
    setOrder((current) => current?.parsedAt === parsedAt ? { ...current, fbsWorkbook: file } : current);
  }

  function toggleCompletion(id: string) {
    if (!isXlsx || leavingRef.current) return;
    setOrder((current) => current ? { ...current, products: current.products.map((product) => (
      product.id === id && !product.removedFromStockList && product.pickedQuantity > 0 && product.pickedQuantity < product.quantity
        ? { ...product, completedManually: !product.completedManually }
        : product
    )) } : current);
  }

  function setProductRemoved(product: Product, removed: boolean) {
    if (!isXlsx || leavingRef.current) return;
    setOrder((current) => current ? { ...current, products: current.products.map((item) => (
      item.id === product.id ? { ...item, removedFromStockList: removed } : item
    )) } : current);
    setFeedback({ type: "success", title: removed ? "Μεταφέρθηκε στα Αφαιρεμένα" : "Επανήλθε στη λίστα", detail: product.title });
  }

  const showScanFeedback = useCallback((nextFeedback: Feedback) => {
    setFeedback(nextFeedback);
  }, []);

  const handleScan = useCallback((rawValue: string, targetProductId?: string | null, destination?: PickDestination) => {
    const ean = normalizeCode(rawValue);
    if (!ean) return;
    const targetProduct = targetProductId ? products.find((item) => item.id === targetProductId) : undefined;

    if (targetProduct && normalizeCode(targetProduct.ean) !== ean) {
      showScanFeedback({
        type: "error",
        title: "Λάθος προϊόν",
        detail: `Αναμενόμενο EAN: ${targetProduct.ean} · Σκαναρίστηκε: ${ean}`,
      });
      return;
    }

    const matchingProducts = targetProduct ? [targetProduct] : products.filter((item) => normalizeCode(item.ean) === ean);
    const product = matchingProducts.find((item) => !isProductComplete(item)) ?? matchingProducts[0];
    if (!product) {
      showScanFeedback({ type: "error", title: settings.missingProduct, detail: `EAN: ${ean}` });
      return;
    }
    if (destination) {
      const { quantity, pickedQuantity } = getDestinationProgress(product, destination);
      const label = destinationLabels[destination];
      if (quantity === 0 || pickedQuantity >= quantity) {
        showScanFeedback({
          type: "error",
          title: quantity === 0 ? `Δεν υπάρχει ποσότητα για ${label}` : `Η ποσότητα για ${label} έχει ήδη συλλεχθεί`,
          detail: `EAN: ${ean}`,
        });
        return;
      }
      updateDestination(product.id, destination, 1);
      showScanFeedback({
        type: "success",
        title: product.pickedQuantity + 1 === product.quantity ? `Ολοκληρώθηκε: ${ean}` : `Προστέθηκε για ${label}: ${ean}`,
        detail: `${label} · ${pickedQuantity + 1} / ${quantity}`,
      });
      return;
    }
    if (isProductComplete(product)) {
      showScanFeedback({ type: "error", title: "Το προϊόν έχει ήδη ολοκληρωθεί", detail: `${product.pickedQuantity} / ${product.quantity}` });
      return;
    }

    const next = product.pickedQuantity + 1;
    updateQuantity(product.id, next);
    showScanFeedback(next === product.quantity ? { type: "success", title: `Ολοκληρώθηκε: ${product.title}` } : { type: "success", title: `Προστέθηκε: ${product.title}`, detail: `${next} / ${product.quantity}` });
  }, [products, settings.missingProduct, showScanFeedback, updateDestination, updateQuantity]);

  const scannerTargetProduct = useMemo(
    () => (scannerTargetId ? products.find((product) => product.id === scannerTargetId) : undefined),
    [products, scannerTargetId],
  );

  const closeScanner = useCallback(() => {
    setIsScannerOpen(false);
    setScannerTargetId(null);
    setScannerDestination(undefined);
  }, []);

  const openProductScanner = useCallback((productId: string | null, destination?: PickDestination) => {
    setFeedback(null);
    setScannerTargetId(productId);
    setScannerDestination(destination);
    setIsScannerOpen(true);
  }, []);

  const handleCameraDetected = useCallback((code: string) => {
    closeScanner();
    handleScan(code, scannerTargetId, scannerDestination);
  }, [closeScanner, handleScan, scannerDestination, scannerTargetId]);

  function returnToPending(id: string) {
    if (leavingRef.current) return;
    const product = products.find((item) => item.id === id);
    if (!product) return;
    const updated = resetPickedProgress(product);
    if (updated === product) return;
    setOrder((current) => current ? { ...current, products: current.products.map((item) => item.id === id ? updated : item) } : current);
    setFeedback({ type: "success", title: "Επέστρεψε στα εκκρεμή", detail: product.ean || product.title });
  }

  function resetProgress() {
    if (leavingRef.current) return;
    if (!window.confirm("Να μηδενιστεί η πρόοδος συλλογής;")) return;
    clearExits();
    setOrder((current) => current ? { ...current, products: current.products.map((product) => ({
      ...product,
      pickedQuantity: 0,
      ...(product.completedManually && { completedManually: false }),
      ...(product.fbsAllocation && { fbsAllocation: { ...product.fbsAllocation, pickedQuantity: 0 } }),
    })) } : current);
  }

  function clearExits() {
    setChecklist((current) => current.exitingIds.size ? { ...current, exitingIds: new Set() } : current);
  }

  function finishExit(id: string) {
    setChecklist((current) => {
      if (!current.exitingIds.has(id)) return current;
      const exitingIds = new Set(current.exitingIds);
      exitingIds.delete(id);
      return { ...current, exitingIds };
    });
  }

  async function newOrder() {
    if (leavingRef.current) return;
    if (!window.confirm(settings.confirmNewList)) return;
    leavingRef.current = true;
    try {
      await storage.clear();
      router.push(settings.home);
    } catch (error) {
      leavingRef.current = false;
      setStorageError(storageErrorMessage(error));
    }
  }

  const visibleProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = filter === "removed"
      ? allProducts.filter((product) => product.removedFromStockList)
      : products.filter((product) => filter === "all" ||
        isProductComplete(product) === (filter === "completed") ||
        (filter === "pending" && exitingIds.has(product.id)),
      );
    return filtered
      .filter((product) => matchesSearch(product, query, isXlsx))
      .sort((a, b) => (filter === "pending" ? 0 : Number(isProductComplete(a)) - Number(isProductComplete(b))) || a.originalIndex - b.originalIndex);
  }, [allProducts, exitingIds, filter, isXlsx, products, search]);

  const groupedProducts = useMemo(() => {
    if (isXlsx || isFbs) {
      const categories = new Map<string, Product[]>();
      for (const product of visibleProducts) {
        const group = categories.get(product.category);
        if (group) group.push(product);
        else categories.set(product.category, [product]);
      }
      return Array.from(categories, ([category, products]) => ({ category, products }));
    }

    const groups: Array<{ category: string; products: Product[] }> = [];
    visibleProducts.forEach((product) => {
      const previous = groups[groups.length - 1];
      if (previous?.category === product.category && (previous.products[0]?.pickedQuantity === previous.products[0]?.quantity) === (product.pickedQuantity === product.quantity)) previous.products.push(product);
      else groups.push({ category: product.category, products: [product] });
    });
    return groups;
  }, [isFbs, isXlsx, visibleProducts]);

  const hasRemoved = allProducts.length > products.length;
  let emptyProductsTitle = "Δεν βρέθηκαν προϊόντα";
  let emptyProductsDescription = "Δοκίμασε διαφορετικό φίλτρο ή όρο αναζήτησης.";
  if (filter === "removed" && !hasRemoved) {
    emptyProductsTitle = "Δεν υπάρχουν αφαιρεμένα προϊόντα";
    emptyProductsDescription = "Τα προϊόντα που αφαιρείς από τη λίστα εμφανίζονται εδώ.";
  } else if (isXlsx && filter !== "removed" && !products.length) {
    emptyProductsTitle = "Η λίστα FBS είναι κενή";
    emptyProductsDescription = hasRemoved
      ? "Μπορείς να επαναφέρεις προϊόντα από τα Αφαιρεμένα."
      : "Ανέβασε ένα XLSX για να ξεκινήσεις νέα συλλογή.";
  }

  if (isLoading || (!order && storageError)) {
    return <main className="min-h-screen bg-cream px-5 py-12 text-center text-ink"><Logo /><p role="status" className="mt-12">{isLoading ? "Φόρτωση αποθηκευμένης λίστας…" : storageError}</p>{!isLoading && <button type="button" className="mt-6 rounded-xl bg-teal px-5 py-3 text-white" onClick={() => window.location.reload()}>Δοκίμασε ξανά</button>}</main>;
  }

  if (!order) {
    return (
      <main className="min-h-screen bg-cream px-5 py-5 sm:px-8 lg:px-12">
        <div className="mx-auto flex min-h-[90vh] max-w-5xl flex-col"><header><Logo /></header><div className="flex flex-1 flex-col items-center justify-center text-center"><div className="grid size-16 place-items-center rounded-2xl bg-mint text-teal"><FilePlus2 size={27} /></div><h1 className="mt-6 font-display text-4xl font-semibold tracking-[-0.06em] text-ink">{settings.emptyTitle}</h1><p className="mt-3 max-w-md text-muted">{settings.emptyDescription}</p><button type="button" onClick={() => router.push(settings.home)} className="mt-8 rounded-2xl bg-teal px-5 py-3 text-sm font-bold text-white transition hover:bg-ink">Ανέβασε {settings.format}</button></div></div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-cream text-ink">
      {isScannerOpen && (
        <BarcodeScanner
          expectedProduct={scannerTargetProduct}
          destinationLabel={scannerDestination ? destinationLabels[scannerDestination] : undefined}
          onDetected={handleCameraDetected}
          onClose={closeScanner}
        />
      )}
      {showScrollTop && <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="fixed bottom-5 left-5 z-30 grid size-10 place-items-center rounded-xl border border-line bg-white/95 text-muted shadow-lg backdrop-blur transition hover:border-teal hover:bg-teal hover:text-white sm:bottom-7 sm:left-8" aria-label="Επιστροφή στην κορυφή" title="Πάνω"><ArrowUp size={17} /></button>}
      <header className="sticky top-0 z-20 border-b border-line/80 bg-cream/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-5 py-4 sm:px-8 lg:px-12"><Logo /><div className="flex items-center gap-2"><button type="button" onClick={resetProgress} className="hidden items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-muted transition hover:bg-white hover:text-ink sm:flex"><RotateCcw size={15} /> Μηδενισμός προόδου</button><button type="button" onClick={newOrder} className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-xs font-bold text-ink transition hover:border-coral hover:text-coral"><FilePlus2 size={15} /> <span className="hidden sm:inline">{settings.newList}</span><span className="sm:hidden">Νέα</span></button></div></div>
      </header>
      <div className="mx-auto max-w-[1440px] px-5 pb-16 pt-7 sm:px-8 lg:px-12 lg:pt-10">
        {!!order.warnings?.length && (isFbs ? (
          <details className="mb-6 break-words rounded-2xl border border-coral/40 bg-coral/10 p-4 text-sm text-ink">
            <summary className="cursor-pointer font-semibold">Παρατηρήσεις εισαγωγής ({order.warnings.length})</summary>
            <ul className="mt-3 space-y-2">
              {order.warnings.map((warning, index) => <li key={index}><span className="font-semibold">{warning.productTitle}</span> — {warning.message}</li>)}
            </ul>
          </details>
        ) : <div role="alert" className="mb-6 rounded-2xl border border-coral/40 bg-coral/10 px-4 py-4 text-sm text-coral"><p className="font-bold">Προσοχή: η λίστα δεν είναι πλήρης</p><p className="mt-2">Οι παρακάτω προβληματικές γραμμές δεν μπήκαν στη συλλογή. Η πρόοδος αφορά μόνο τα {products.length} προϊόντα που διαβάστηκαν πλήρως. {settings.warningAdvice}</p><ul className="mt-3 space-y-2">{order.warnings.map((warning, index) => <li key={index}><span className="font-semibold">{warning.productTitle}</span> — {warning.message}</li>)}</ul></div>)}
        {storageError && <div role="alert" className="mb-6 rounded-2xl border border-coral/40 bg-coral/10 px-4 py-3 text-sm text-coral"><p>{storageError}</p><button type="button" className="mt-2 underline" onClick={() => { void storage.write(order).then(() => setStorageError("")).catch((error: unknown) => setStorageError(storageErrorMessage(error))); }}>Επανάληψη αποθήκευσης</button></div>}
        <div className="mb-7">
          <button type="button" onClick={() => router.push(settings.home)} className="mb-4 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.15em] text-muted transition hover:text-teal"><ArrowLeft size={14} /> {isXlsx ? "αρχική" : "νέα εισαγωγή"}</button>
          <h1 className="font-display text-4xl font-semibold tracking-[-0.07em] sm:text-5xl">{settings.title}</h1>
          <p className="mt-2 text-sm text-muted">{order.sourceName} <span className="mx-2 text-line">·</span> έτοιμη για συλλογή</p>
          {isFbs && <FbsWorkbookExport order={order} onAttach={attachFbsWorkbook} />}
        </div>
        {feedback && <div className={`mb-6 flex items-center gap-3 rounded-2xl border px-4 py-3.5 text-sm font-semibold shadow-sm ${feedback.type === "success" ? "border-teal/20 bg-mint text-teal" : "border-coral/30 bg-coral/10 text-coral"}`}><div className={`grid size-7 shrink-0 place-items-center rounded-full ${feedback.type === "success" ? "bg-teal text-white" : "bg-coral text-white"}`}>{feedback.type === "success" ? <Check size={15} strokeWidth={3} /> : <AlertTriangle size={15} />}</div><div className="min-w-0 flex-1"><p className="truncate">{feedback.title}</p>{feedback.detail && <p className="mt-0.5 text-xs font-medium opacity-75">{feedback.detail}</p>}</div><button type="button" onClick={() => setFeedback(null)} aria-label="Κλείσιμο μηνύματος"><X size={16} /></button></div>}
        <div className="sticky top-[73px] z-10 -mx-5 mb-1 border-y border-line/80 bg-cream/90 px-5 py-2 backdrop-blur-md sm:-mx-8 sm:px-8 lg:-mx-12 lg:px-12">
          <div className="mx-auto max-w-[1440px]">
            {!isFbs && !!order.warnings?.length && <p className="mb-2 text-xs font-bold text-coral">Μερική λίστα · {order.warnings.length} προβληματικές γραμμές — έλεγξε το {settings.format}</p>}
            <ProgressHeader compact productCount={products.length} unitCount={unitCount} pickedUnits={pickedUnits} completedProducts={completedProducts} />
            {fbsProgress && (
              <div aria-label="Πρόοδος ανά προορισμό" className="mt-2 flex flex-wrap gap-2 text-xs font-semibold tabular-nums">
                <span className="rounded-lg border border-line bg-white px-2.5 py-1">Κατάστημα {pickedUnits - fbsProgress.pickedQuantity} / {unitCount - fbsProgress.quantity} τεμ.</span>
                <span className="rounded-lg border border-teal/20 bg-mint px-2.5 py-1">FBS {fbsProgress.pickedQuantity} / {fbsProgress.quantity} τεμ.</span>
              </div>
            )}
          </div>
        </div>
        {isFbs && (
          <form
            aria-label="Σάρωση EAN"
            className="mt-6 grid grid-cols-1 items-end gap-3 rounded-2xl border border-line bg-white p-4 sm:grid-cols-2 md:grid-cols-[minmax(11rem,0.65fr)_minmax(0,1fr)_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              const input = scanInputRef.current;
              if (!scanDestination || !input || !input.value.trim()) return;
              handleScan(input.value, null, scanDestination);
              input.value = "";
              input.focus();
            }}
          >
            <label className="grid min-w-0 gap-1 text-xs font-bold">
              Προορισμός σάρωσης
              <select
                value={scanDestination}
                onChange={(event) => {
                  const value = event.target.value;
                  setScanDestination(value === "store" || value === "fbs" ? value : "");
                }}
                className="h-10 w-full min-w-0 rounded-lg border border-line bg-white px-2 text-sm"
              >
                <option value="">Επίλεξε προορισμό</option>
                <option value="store">Κατάστημα</option>
                <option value="fbs">FBS</option>
              </select>
            </label>
            <label className="grid min-w-0 gap-1 text-xs font-bold">
              Κωδικός EAN
              <input ref={scanInputRef} inputMode="numeric" autoComplete="off" disabled={!scanDestination} className="h-10 w-full min-w-0 rounded-lg border border-line px-3 text-sm disabled:bg-cream" />
            </label>
            <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:justify-self-end md:col-span-1">
              <button type="submit" disabled={!scanDestination} className="h-10 rounded-lg bg-teal px-3 text-sm font-bold text-white disabled:bg-line disabled:text-muted">Καταχώριση</button>
              <button type="button" disabled={!scanDestination} onClick={() => { if (scanDestination) openProductScanner(null, scanDestination); }} className="flex h-10 items-center justify-center gap-2 rounded-lg border border-line px-3 text-sm font-bold text-teal disabled:text-muted">
                <Camera size={16} aria-hidden="true" /> Κάμερα
              </button>
            </div>
          </form>
        )}
        <div className="mt-7">
          <FilterControls
            filter={filter}
            search={search}
            onFilterChange={(next) => {
              if (next !== filter) clearExits();
              setFilter(next);
            }}
            onSearchChange={(next) => { clearExits(); setSearch(next); }}
            searchPlaceholder={isXlsx ? "Αναζήτηση EAN, ονόματος ή κατηγορίας" : isFbs ? "Αναζήτηση EAN" : undefined}
            showRemoved={isXlsx}
          />
        </div>
        <div className="mt-8 space-y-8">
          {groupedProducts.length > 0 ? groupedProducts.map((group, groupIndex) => (
            <section key={isXlsx || isFbs ? group.category : `${group.category}-${group.products[0]?.originalIndex ?? groupIndex}`}>
              <div className="mb-3 flex items-center gap-3">
                <h2 className="font-display text-xl font-semibold tracking-[-0.04em] text-ink">{group.category}</h2>
                <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-muted shadow-sm">{group.products.length}</span>
              </div>
              <div className="space-y-3">
                {group.products.map((product) => {
                  const exiting = exitingIds.has(product.id);
                  const card = (
                    <ProductRow
                      key={product.id}
                      product={product}
                      onChangeQuantity={updateQuantity}
                      onCollect={openProductScanner}
                      onAdjustDestination={isFbs ? updateDestination : undefined}
                      onEditFbsQuantity={isFbs ? updateFbsQuantity : undefined}
                      onToggleCompletion={isXlsx ? toggleCompletion : undefined}
                      onSetRemoved={isXlsx ? setProductRemoved : undefined}
                      onReturnToPending={exiting ? undefined : returnToPending}
                    />
                  );
                  if (!isFbs) return card;
                  return (
                    <div
                      key={product.id}
                      inert={exiting}
                      className={exiting ? "picking-card-exit" : undefined}
                      onAnimationEnd={exiting ? (event) => {
                        if (event.target === event.currentTarget) finishExit(product.id);
                      } : undefined}
                    >
                      <div>{card}</div>
                    </div>
                  );
                })}
              </div>
            </section>
          )) : <div className="rounded-[26px] border border-dashed border-line bg-white px-6 py-16 text-center"><p className="font-display text-xl font-semibold tracking-[-0.04em]">{emptyProductsTitle}</p><p className="mt-2 text-sm text-muted">{emptyProductsDescription}</p></div>}
        </div>
      </div>
    </main>
  );
}
