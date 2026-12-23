import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import Stripe from "stripe";
import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";

import { createCart } from "./cart.js";
import { createOrder } from "./orders.js";

import {
  initializeApp,
  cert,
  getApps
} from "firebase-admin/app";

import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";

dotenv.config();

// --------------------------------------------------
// KONFIGURATION
// --------------------------------------------------

const PORT = process.env.PORT || 3000;

const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT;
const adminPassword = process.env.PANDC_ADMIN_PASSWORD;
const adminSessionSecret = process.env.PANDC_ADMIN_SESSION_SECRET;

if (!stripeSecretKey) {
  throw new Error("STRIPE_SECRET_KEY fehlt.");
}

if (!serviceAccountJson) {
  throw new Error("FIREBASE_SERVICE_ACCOUNT fehlt.");
}

const stripeClient = new Stripe(stripeSecretKey);

// --------------------------------------------------
// FIREBASE
// --------------------------------------------------

const serviceAccount = JSON.parse(serviceAccountJson);

if (!getApps().length) {
  initializeApp({
    credential: cert(serviceAccount)
  });
}

const db = getFirestore();

// --------------------------------------------------
// EXPRESS
// --------------------------------------------------

const app = express();

app.use(cors({
  origin: [
    "https://paper-and-co.github.io",
    "http://localhost:8080",
    "http://127.0.0.1:8080"
  ],
  methods: ["GET", "POST", "PATCH", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Stripe-Signature", "Authorization"]
}));

// --------------------------------------------------
// STRIPE WEBHOOK
// Wichtig: vor express.json() registrieren!
// --------------------------------------------------

app.post(
  "/api/stripe/webhook",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    if (!webhookSecret) {
      res.status(503).send("Webhook nicht konfiguriert.");
      return;
    }

    const signature = req.get("stripe-signature");

    if (!signature) {
      res.status(400).send("Stripe-Signatur fehlt.");
      return;
    }

    let event: Stripe.Event;

    try {
      event = stripeClient.webhooks.constructEvent(
        req.body,
        signature,
        webhookSecret
      );
    } catch {
      res.status(400).send("Ungültige Webhook-Signatur.");
      return;
    }

    try {
      if (
        event.type === "checkout.session.completed" ||
        event.type === "checkout.session.async_payment_succeeded"
      ) {
        const session = event.data.object as Stripe.Checkout.Session;

        if (session.payment_status === "paid" && session.metadata?.type === "wallet_topup") {
          const uid = session.metadata?.uid || "";
          const amount = Number(session.metadata?.amountCents || 0);
          if (!uid || !Number.isInteger(amount) || amount < 500 || amount > 5000) throw new Error("Ungültige Wallet-Aufladung.");
          const walletRef = db.collection("wallets").doc(uid);
          const transactionRef = walletRef.collection("transactions").doc(session.id);
          await db.runTransaction(async (transaction) => {
            const existing = await transaction.get(transactionRef);
            if (existing.exists) return;
            const wallet = await transaction.get(walletRef);
            const currentBalance = Number(wallet.data()?.balanceCents || 0);
            const oldBarcode = wallet.data()?.barcodeToken;
            const barcodeToken = "PC" + randomUUID().replace(/-/g, "").toUpperCase();
            const barcodeRef = db.collection("walletBarcodeTokens").doc(barcodeToken);
            transaction.set(walletRef, { uid, balanceCents: currentBalance + amount, barcodeToken, updatedAt: new Date().toISOString() }, { merge: true });
            if (oldBarcode) transaction.delete(db.collection("walletBarcodeTokens").doc(String(oldBarcode)));
            transaction.create(barcodeRef, { uid, createdAt: new Date().toISOString(), active: true });
            transaction.create(transactionRef, { type: "topup", amountCents: amount, currency: "eur", stripeSessionId: session.id, createdAt: new Date().toISOString(), status: "paid" });
          });
        } else if (session.payment_status === "paid") {
          const orderId = session.metadata?.orderId || session.client_reference_id;
          if (orderId) await db.collection("orders").doc(orderId).set({ status: "paid", paymentStatus: "paid", stripeSessionId: session.id, paidAt: new Date().toISOString() }, { merge: true });
        }
      }

      if (event.type === "checkout.session.async_payment_failed") {
        const session = event.data.object as Stripe.Checkout.Session;

        const orderId =
          session.metadata?.orderId ||
          session.client_reference_id;

        if (orderId) {
          await db.collection("orders")
            .doc(orderId)
            .set({
              status: "payment_failed",
              paymentStatus: "failed",
              stripeSessionId: session.id
            }, { merge: true });
        }
      }

      res.json({ received: true });
    } catch (error) {
      console.error("Webhook-Verarbeitung fehlgeschlagen:", error);
      res.status(500).send("Webhook-Verarbeitung fehlgeschlagen.");
    }
  }
);

