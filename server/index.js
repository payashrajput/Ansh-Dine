import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import QRCode from "qrcode";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { v4 as uuid } from "uuid";

dotenv.config();
const app = express();
const PORT = process.env.PORT || 4000;
const SECRET = process.env.JWT_SECRET || "local-development-secret-change-before-deploy";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(__dirname, "data.json");

app.use(cors());
app.use(express.json({ limit: "2mb" }));

const seed = {
  restaurant: { name: process.env.RESTAURANT_NAME || "Ansh Dine", tagline: "A little taste of something wonderful", address: "Your city, India", phone: "+91 98765 43210", currency: "₹" },
  categories: ["All", "Starters", "Main Course", "Breads", "Desserts", "Beverages"],
  menu: [
    { id: "m1", name: "Paneer Tikka", category: "Starters", price: 249, description: "Smoky cottage cheese, marinated in house spices.", image: "https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?w=900", veg: true, available: true, popular: true },
    { id: "m2", name: "Crispy Corn", category: "Starters", price: 179, description: "Golden sweet corn tossed with herbs and chilli.", image: "https://images.unsplash.com/photo-1630384060421-cb20d0e0649d?w=900", veg: true, available: true, popular: false },
    { id: "m3", name: "Dal Makhani", category: "Main Course", price: 289, description: "Slow-cooked black lentils finished with cream.", image: "https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=900", veg: true, available: true, popular: true },
    { id: "m4", name: "Butter Chicken", category: "Main Course", price: 369, description: "Tender chicken in a silky tomato and butter gravy.", image: "https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?w=900", veg: false, available: true, popular: true },
    { id: "m5", name: "Garlic Naan", category: "Breads", price: 69, description: "Soft tandoor-baked naan with garlic butter.", image: "https://images.unsplash.com/photo-1600628422019-6c2b6b6e5f0d?w=900", veg: true, available: true, popular: false },
    { id: "m6", name: "Gulab Jamun", category: "Desserts", price: 119, description: "Warm milk dumplings soaked in fragrant syrup.", image: "https://images.unsplash.com/photo-1666190094766-7b7b3f9e6e5b?w=900", veg: true, available: true, popular: false },
    { id: "m7", name: "Mango Lassi", category: "Beverages", price: 99, description: "Chilled yogurt blended with ripe mango.", image: "https://images.unsplash.com/photo-1570197788417-0e82375c9371?w=900", veg: true, available: true, popular: false }
  ],
  tables: Array.from({ length: 8 }, (_, i) => ({ id: `t${i+1}`, number: i+1, label: `Table ${i+1}` })),
  orders: [],
  calls: [],
  reels: []
};

function load() {
  try {
    if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify(seed, null, 2));
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch { return structuredClone(seed); }
}
let db = load();
function save() { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); }
function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  try { req.admin = jwt.verify(token, SECRET); next(); }
  catch { res.status(401).json({ error: "Please sign in again." }); }
}
const safeOrder = o => ({ ...o, items: o.items.map(i => ({ ...i })) });

