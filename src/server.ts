
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { createCart } from "./cart.js";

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
    const cart = createCart(req.body.items);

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

app.listen(PORT, () => {
  console.log(`P&C Pay running on port ${PORT}`);
});
