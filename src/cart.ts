
import { getProduct } from "./catalog.js";

export interface CartItemInput {
  productId: string;
  quantity: number;
}

export interface CartItem {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface Cart {
  items: CartItem[];
  subtotal: number;
  shipping: number;
  total: number;
}

const SHIPPING_FEE = 120;

export function createCart(input: CartItemInput[]): Cart {
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error("Der Warenkorb ist leer.");
  }

  const quantities = new Map<string, number>();

  for (const item of input) {
    if (
      !item.productId ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 500
    ) {
      throw new Error("Ungültige Warenkorbposition.");
    }

    quantities.set(
      item.productId,
      (quantities.get(item.productId) || 0) + item.quantity
    );
  }

  const items: CartItem[] = [];

  for (const [productId, quantity] of quantities) {
    const product = getProduct(productId);

    if (!product) {
      throw new Error(`Produkt nicht gefunden: ${productId}`);
    }

    items.push({
      productId,
      name: product.name,
      quantity,
      unitPrice: product.priceCents,
      totalPrice: product.priceCents * quantity
    });
  }

  const subtotal = items.reduce(
    (sum, item) => sum + item.totalPrice,
    0
  );

  return {
    items,
    subtotal,
    shipping: SHIPPING_FEE,
    total: subtotal + SHIPPING_FEE
  };
}