async function sendWhatsAppOrderConfirmation(order) {
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME;
  if (!phoneId || !accessToken || !templateName || !order.customerPhone || !order.whatsappOptIn) return { sent: false, reason: "not_configured" };
  const apiVersion = process.env.WHATSAPP_GRAPH_API_VERSION || "v27.0";
  const itemSummary = order.items.map(item => item.name + " x" + item.qty).join(", ").slice(0, 900);
  try {
    const response = await fetch("https://graph.facebook.com/" + apiVersion + "/" + phoneId + "/messages", {
      method: "POST",
      headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", recipient_type: "individual", to: order.customerPhone.replace(/\\D/g, ""), type: "template",
        template: {
          name: templateName, language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en_US" },
          components: [{ type: "body", parameters: [
            { type: "text", text: order.customerName },
            { type: "text", text: order.id },
            { type: "text", text: itemSummary || "Your selected items" },
            { type: "text", text: "INR " + order.total }
          ] }]
        }
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) { console.warn("WhatsApp order notification failed:", result.error?.message || response.status); return { sent: false, reason: "provider_error" }; }
    return { sent: true };
  } catch (error) { console.warn("WhatsApp order notification failed:", error.message); return { sent: false, reason: "provider_error" }; }
}

app.get("/api/health", (_, res) => res.json({ ok: true, app: "Ansh Dine API" }));
app.get("/api/reels", (_, res) => res.json({ reels: db.reels || [] }));
app.get("/api/orders/:id", (req, res) => { const order = db.orders.find(o => o.id === req.params.id); if (!order) return res.status(404).json({ error: "Order not found." }); res.json({ order: safeOrder(order) }); });
app.get("/api/menu", (req, res) => {
  const table = Number(req.query.table || 0);
  res.json({ restaurant: db.restaurant, categories: db.categories, menu: db.menu.filter(x => x.available), table });
});
app.post("/api/orders", (req, res) => {
  const { items, table, customerName, customerPhone, whatsappOptIn, note } = req.body || {};
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: "Your cart is empty." });
  const phoneDigits = String(customerPhone || "").replace(/\D/g, "");
  const normalizedPhone = phoneDigits.length === 10 ? "91" + phoneDigits : phoneDigits;
  if (normalizedPhone.length < 10 || normalizedPhone.length > 15) return res.status(400).json({ error: "Enter a valid WhatsApp number with country code." });
  if (!whatsappOptIn) return res.status(400).json({ error: "Please agree to receive the WhatsApp order confirmation." });
  const clean = items.map(i => {
    const item = db.menu.find(m => m.id === i.id && m.available);
    if (!item) throw new Error("One of the selected dishes is unavailable.");
    const qty = Math.max(1, Math.min(20, Number(i.qty) || 1));
    return { id: item.id, name: item.name, price: item.price, qty, veg: item.veg };
  });
  const order = { id: `OD${Date.now().toString().slice(-7)}`, items: clean, table: Number(table) || 0, customerName: String(customerName || "Guest").slice(0, 60), customerPhone: "+" + normalizedPhone, whatsappOptIn: true, note: String(note || "").slice(0, 300), total: clean.reduce((s, i) => s + i.price * i.qty, 0), status: "Received", createdAt: new Date().toISOString() };
  db.orders.unshift(order); save();
  const whatsapp = await sendWhatsAppOrderConfirmation(order);
  res.status(201).json({ order: safeOrder(order), whatsapp });
});
app.post("/api/calls", (req, res) => {
  const call = { id: uuid(), table: Number(req.body?.table) || 0, kind: String(req.body?.kind || "Waiter").slice(0, 30), status: "Pending", createdAt: new Date().toISOString() };
  db.calls.unshift(call); save(); res.status(201).json({ call });
});
app.post("/api/admin/login", async (req, res) => {
  const email = String(req.body?.email || "").toLowerCase();
  const password = String(req.body?.password || "");
  const expectedEmail = (process.env.ADMIN_EMAIL || "admin@anshdine.in").toLowerCase();
  const expectedPassword = process.env.ADMIN_PASSWORD || "ChangeMe123!";
  if (email !== expectedEmail || password !== expectedPassword) return res.status(401).json({ error: "Incorrect email or password." });
  const token = jwt.sign({ email, role: "admin" }, SECRET, { expiresIn: "12h" });
  res.json({ token, email });
});
app.get("/api/admin/overview", auth, (_, res) => res.json({ restaurant: db.restaurant, menu: db.menu, orders: db.orders, calls: db.calls, tables: db.tables, categories: db.categories, reels: db.reels || [] }));
app.post("/api/admin/menu", auth, (req, res) => {
  const p = req.body || {};
  if (!p.name || !p.category || !Number.isFinite(Number(p.price))) return res.status(400).json({ error: "Name, category and valid price are required." });
  const item = { id: uuid(), name: String(p.name).slice(0, 80), category: String(p.category), price: Number(p.price), description: String(p.description || "").slice(0, 220), image: String(p.image || ""), veg: p.veg !== false, available: true, popular: !!p.popular };
  db.menu.push(item); save(); res.status(201).json({ item });
});
app.put("/api/admin/menu/:id", auth, (req, res) => {
  const item = db.menu.find(x => x.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Menu item not found." });
  Object.assign(item, req.body, { price: Number(req.body.price ?? item.price) }); save(); res.json({ item });
});
app.delete("/api/admin/menu/:id", auth, (req, res) => {
  db.menu = db.menu.filter(x => x.id !== req.params.id); save(); res.json({ ok: true });
});
app.post("/api/admin/reels", auth, (req, res) => { const { title, caption, videoUrl } = req.body || {}; if (!title || !/^https:\/\//i.test(String(videoUrl || ""))) return res.status(400).json({ error: "A title and secure HTTPS video URL are required." }); const reel = { id: uuid(), title: String(title).slice(0, 90), caption: String(caption || "").slice(0, 240), videoUrl: String(videoUrl), createdAt: new Date().toISOString() }; db.reels = db.reels || []; db.reels.unshift(reel); save(); res.status(201).json({ reel }); });
app.delete("/api/admin/reels/:id", auth, (req, res) => { db.reels = (db.reels || []).filter(r => r.id !== req.params.id); save(); res.json({ ok: true }); });
app.patch("/api/admin/orders/:id", auth, (req, res) => {
  const order = db.orders.find(x => x.id === req.params.id);
  if (!order) return res.status(404).json({ error: "Order not found." });
  const allowed = ["Received", "Preparing", "Ready", "Completed", "Cancelled"];
  if (!allowed.includes(req.body.status)) return res.status(400).json({ error: "Invalid order status." });
  order.status = req.body.status; save(); res.json({ order });
});
app.patch("/api/admin/calls/:id", auth, (req, res) => {
  const call = db.calls.find(x => x.id === req.params.id);
  if (!call) return res.status(404).json({ error: "Call not found." });
  call.status = "Attended"; save(); res.json({ call });
});
app.put("/api/admin/restaurant", auth, (req, res) => {
  db.restaurant = { ...db.restaurant, ...req.body }; save(); res.json({ restaurant: db.restaurant });
});
app.get("/api/admin/qr/:table", auth, async (req, res) => {
  const origin = process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`;
  const url = `${origin}/?table=${encodeURIComponent(req.params.table)}`;
  res.json({ url, dataUrl: await QRCode.toDataURL(url, { width: 600, margin: 2 }) });
});

const dist = path.resolve(__dirname, "../dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (req, res, next) => req.path.startsWith("/api/") ? next() : res.sendFile(path.join(dist, "index.html")));
}
app.listen(PORT, () => console.log(`Ansh Dine API listening on ${PORT}`));