// JSON erst nach dem Webhook aktivieren.
app.use(express.json({ limit: "20kb" }));

// --------------------------------------------------
// GESCHÜTZTER ADMIN-ZUGANG
// Passwort und Signaturschlüssel ausschließlich als
// Render-Umgebungsvariablen hinterlegen.
// --------------------------------------------------
function createAdminToken(): string {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + 8 * 60 * 60 * 1000 })).toString("base64url");
  const signature = createHmac("sha256", adminSessionSecret!).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function isValidAdminToken(token: string): boolean {
  if (!adminSessionSecret) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const expected = createHmac("sha256", adminSessionSecret).update(parts[0]).digest();
  let supplied: Buffer;
  try { supplied = Buffer.from(parts[1], "base64url"); } catch { return false; }
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    return typeof payload.exp === "number" && payload.exp > Date.now();
  } catch { return false; }
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const header = req.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!isValidAdminToken(token)) {
    res.status(401).json({ success: false, error: "Bitte erneut anmelden." });
    return;
  }
  next();
}

app.post("/api/admin/login", (req, res) => {
  if (!adminPassword || !adminSessionSecret) {
    res.status(503).json({ success: false, error: "Admin-Zugang ist auf dem Server noch nicht eingerichtet." });
    return;
  }
  const supplied = typeof req.body?.password === "string" ? req.body.password : "";
  const expected = Buffer.from(adminPassword);
  const actual = Buffer.from(supplied);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    res.status(401).json({ success: false, error: "Das Passwort ist nicht richtig." });
    return;
  }
  res.json({ success: true, token: createAdminToken(), expiresIn: 28800 });
});

app.get("/api/admin/orders", requireAdmin, async (_req, res) => {
  try {
    const snapshot = await db.collection("orders").orderBy("createdAt", "desc").limit(200).get();
    res.json({ success: true, orders: snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) });
  } catch (error) {
    console.error("Admin-Bestellungen konnten nicht geladen werden:", error);
    res.status(500).json({ success: false, error: "Bestellungen konnten nicht geladen werden." });
  }
});

app.patch("/api/admin/orders/:orderId/status", requireAdmin, async (req, res) => {
  const allowed = ["new", "processing", "shipped", "completed", "cancelled"];
  const status = cleanText(req.body?.status, 30);
  if (!allowed.includes(status)) {
    res.status(400).json({ success: false, error: "Ungültiger Bearbeitungsstatus." });
    return;
  }
  try {
    const ref = db.collection("orders").doc(cleanText(req.params.orderId, 100));
    const doc = await ref.get();
    if (!doc.exists) {
      res.status(404).json({ success: false, error: "Bestellung nicht gefunden." });
      return;
    }
    await ref.set({ fulfillmentStatus: status, fulfillmentUpdatedAt: new Date().toISOString() }, { merge: true });
    res.json({ success: true, orderId: doc.id, fulfillmentStatus: status });
  } catch (error) {
    console.error("Admin-Status konnte nicht gespeichert werden:", error);
    res.status(500).json({ success: false, error: "Status konnte nicht gespeichert werden." });
  }
});

