import type { RentalCatalogItem } from '../types';

const sizeOrder = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'FREE'];

export function availableRentalSizes(items: RentalCatalogItem[]) {
  return [
    ...new Set(
      items.flatMap((item) =>
        item.sizes.filter((size) => !item.availableBySize || item.availableBySize[size] > 0),
      ),
    ),
  ].sort((a, b) => {
    const left = sizeOrder.indexOf(a);
    const right = sizeOrder.indexOf(b);
    return left >= 0 && right >= 0 ? left - right : a.localeCompare(b, 'vi', { numeric: true });
  });
}
