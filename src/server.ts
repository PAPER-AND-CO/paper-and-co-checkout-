
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { createCart } from "./cart.js";
import { createOrder } from "./orders.js";
import {
  initializeApp,
  cert,
  getApps
} from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

dotenv.config();

// Firebase verbinden
const serviceAccountJson =
  process.env.FIREBASE_SERVICE_ACCOUNT;

if (!serviceAccountJson) {
  throw new Error("FIREBASE_SERVICE_ACCOUNT fehlt.");
}

const serviceAccount = JSON.parse(serviceAccountJson);

if (!getApps().length) {
  initializeApp({
    credential: cert(serviceAccount)
  });
}

const db = getFirestore();

// Server starten
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "20kb" }));

// Startseite
app.get("/", (_req, res) => {
  res.json({
    system: "P&C Pay",
    company: "PAPER & CO.",
    status: "running",
    version: "1.0.0"
  });
});

// Gesundheitsprüfung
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

// Bestellung erstellen und speichern
app.post("/api/orders", async (req, res) => {
  try {
    const cart = createCart(req.body?.items);
    const order = createOrder(cart);

    await db.collection("orders")
      .doc(order.orderId)
      .set(order);

    res.status(201).json({
      success: true,
      order
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error instanceof Error
        ? error.message
        : "Bestellung konnte nicht gespeichert werden."
    });
  }
});

// Bestellung abrufen
app.get("/api/orders/:orderId", async (req, res) => {
  try {
    const snapshot = await db.collection("orders")
      .doc(req.params.orderId)
      .get();

    if (!snapshot.exists) {
      res.status(404).json({
        success: false,
        error: "Bestellung nicht gefunden."
      });
      return;
    }

    res.json({
      success: true,
      order: snapshot.data()
    });
  } catch {
    res.status(500).json({
      success: false,
      error: "Bestellung konnte nicht abgerufen werden."
    });
  }
});

// Bestellstatus aktualisieren (nur Testbetrieb!)
app.patch("/api/orders/:orderId/status", async (req, res) => {
  const allowedStatuses = [
    "pending",
    "paid",
    "cancelled"
  ];

  if (!allowedStatuses.includes(req.body?.status)) {
    res.status(400).json({
      success: false,
      error: "Ungültiger Bestellstatus."
    });
    return;
  }

  try {
    const orderRef = db.collection("orders")
      .doc(req.params.orderId);

    const snapshot = await orderRef.get();

    if (!snapshot.exists) {
      res.status(404).json({
        success: false,
        error: "Bestellung nicht gefunden."
      });
      return;
    }

    await orderRef.update({
      status: req.body.status
    });

    const updated = await orderRef.get();

    res.json({
      success: true,
      order: updated.data()
    });
  } catch {
    res.status(500).json({
      success: false,
      error: "Bestellstatus konnte nicht aktualisiert werden."
    });
  }
});

// Server starten
app.listen(PORT, () => {
  console.log(`P&C Pay running on port ${PORT}`);
});