// --------------------------------------------------
// P&C WALLET – geschützte Firebase-Sitzung
// --------------------------------------------------
async function requireFirebaseUser(req: express.Request, res: express.Response, next: express.NextFunction) {
  const header = req.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) { res.status(401).json({ success: false, error: "Bitte melde dich zuerst an." }); return; }
  try {
    const decoded = await getAuth().verifyIdToken(token);
    (req as any).firebaseUid = decoded.uid;
    next();
  } catch {
    res.status(401).json({ success: false, error: "Bitte melde dich erneut an." });
  }
}

app.get("/api/wallet", requireFirebaseUser, async (req, res) => {
  try {
    const uid = (req as any).firebaseUid as string;
    const walletRef = db.collection("wallets").doc(uid);
    let wallet = await walletRef.get();
    if (!wallet.data()?.barcodeToken) {
      const barcodeToken = "PC" + randomUUID().replace(/-/g, "").toUpperCase();
      await db.runTransaction(async (transaction) => {
        const current = await transaction.get(walletRef);
        if (!current.data()?.barcodeToken) {
          transaction.set(walletRef, { uid, balanceCents: Number(current.data()?.balanceCents || 0), barcodeToken, updatedAt: new Date().toISOString() }, { merge: true });
          transaction.create(db.collection("walletBarcodeTokens").doc(barcodeToken), { uid, createdAt: new Date().toISOString(), active: true });
        }
      });
      wallet = await walletRef.get();
    }
    const transactions = await walletRef.collection("transactions").orderBy("createdAt", "desc").limit(30).get();
    res.json({ success: true, balanceCents: Number(wallet.data()?.balanceCents || 0), barcodeToken: wallet.data()?.barcodeToken || null, transactions: transactions.docs.map(doc => ({ id: doc.id, ...doc.data() })) });
  } catch (error) {
    console.error("Wallet konnte nicht geladen werden:", error);
    res.status(500).json({ success: false, error: "Guthaben konnte nicht geladen werden." });
  }
});

app.post("/api/admin/wallet/scan", requireAdmin, async (req, res) => {
  try {
    const barcodeToken = String(req.body?.barcodeToken || "").trim().toUpperCase();
    if (!/^PC[A-F0-9]{32}$/.test(barcodeToken)) {
      res.status(400).json({ success: false, error: "Ungültiger P&C Barcode." });
      return;
    }
    const tokenDoc = await db.collection("walletBarcodeTokens").doc(barcodeToken).get();
    if (!tokenDoc.exists || tokenDoc.data()?.active !== true) {
      res.status(404).json({ success: false, error: "Barcode ist nicht mehr gültig." });
      return;
    }
    const uid = String(tokenDoc.data()?.uid || "");
    const wallet = await db.collection("wallets").doc(uid).get();
    if (!wallet.exists || wallet.data()?.barcodeToken !== barcodeToken) {
      res.status(404).json({ success: false, error: "Barcode ist abgelaufen. Bitte Karte aktualisieren." });
      return;
    }
    res.json({ success: true, balanceCents: Number(wallet.data()?.balanceCents || 0), member: "P&C Mitglied" });
  } catch (error) {
    console.error("Wallet-Barcode konnte nicht geprüft werden:", error);
    res.status(500).json({ success: false, error: "Barcode konnte nicht geprüft werden." });
  }
});

app.post("/api/wallet/topup-session", requireFirebaseUser, async (req, res) => {
  try {
    const uid = (req as any).firebaseUid as string;
    const amountCents = Number(req.body?.amountCents);
    if (![500, 1000, 2000, 5000].includes(amountCents)) {
      res.status(400).json({ success: false, error: "Bitte wähle 5 €, 10 €, 20 € oder 50 €." });
      return;
    }
    const session = await stripeClient.checkout.sessions.create({
      ui_mode: "elements",
      mode: "payment",
      return_url: "https://paper-and-co.github.io/paper-and-co/pandc.html?wallet=return&session_id={CHECKOUT_SESSION_ID}",
      line_items: [{ price_data: { currency: "eur", unit_amount: amountCents, product_data: { name: "P&C Wallet-Guthaben" } }, quantity: 1 }],
      metadata: { type: "wallet_topup", uid, amountCents: String(amountCents), company: "PAPER & CO." },
      payment_intent_data: { metadata: { type: "wallet_topup", uid, amountCents: String(amountCents) } }
    }, { idempotencyKey: "pc-wallet-" + uid + "-" + randomUUID() });
    if (!session.client_secret) throw new Error("Stripe hat keinen Checkout-Schlüssel zurückgegeben.");
    res.status(201).json({ success: true, sessionId: session.id, clientSecret: session.client_secret, amountCents });
  } catch (error) {
    console.error("Wallet-Aufladung konnte nicht gestartet werden:", error);
    res.status(400).json({ success: false, error: error instanceof Error ? error.message : "Aufladung konnte nicht gestartet werden." });
  }
});

