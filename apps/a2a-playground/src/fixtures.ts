/**
 * The slice of api-rest that mcp-techstore reads, over a fixed catalogue, so a run is
 * deterministic and needs no database. Point A2A_REST_URL at a real api-rest instead.
 */
import express from "express";
import { listen, loopbackOnly, type Listening } from "./http.js";

const product = (id: string, name: string, price: number, description: string) => ({
  id,
  name,
  price,
  description,
  stock: 20,
  image: `https://example.invalid/${id}.png`,
});

export const PRODUCTS = [
  product("p-mouse-wireless", "Wireless Mouse", 29.99, "Quiet clicks, a year on one battery"),
  product("p-mouse-gaming", "Gaming Mouse", 59.99, "Wired, 26k DPI"),
  product("p-keyboard", "Mechanical Keyboard", 89.5, "Tactile switches, aluminium case"),
  product("p-hub", "USB-C Hub", 39, "Seven ports"),
  product("p-monitor", "4K Monitor", 349, "27 inch IPS"),
];

export async function startCatalogueApi(port: number): Promise<Listening> {
  const app = express();
  app.use(loopbackOnly);
  app.get("/health", (_req, res) => void res.json({ status: "ok" }));
  app.get("/products", (_req, res) => void res.json(PRODUCTS));
  app.get("/products/:id", (req, res) => {
    const found = PRODUCTS.find((p) => p.id === req.params.id);
    if (found) res.json(found);
    else res.status(404).json({ error: "Product not found" });
  });
  return listen(app, port);
}
