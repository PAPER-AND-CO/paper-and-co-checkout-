
export interface Product {
  id: string;
  name: string;
  priceCents: number;
  active: boolean;
}

export const products: Product[] = [
  {
    id: "retro-90s",
    name: "Retro 90's Knalltüte",
    priceCents: 70,
    active: true
  },
  {
    id: "museum-of-the-future",
    name: "Museum of the Future Knalltüte",
    priceCents: 70,
    active: true
  }
];

export function getProduct(id: string): Product | undefined {
  return products.find(
    product => product.id === id && product.active
  );
}
