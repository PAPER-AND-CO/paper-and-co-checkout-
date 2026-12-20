import { randomUUID } from "node:crypto";
import type { Cart } from "./cart.js";

export type OrderStatus = "pending" | "paid" | "cancelled";

export interface Order {
  orderId: string;
  status: OrderStatus;
  currency: "EUR";
  items: Cart["items"];
  subtotal: number;
  shipping: number;
  total: number;
  createdAt: string;
}

const orders = new Map<string, Order>();

export function createOrder(cart: Cart): Order {
  const order: Order = {
    orderId: `PC-${randomUUID().slice(0, 8).toUpperCase()}`,
    status: "pending",
    currency: "EUR",
    items: cart.items,
    subtotal: cart.subtotal,
    shipping: cart.shipping,
    total: cart.total,
    createdAt: new Date().toISOString()
  };

  orders.set(order.orderId, order);

  return order;
}

export function getOrder(orderId: string): Order | undefined {
  return orders.get(orderId);
}

export function updateOrderStatus(
  orderId: string,
  status: OrderStatus
): Order | undefined {
  const order = orders.get(orderId);

  if (!order) return undefined;

  order.status = status;
  return order;
}
