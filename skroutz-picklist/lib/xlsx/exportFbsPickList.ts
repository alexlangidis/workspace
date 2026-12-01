import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import readWorkbook from "read-excel-file/browser";
import type { Product } from "@/types/product";
import { parseFbsPickList } from "./parseFbsPickList";

const xlsxMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function readXml(files: Record<string, Uint8Array>, path: string) {
  const contents = files[path];
  if (!contents) throw new Error("Δεν βρέθηκε το φύλλο στο αρχικό XLSX.");
  const document = new DOMParser().parseFromString(strFromU8(contents), "application/xml");
  if (document.getElementsByTagNameNS("*", "parsererror").length) {
    throw new Error("Δεν ήταν δυνατή η ανάγνωση της δομής του αρχικού XLSX.");
  }
  return document;
}

function resolvePart(source: string, target: string) {
  const base = new URL(source, "https://workbook.invalid/");
  return decodeURIComponent(new URL(target, base).pathname.slice(1));
}

function findSheetPath(files: Record<string, Uint8Array>, name: string) {
  const packageLinks = readXml(files, "_rels/.rels");
  const workbookLink = Array.from(packageLinks.getElementsByTagNameNS("*", "Relationship"))
    .find((link) => link.getAttribute("Type")?.endsWith("/officeDocument"));
  const workbookTarget = workbookLink?.getAttribute("Target");
  if (!workbookTarget) throw new Error("Δεν βρέθηκε το βιβλίο εργασίας στο XLSX.");
  const workbookPath = resolvePart("", workbookTarget);
  const workbook = readXml(files, workbookPath);
  const sheet = Array.from(workbook.getElementsByTagNameNS("*", "sheet")).find((item) => item.getAttribute("name") === name);
  const id = sheet && Array.from(sheet.attributes).find((attribute) => attribute.localName === "id" && attribute.namespaceURI)?.value;
  const directoryEnd = workbookPath.lastIndexOf("/") + 1;
  const linksPath = `${workbookPath.slice(0, directoryEnd)}_rels/${workbookPath.slice(directoryEnd)}.rels`;
  const links = readXml(files, linksPath);
  const target = Array.from(links.getElementsByTagNameNS("*", "Relationship"))
    .find((link) => link.getAttribute("Id") === id && link.getAttribute("Type")?.endsWith("/worksheet"))
    ?.getAttribute("Target");
  if (!target) throw new Error("Δεν βρέθηκε το φύλλο συλλογής στο XLSX.");
  return resolvePart(workbookPath, target);
}

function compareColumns(first: string, second: string) {
  return first.length - second.length || first.localeCompare(second);
}

function getCell(row: Element, column: string) {
  return Array.from(row.children).find((cell) => cell.getAttribute("r") === column + row.getAttribute("r"));
}

function getOrCreateCell(row: Element, column: string) {
  const existing = getCell(row, column);
  if (existing) return existing;
  const cell = row.ownerDocument.createElementNS(row.namespaceURI, "c");
  cell.setAttribute("r", column + row.getAttribute("r"));
  const next = Array.from(row.children).find((item) => {
    const nextColumn = item.getAttribute("r")?.match(/^[A-Z]+/)?.[0];
    return !!nextColumn && compareColumns(nextColumn, column) > 0;
  });
  row.insertBefore(cell, next ?? null);
  row.removeAttribute("spans");
  return cell;
}

function hasValue(cell: Element | undefined) {
  return cell && Array.from(cell.children).some(({ localName }) => ["f", "v", "is"].includes(localName));
}

function writeQuantity(cell: Element, quantity: number) {
  const formula = Array.from(cell.children).find((item) => item.localName === "f");
  if (formula && formula.getAttribute("t") && formula.getAttribute("t") !== "normal") {
    throw new Error(`Το κελί ${cell.getAttribute("r")} ανήκει σε ομάδα τύπων Excel. Μετέτρεψε τη στήλη G σε τιμές στο αρχικό XLSX και δοκίμασε ξανά.`);
  }
  if (formula) formula.textContent = String(quantity);
  Array.from(cell.children).find((item) => item.localName === "is")?.remove();
  const existingValue = Array.from(cell.children).find((item) => item.localName === "v");
  const value = existingValue ?? cell.ownerDocument.createElementNS(cell.namespaceURI, "v");
  value.textContent = String(quantity);
  if (!existingValue) {
    const extension = Array.from(cell.children).find((item) => item.localName === "extLst");
    cell.insertBefore(value, extension ?? null);
  }
  if (cell.hasAttribute("t")) cell.setAttribute("t", "n");
}

