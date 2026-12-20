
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
    priceCents: 50,
    active: true
  },
  {
    id: "museum-of-the-future",
    name: "Museum of the Future Knalltüte",
    priceCents: 50,
    active: true
  },
  {
    id: "pastel-dreams",
    name: "Pastel Dreams Knalltüte",
    priceCents: 50,
    active: true
  },
  {
    id: "space-club",
    name: "Space Club Knalltüte",
    priceCents: 50,
    active: true
  },
  {
    id: "garden-party",
    name: "Garden Party Knalltüte",
    priceCents: 50,
    active: true
  },
  {
    id: "neon-splash",
    name: "Neon Splash Knalltüte",
    priceCents: 50,
    active: true
  },
  {
    id: "golden-moments",
    name: "Golden Moments Knalltüte",
    priceCents: 50,
    active: true
  },
  {
    id: "pixel-party",
    name: "Pixel Party Knalltüte",
    priceCents: 50,
    active: true
  },
  {
    id: "summer-postcard",
    name: "Summer Postcard Knalltüte",
    priceCents: 50,
    active: true
  },
  {
    id: "minimal-edition",
    name: "Minimal Edition Knalltüte",
    priceCents: 50,
    active: true
  },
  {
    id: "art-collection",
    name: "Art Collection Knalltüte",
    priceCents: 50,
    active: true
  },
  {
    id: "color-explosion",
    name: "Color Explosion Knalltüte",
    priceCents: 50,
    active: true
  }
];

export function getProduct(id: string): Product | undefined {
  return products.find(
    product => product.id === id && product.active
  );
}