// --------------------------------------------------
// HILFSFUNKTIONEN
// --------------------------------------------------

function cleanText(value: unknown, maxLength = 150): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function normalizeCountry(value: unknown): string {
  const country = cleanText(value, 80);

  if (/^[A-Za-z]{2}$/.test(country)) {
    return country.toUpperCase();
  }

  const normalized = country.toLowerCase();

  if (
    normalized === "deutschland" ||
    normalized === "germany"
  ) {
    return "DE";
  }

  throw new Error("Bitte verwende einen gültigen Ländercode, z. B. DE.");
}

function normalizeAddress(address: any) {
  if (!address || typeof address !== "object") {
    throw new Error("Adresse fehlt.");
  }

  const result = {
    line1: cleanText(address.line1, 150),
    postal_code: cleanText(address.postal_code, 20),
    city: cleanText(address.city, 100),
    country: normalizeCountry(address.country)
  };

  if (
    !result.line1 ||
    !result.postal_code ||
    !result.city
  ) {
    throw new Error("Bitte fülle die Adresse vollständig aus.");
  }

  return result;
}

function randomLetters(length: number): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let result = "";

  for (let i = 0; i < length; i++) {
    result += alphabet[
      Math.floor(Math.random() * alphabet.length)
    ];
  }

  return result;
}

// --------------------------------------------------
// STARTSEITE
// --------------------------------------------------

app.get("/", (_req, res) => {
  res.json({
    system: "P&C Pay",
    company: "PAPER & CO.",
    status: "running",
    version: "2.0.0"
  });
});

// --------------------------------------------------
// GESUNDHEITSPRÜFUNG
// --------------------------------------------------

app.get("/api/health", (_req, res) => {
  res.json({
    success: true,
    service: "P&C Pay Core",
    status: "operational"
  });
});

// --------------------------------------------------
// WARENKORB-VORSCHAU
// --------------------------------------------------