function writeEan(cell: Element, ean: string) {
  const inline = cell.ownerDocument.createElementNS(cell.namespaceURI, "is");
  const text = cell.ownerDocument.createElementNS(cell.namespaceURI, "t");
  text.textContent = ean;
  inline.appendChild(text);
  cell.setAttribute("t", "inlineStr");
  cell.insertBefore(inline, cell.firstChild);
}

export async function exportFbsPickList(source: Blob, products: Product[], verifySource: boolean): Promise<Blob> {
  const edits = products.filter(({ fbsAllocation }) => fbsAllocation?.originalQuantity !== undefined &&
    fbsAllocation.quantity !== fbsAllocation.originalQuantity);
  if (!verifySource && !edits.length) return source;

  const parsed = parseFbsPickList(await readWorkbook(source));
  if (verifySource) {
    const originals = new Map(parsed.products.map((product) => [product.ean, product]));
    if (originals.size !== products.length || products.some(({ ean, quantity, fbsAllocation }) => {
      const original = originals.get(ean);
      return original?.quantity !== quantity ||
        original?.fbsAllocation?.quantity !== (fbsAllocation?.originalQuantity ?? fbsAllocation?.quantity);
    })) {
      throw new Error("Το XLSX δεν ταιριάζει με την ενεργή λίστα. Επίλεξε το αρχικό αρχείο της εισαγωγής.");
    }
  }
  if (!edits.length) return source;

  const files = unzipSync(new Uint8Array(await source.arrayBuffer()));
  const path = findSheetPath(files, parsed.sheet);
  const worksheet = readXml(files, path);
  const namespace = worksheet.documentElement.namespaceURI;
  const sheetData = worksheet.getElementsByTagNameNS(namespace, "sheetData").item(0);
  if (!sheetData) throw new Error("Δεν βρέθηκε το περιεχόμενο του φύλλου συλλογής.");
  const rows = new Map(Array.from(sheetData.getElementsByTagNameNS(namespace, "row"), (row) => [Number(row.getAttribute("r")), row]));
  const mergedRanges = Array.from(worksheet.getElementsByTagNameNS(namespace, "mergeCell"), (cell) => cell.getAttribute("ref")?.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/));
  const isMerged = (column: string, row: number) => mergedRanges.some((range) => range &&
    compareColumns(range[1], column) <= 0 && compareColumns(range[3], column) >= 0 &&
    Number(range[2]) <= row && Number(range[4]) >= row,
  );

  for (const { ean, fbsAllocation } of edits) {
    if (!fbsAllocation) continue;
    const entries = parsed.fbsEntries.get(ean);
    if (!entries) {
      // Older lists may omit an EAN from F. Use a matching B row only if the FBS cells are free there.
      const sourceRow = parsed.expectedEntries.get(ean)?.find(({ row }) => {
        const element = rows.get(row);
        return element && !["F", "G", "H"].some((column) => hasValue(getCell(element, column))) &&
          !isMerged("F", row) && !isMerged("G", row);
      });
      const row = sourceRow && rows.get(sourceRow.row);
      if (!row) {
        throw new Error(`Το EAN ${ean} χρειάζεται διαθέσιμη θέση στην ίδια γραμμή. Βάλε τα ίδια EAN στις B και F στο XLSX.`);
      }
      writeEan(getOrCreateCell(row, "F"), ean);
      writeQuantity(getOrCreateCell(row, "G"), fbsAllocation.quantity);
      continue;
    }

    // Keep earlier quantities intact when possible, spreading reductions from the last row back.
    let remaining = fbsAllocation.quantity;
    for (const [index, entry] of entries.entries()) {
      const quantity = index === entries.length - 1 ? remaining : Math.min(entry.quantity, remaining);
      remaining -= quantity;
      if (quantity === entry.quantity) continue;
      const row = rows.get(entry.row);
      if (!row || isMerged("G", entry.row)) {
        throw new Error(`Το κελί G${entry.row} για το EAN ${ean} πρέπει να είναι διαθέσιμο και χωρίς συγχώνευση.`);
      }
      writeQuantity(getOrCreateCell(row, "G"), quantity);
    }
  }

  const dimension = worksheet.getElementsByTagNameNS(namespace, "dimension").item(0);
  const ref = dimension?.getAttribute("ref")?.match(/^([A-Z]+\d+)(?::([A-Z]+\d+))?$/);
  const end = (ref?.[2] ?? ref?.[1])?.match(/^([A-Z]+)(\d+)$/);
  if (dimension && ref && end && compareColumns(end[1], "G") < 0) {
    dimension.setAttribute("ref", `${ref[1]}:G${end[2]}`);
  }
  files[path] = strToU8(new XMLSerializer().serializeToString(worksheet));
  return new Blob([new Uint8Array(zipSync(files))], { type: xlsxMime });
}
