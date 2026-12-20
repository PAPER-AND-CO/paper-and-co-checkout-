import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { createCart } from "./cart.js";
import {
  createOrder,
  getOrder,
  updateOrderStatus
} from "./orders.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "20kb" }));

app.get("/", (_req, res) => {
  res.json({
    system: "P&C Pay",
    company: "PAPER & CO.",
    status: "running",
    version: "1.0.0"
  });
});

app.get("/api/health", (_req, res) => {
  res.json({
    success: true,
    service: "P&C Pay Core",
    status: "operational"
  });
});

// Warenkorb berechnen
app.post("/api/cart/preview", (req, res) => {
  try {
    const cart = createCart(req.body?.items);

    res.json({
      success: true,
      currency: "EUR",
      cart
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error instanceof Error
        ? error.message
        : "Warenkorb konnte nicht berechnet werden."
    });
  }
});

// Bestellung erstellen
app.post("/api/orders", (req, res) => {
  try {
    const cart = createCart(req.body?.items);
    const order = createOrder(cart);

    res.status(201).json({
      success: true,
      order
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error instanceof Error
        ? error.message
        : "Bestellung konnte nicht erstellt werden."
    });
  }
});

// Bestellung abrufen
app.get("/api/orders/:orderId", (req, res) => {
  const order = getOrder(req.params.orderId);

  if (!order) {
    return res.status(404).json({
      success: false,
      error: "Bestellung nicht gefunden."
    });
  }

  res.json({
    success: true,
    order
  });
});

// Bestellstatus aktualisieren
app.patch("/api/orders/:orderId/status", (req, res) => {
  const allowedStatuses = ["pending", "paid", "cancelled"];

  if (!allowedStatuses.includes(req.body?.status)) {
    return res.status(400).json({
      success: false,
      error: "Ungültiger Bestellstatus."
    });
  }

  const order = updateOrderStatus(
    req.params.orderId,
    req.body.status
  );

  if (!order) {
    return res.status(404).json({
      success: false,
      error: "Bestellung nicht gefunden."
    });
  }

  res.json({
    success: true,
    order
  });
});

app.listen(PORT, () => {
  console.log(`P&C Pay running on port ${PORT}`);
});