app.post("/api/cart/preview", (req, res) => {
  try {
    const cart = createCart(req.body?.items);

    const giftEnabled =
      req.body?.giftStudio?.enabled === true;

    const giftFee = giftEnabled ? 70 : 0;

    res.json({
      success: true,
      currency: "EUR",
      cart: {
        ...cart,
        giftStudioFee: giftFee,
        total: cart.total + giftFee
      }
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

// --------------------------------------------------
// CHECKOUT SESSION ERSTELLEN
// --------------------------------------------------

async function createCheckoutSession(req: express.Request, res: express.Response) {
  let orderId: string | null = null;

  try {
    const body = req.body || {};

    // Warenkorb immer auf dem Server berechnen.
    const cart = createCart(body.items);

    // Kundendaten prüfen.
    const customer = body.customer || {};

    const customerName = cleanText(customer.name, 120);
    const customerEmail = cleanText(customer.email, 254);
    const customerPhone = cleanText(customer.phone, 30);

    if (
      !customerName ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail) ||
      !customerPhone
    ) {
      throw new Error("Bitte gib einen gültigen Namen, eine gültige E-Mail-Adresse und eine Telefonnummer ein.");
    }

    const billingAddress = normalizeAddress(customer.address);

    // Lieferadresse prüfen.
    let shipping = null;

    if (body.shipping) {
      shipping = {
        name: cleanText(body.shipping.name, 120),
        address: normalizeAddress(body.shipping.address)
      };

      if (!shipping.name) {
        throw new Error("Name der Lieferadresse fehlt.");
      }
    }

    // Gift Studio: Aufpreis wird ausschließlich
    // vom Server berechnet.
    const giftInput = body.giftStudio || {};
    const giftEnabled = giftInput.enabled === true;

    const giftFee = giftEnabled ? 70 : 0;

    const giftStudio = giftEnabled
      ? {
          enabled: true,
          fee: giftFee,
          ribbonColor: cleanText(giftInput.ribbonColor, 30),
          cardDesign: cleanText(giftInput.cardDesign, 30),
          cardColor: cleanText(giftInput.cardColor, 30),
          greeting: cleanText(giftInput.greeting, 180)
        }
      : {
          enabled: false,
          fee: 0
        };

    const total = cart.total + giftFee;

    // Bestellung zunächst als ausstehend speichern.
    const order = createOrder(cart);
    orderId = order.orderId;

    const orderData = {
      ...order,
      total,
      status: "pending",
      paymentStatus: "pending",
      customer: {
        name: customerName,
        email: customerEmail,
        phone: customerPhone,
        address: billingAddress
      },
      shipping,
      giftStudio,
      stripeSessionId: null
    };

    await db.collection("orders")
      .doc(orderId)
      .set(orderData);

    // Stripe-Positionen erstellen.
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] =
      cart.items.map(item => ({
        price_data: {
          currency: "eur",
          unit_amount: item.unitPrice,
          product_data: {
            name: item.name
          }
        },
        quantity: item.quantity
      }));

    lineItems.push({
      price_data: {
        currency: "eur",
        unit_amount: cart.shipping,
        product_data: {
          name: "Briefversand"
        }
      },
      quantity: 1
    });

    if (giftEnabled) {
      lineItems.push({
        price_data: {
          currency: "eur",
          unit_amount: giftFee,
          product_data: {
            name: "P&C Gift Studio"
          }
        },
        quantity: 1
      });
    }

    const shopUrl = "https://paper-and-co.github.io/paper-and-co/";

    const sessionParams = {
      ui_mode: "elements",
      mode: "payment",
      return_url:
        `${shopUrl}?payment=return&session_id={CHECKOUT_SESSION_ID}`,
      customer_email: customerEmail,
      phone_number_collection: {
        enabled: true
      },
      client_reference_id: orderId,
      line_items: lineItems,
      metadata: {
        orderId,
        company: "PAPER & CO."
      },
      payment_intent_data: {
        metadata: {
          orderId
        }
      },
      integration_identifier:
        `paperandco-${randomLetters(8)}`
    } as Stripe.Checkout.SessionCreateParams;

    const session = await stripeClient.checkout.sessions.create(
      sessionParams,
      {
        idempotencyKey: `pc-checkout-${orderId}`
      }
    );

    if (!session.client_secret) {
      throw new Error("Stripe hat keinen Checkout-Schlüssel zurückgegeben.");
    }

    await db.collection("orders")
      .doc(orderId)
      .set({
        stripeSessionId: session.id
      }, { merge: true });

    res.status(201).json({
      success: true,
      orderId,
      sessionId: session.id,
      clientSecret: session.client_secret,
      amountTotal: total,
      currency: "EUR"
    });

  } catch (error) {
    if (orderId) {
      await db.collection("orders")
        .doc(orderId)
        .set({
          status: "checkout_error"
        }, { merge: true })
        .catch(() => undefined);
    }

    console.error("Checkout-Fehler:", error);

    res.status(400).json({
      success: false,
      error: error instanceof Error
        ? error.message
        : "Checkout konnte nicht erstellt werden."
    });
  }
}

// Neuer Endpunkt.
app.post(
  "/api/create-checkout-session",
  createCheckoutSession
);

// Vorübergehender Kompatibilitäts-Endpunkt
// für die bisherige index.html.
app.post(
  "/api/create-payment-intent",
  createCheckoutSession
);

// --------------------------------------------------
// SERVER STARTEN
// --------------------------------------------------

app.listen(PORT, () => {
  console.log(`P&C Pay running on port ${PORT}`);
});
