import express from "express";
import cors from "cors";
import { prisma } from "@techstore/db";
import { TelemetryPayloadSchema } from "@techstore/types";

const app = express();

app.use(cors());
app.use(express.json());

app.get("/health", (req, res) => {
  res.json({ status: "ok", service: "api-rest" });
});

app.get("/products", async (req, res) => {
  const products = await prisma.product.findMany();
  res.json(products);
});

app.get("/products/:id", async (req, res) => {
  const { id } = req.params;
  const product = await prisma.product.findUnique({
    where: { id },
  });
  if (!product) {
    return res.status(404).json({ error: "Product not found" });
  }
  res.json(product);
});

// NOTE: no /api prefix, matching existing /health, /products convention
app.post("/telemetry", async (req, res) => {
  try {
    const parsed = TelemetryPayloadSchema.parse(req.body);
    const metrics = Array.isArray(parsed) ? parsed : [parsed];
    await prisma.performanceMetric.createMany({ data: metrics });
    res.status(201).json({ inserted: metrics.length });
  } catch (err) {
    res.status(400).json({ error: "Invalid telemetry payload" });
  }
});

app.get("/telemetry", async (req, res) => {
  const { framework, metricName, path, testSession } = req.query;
  const where: Record<string, string> = {};
  if (typeof framework === "string") where.framework = framework;
  if (typeof metricName === "string") where.metricName = metricName;
  if (typeof path === "string") where.path = path;
  if (typeof testSession === "string") where.testSession = testSession;

  const metrics = await prisma.performanceMetric.findMany({ where });
  res.json(metrics);
});

const STREAM_DEMO_ITEMS = [
  { id: "1", name: "Wireless Mouse" },
  { id: "2", name: "Mechanical Keyboard" },
  { id: "3", name: "USB-C Hub" },
  { id: "4", name: "27in Monitor" },
  { id: "5", name: "Webcam" },
  { id: "6", name: "Desk Lamp" },
  { id: "7", name: "Noise-Cancelling Headphones" },
  { id: "8", name: "Laptop Stand" },
];
const STREAM_DEMO_DELAY_MS = 250;

// Real HTTP streaming (chunked transfer), not a simulated delay — used by
// /lab/streaming in web-react to show progressive rendering vs. buffered
// rendering side by side.
app.get("/stream-demo", async (req, res) => {
  if (req.query.buffered === "true") {
    for (const item of STREAM_DEMO_ITEMS) {
      await new Promise((resolve) => setTimeout(resolve, STREAM_DEMO_DELAY_MS));
    }
    res.json(STREAM_DEMO_ITEMS);
    return;
  }

  res.setHeader("Content-Type", "application/x-ndjson");
  res.flushHeaders();

  for (const item of STREAM_DEMO_ITEMS) {
    await new Promise((resolve) => setTimeout(resolve, STREAM_DEMO_DELAY_MS));
    res.write(JSON.stringify(item) + "\n");
  }
  res.end();
});

export { app };
