
import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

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

app.listen(PORT, () => {
  console.log(`P&C Pay running on port ${PORT}`);
});
