import type { Sheet } from "read-excel-file/browser";
import type { ParseWarning, Product } from "@/types/product";
import { readEan, readInteger, XLSX_DEFAULT_CATEGORY } from "./parseStockList";

type Row = Sheet["data"][number];

const expectedColumn = 1;
const fbsColumn = 5;

function isHeader(value: Row[number] | undefined) {
  if (typeof value !== "string") return false;
  const text = value.trim().toLowerCase().replace(/\s+/g, " ");
  return text === "κωδικός σάρωσης" || text === "ean";
}

function readList(rows: Row[], eanColumn: number, label: string, warnings: ParseWarning[]) {
  const quantities = new Map<string, number>();
  const entries = new Map<string, Array<{ row: number; quantity: number }>>();
  const firstProduct = isHeader(rows[0]?.[eanColumn]) ? 1 : 0;
  for (let index = firstProduct; index < rows.length; index += 1) {
    const rawEan = rows[index][eanColumn];
    const rawQuantity = rows[index][eanColumn + 1];
    if ([rawEan, rawQuantity].every((value) => value == null || value === "")) continue;

    const ean = readEan(rawEan);
    if (!ean) {
      warnings.push({ productTitle: `Γραμμή ${index + 1} (${label})`, message: "Μη έγκυρο ή κενό EAN." });
      continue;
    }

    const blankQuantity = rawQuantity == null || (typeof rawQuantity === "string" && !rawQuantity.trim());
    const quantity = eanColumn === fbsColumn && blankQuantity ? 0 : readInteger(rawQuantity);
    const total = (quantities.get(ean) ?? 0) + (quantity ?? 0);
    if (quantity === null || quantity < 0 || !Number.isSafeInteger(total)) {
      throw new Error(`Γραμμή ${index + 1}, στήλες ${label} · έλεγξε την ποσότητα για το EAN ${ean}.`);
    }
    quantities.set(ean, total);
    const eanEntries = entries.get(ean) ?? [];
    eanEntries.push({ row: index + 1, quantity });
    entries.set(ean, eanEntries);
  }
  return { quantities, entries };
}

export function parseFbsPickList(sheets: Sheet[]) {
  const candidates = sheets.filter(({ data }) =>
    isHeader(data[0]?.[expectedColumn]) || data.some((row) => readEan(row[expectedColumn]) !== null),
  );
  if (candidates.length === 0) {
    throw new Error("Χρειάζεται ένα φύλλο με EAN στη στήλη B και ποσότητες στη C.");
  }
  if (candidates.length > 1) {
    throw new Error("Βρέθηκαν λίστες σε περισσότερα από ένα φύλλα. Κράτησε τις δύο λίστες σε ένα φύλλο.");
  }

  const warnings: ParseWarning[] = [];
  const { data, sheet } = candidates[0];
  const { quantities: expected, entries: expectedEntries } = readList(data, expectedColumn, "B–C", warnings);
  const { quantities: fbs, entries: fbsEntries } = readList(data, fbsColumn, "F–G", warnings);
  if (!expected.size) throw new Error("Δεν βρέθηκαν έγκυρα EAN στη στήλη B.");

  const products = Array.from(expected, ([ean, quantity], originalIndex): Product => {
    const fbsQuantity = fbs.get(ean) ?? 0;
    if (fbsQuantity > quantity) {
      throw new Error(`EAN ${ean} · Η ποσότητα FBS (${fbsQuantity}) υπερβαίνει τη συνολική ποσότητα (${quantity}).`);
    }
    return {
      id: `fbs-pick-${ean}`,
      title: ean,
      ean,
      mpn: "",
      category: XLSX_DEFAULT_CATEGORY,
      quantity,
      pickedQuantity: 0,
      fbsAllocation: { quantity: fbsQuantity, pickedQuantity: 0 },
      originalIndex,
    };
  });
  const fbsOnly = Array.from(fbs.keys()).filter((ean) => !expected.has(ean));
  if (fbsOnly.length) {
    warnings.push({
      productTitle: `${fbsOnly.length} EAN μόνο στη στήλη F`,
      message: `Δεν μπήκαν στη συλλογή γιατί λείπουν από τη στήλη B. EAN: ${fbsOnly.join(", ")}.`,
    });
  }
  return { products, warnings, sheet, fbsEntries, expectedEntries };
}
