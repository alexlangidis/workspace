import type { Product } from "@/types/product";

export const destinationLabels = { store: "Κατάστημα", fbs: "FBS" };
export type PickDestination = keyof typeof destinationLabels;

export function getDestinationProgress(product: Product, destination: PickDestination) {
  const fbs = product.fbsAllocation ?? { quantity: 0, pickedQuantity: 0 };
  return destination === "fbs" ? fbs : {
    quantity: product.quantity - fbs.quantity,
    pickedQuantity: product.pickedQuantity - fbs.pickedQuantity,
  };
}

export function adjustDestinationProgress(product: Product, destination: PickDestination, change: number): Product {
  if (!product.fbsAllocation) return product;
  const { quantity, pickedQuantity } = getDestinationProgress(product, destination);
  const next = Math.max(0, Math.min(quantity, pickedQuantity + change));
  if (next === pickedQuantity) return product;
  return {
    ...product,
    pickedQuantity: product.pickedQuantity + (next - pickedQuantity),
    fbsAllocation: destination === "fbs"
      ? { ...product.fbsAllocation, pickedQuantity: next }
      : product.fbsAllocation,
  };
}

export function editFbsQuantity(product: Product, quantity: number): Product {
  const allocation = product.fbsAllocation;
  if (!allocation || !Number.isSafeInteger(quantity) || quantity < 0 ||
      quantity > product.quantity || allocation.quantity === quantity) return product;

  const storeCapacity = product.quantity - quantity;
  // Keep the number of scanned units and move only the units that no longer fit their destination.
  const pickedQuantity = Math.min(quantity, Math.max(allocation.pickedQuantity, product.pickedQuantity - storeCapacity));
  return {
    ...product,
    fbsAllocation: { quantity, pickedQuantity, originalQuantity: allocation.originalQuantity ?? allocation.quantity },
  };
}

export function isProductComplete(product: Product): boolean {
  return product.completedManually === true || product.pickedQuantity === product.quantity;
}

export function resetPickedProgress(product: Product): Product {
  if (product.pickedQuantity === 0 && !product.completedManually && (product.fbsAllocation?.pickedQuantity ?? 0) === 0) return product;
  return {
    ...product,
    pickedQuantity: 0,
    ...(product.completedManually && { completedManually: false }),
    ...(product.fbsAllocation && { fbsAllocation: { ...product.fbsAllocation, pickedQuantity: 0 } }),
  };
}
