import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import QRCode from "qrcode";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { v4 as uuid } from "uuid";
import pg from "pg";
import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";

dotenv.config();
const { Pool } = pg;
const app = express();
const PORT = process.env.PORT || 4000;
const SECRET = process.env.JWT_SECRET;
const DEFAULT_SLUG = process.env.DEFAULT_RESTAURANT_SLUG || "ansh-dine";
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("neon.tech") ? { rejectUnauthorized: false } : undefined,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});
const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Render runs behind a trusted proxy; use the client IP for abuse controls.
app.set("trust proxy", 1);
const allowedOrigins = (process.env.CORS_ORIGINS || process.env.PUBLIC_URL || "")
  .split(",").map(value => value.trim()).filter(Boolean);
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(null, false);
  }
}));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  if (req.secure || req.headers["x-forwarded-proto"] === "https") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});
// Raw-body verification is required for Razorpay webhook signatures.
app.post("/api/webhooks/razorpay", express.raw({type:"application/json",limit:"1mb"}), async (req,res)=>{
  try {
    const secret=process.env.RAZORPAY_WEBHOOK_SECRET, sig=req.headers["x-razorpay-signature"];
    if(!secret||!sig||!Buffer.isBuffer(req.body)) return res.status(400).json({error:"Webhook is not configured."});
    const expected=createHmac("sha256",secret).update(req.body).digest(), actual=Buffer.from(String(sig),"hex");
    if(actual.length!==expected.length||!timingSafeEqual(actual,expected)) return res.status(401).json({error:"Invalid webhook signature."});
    const eventId=String(req.headers["x-razorpay-event-id"]||""), body=JSON.parse(req.body.toString("utf8")), event=String(body.event||""), sub=body.payload?.subscription?.entity;
    if(!eventId||!sub?.id) return res.json({ok:true,ignored:true});
    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      const saved=await client.query("INSERT INTO razorpay_webhook_events(event_id,event_type) VALUES($1,$2) ON CONFLICT(event_id) DO NOTHING RETURNING event_id",[eventId,event]);
      if(!saved.rowCount) { await client.query("ROLLBACK"); return res.json({ok:true,duplicate:true}); }
      const states={"subscription.activated":"active","subscription.charged":"active","subscription.halted":"past_due","subscription.cancelled":"cancelled","subscription.completed":"expired"};
      if(states[event]) await client.query("UPDATE restaurants SET subscription_status=$1,trial_ends_at=NULL,updated_at=NOW() WHERE razorpay_subscription_id=$2",[states[event],sub.id]);
      await client.query("COMMIT");
    } catch(error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    res.json({ok:true});
  } catch(e) { console.error("Razorpay webhook error:",e.message); res.status(500).json({error:"Webhook processing failed."}); }
});
app.use(express.json({ limit: "512kb" }));

// Lightweight per-instance abuse protection. For multi-instance scaling, move
// this store to shared Redis/Valkey so limits are consistent across instances.
const rateBuckets = new Map();
function rateLimit({ windowMs, max, message }) {
  return (req, res, next) => {
    const now = Date.now();
    const key = `${req.ip}:${req.path}`;
    let bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + windowMs };
    bucket.count += 1;
    rateBuckets.set(key, bucket);
    if (rateBuckets.size > 5000) {
      for (const [entry, value] of rateBuckets) if (value.resetAt <= now) rateBuckets.delete(entry);
    }
    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    res.setHeader("RateLimit-Reset", String(Math.ceil((bucket.resetAt - now) / 1000)));
    if (bucket.count > max) return res.status(429).json({ error: message || "Too many requests. Please try again shortly." });
    next();
  };
}
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 8, message: "Too many sign-in attempts. Try again in 15 minutes." });
const orderLimit = rateLimit({ windowMs: 60 * 1000, max: 12, message: "Too many order attempts. Please wait a moment." });
const waiterLimit = rateLimit({ windowMs: 60 * 1000, max: 8, message: "Too many waiter requests. Please wait a moment." });

const seedMenu = [
  ["Paneer Tikka","Starters",249,"Smoky cottage cheese, marinated in house spices.","https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?w=900",true,true],
  ["Crispy Corn","Starters",179,"Golden sweet corn tossed with herbs and chilli.","https://images.unsplash.com/photo-1630384060421-cb20d0e0649d?w=900",true,false],
  ["Dal Makhani","Main Course",289,"Slow-cooked black lentils finished with cream.","https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=900",true,true],
  ["Butter Chicken","Main Course",369,"Tender chicken in a silky tomato and butter gravy.","https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?w=900",false,true],
  ["Garlic Naan","Breads",69,"Soft tandoor-baked naan with garlic butter.","https://images.unsplash.com/photo-1600628422019-6c2b6b6e5f0d?w=900",true,false],
  ["Gulab Jamun","Desserts",119,"Warm milk dumplings soaked in fragrant syrup.","https://images.unsplash.com/photo-1666190094766-7b7b3f9e6e5b?w=900",true,false],
  ["Mango Lassi","Beverages",99,"Chilled yogurt blended with ripe mango.","https://images.unsplash.com/photo-1570197788417-0e82375c9371?w=900",true,false]
];

async function initializeDatabase() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required. Add your Neon connection string in Render.");
  if (!SECRET || SECRET.length < 32) throw new Error("Set JWT_SECRET to a random value of at least 32 characters.");
  const r = await pool.query(
    "INSERT INTO restaurants(name,slug,tagline,address,phone) VALUES($1,$2,$3,$4,$5) ON CONFLICT(slug) DO UPDATE SET updated_at=NOW() RETURNING id",
    [process.env.RESTAURANT_NAME || "Ansh Dine", DEFAULT_SLUG, "A little taste of something wonderful", "Your city, India", ""]
  );
  const restaurantId = r.rows[0].id;
  // The original Ansh Dine workspace is the permanent founder/demo tenant.
  await pool.query("UPDATE restaurants SET plan='founder',subscription_status='active' WHERE id=$1 AND trial_ends_at IS NULL AND subscription_status='trial'",[restaurantId]);
  // Backward-compatible promotion media migration for existing installations.
  await pool.query("ALTER TABLE reels ADD COLUMN IF NOT EXISTS media_type TEXT NOT NULL DEFAULT 'video'");
  await pool.query("ALTER TABLE reels ADD COLUMN IF NOT EXISTS media_url TEXT");
  await pool.query("ALTER TABLE reels ALTER COLUMN video_url DROP NOT NULL");
  await pool.query("UPDATE reels SET media_url=video_url WHERE media_url IS NULL AND video_url IS NOT NULL");
  await pool.query("ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS razorpay_subscription_id TEXT");
  await pool.query("CREATE TABLE IF NOT EXISTS razorpay_plan_cache (plan_key TEXT PRIMARY KEY, razorpay_plan_id TEXT NOT NULL, amount_paise INTEGER NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await pool.query("CREATE TABLE IF NOT EXISTS razorpay_webhook_events (event_id TEXT PRIMARY KEY, event_type TEXT NOT NULL, received_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  const count = await pool.query("SELECT COUNT(*)::int AS count FROM menu_items WHERE restaurant_id=$1", [restaurantId]);
  if (count.rows[0].count === 0) {
    for (const item of seedMenu) await pool.query(
      "INSERT INTO menu_items(restaurant_id,name,category,price,description,image,veg,popular) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [restaurantId,...item]
    );
  }
  const tableCount = await pool.query("SELECT COUNT(*)::int AS count FROM restaurant_tables WHERE restaurant_id=$1", [restaurantId]);
  if (tableCount.rows[0].count === 0) {
    for (let n=1;n<=8;n++) await pool.query("INSERT INTO restaurant_tables(restaurant_id,number,label) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[restaurantId,n,`Table ${n}`]);
  }
  if (process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD) {
    const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);
    await pool.query(
      "INSERT INTO restaurant_users(restaurant_id,username,password_hash,display_name,role,must_change_password) VALUES($1,$2,$3,$4,'owner',false) ON CONFLICT(username) DO NOTHING",
      [restaurantId,process.env.ADMIN_USERNAME.toLowerCase(),hash,"Restaurant Owner"]
    );
  }
  if (process.env.MASTER_ADMIN_USERNAME && process.env.MASTER_ADMIN_PASSWORD) {
    const hash = await bcrypt.hash(process.env.MASTER_ADMIN_PASSWORD, 12);
    await pool.query(
      "INSERT INTO platform_admins(username,password_hash) VALUES($1,$2) ON CONFLICT(username) DO NOTHING",
      [process.env.MASTER_ADMIN_USERNAME.toLowerCase(),hash]
    );
  }
  console.log("Neon database initialized. Default restaurant:", DEFAULT_SLUG);
}
const restaurantShape = r => ({ id:r.id, name:r.name, slug:r.slug, tagline:r.tagline, address:r.address, phone:r.phone, currency:r.currency, plan:r.plan, subscriptionStatus:r.subscription_status, trialEndsAt:r.trial_ends_at });
function hasExpiredTrial(row) {
  return row.subscription_status === "trial" && row.trial_ends_at && new Date(row.trial_ends_at).getTime() <= Date.now();
}
function subscriptionBlocked(row) {
  return hasExpiredTrial(row) || ["past_due","cancelled","expired"].includes(row.subscription_status);
}
function subscriptionError(res) {
  return res.status(402).json({error:"This restaurant's trial or subscription has ended. Please contact Ansh Dine to renew access.",code:"SUBSCRIPTION_REQUIRED"});
}
const menuShape = r => ({ id:r.id, name:r.name, category:r.category, price:Number(r.price), description:r.description, image:r.image, veg:r.veg, available:r.available, popular:r.popular });
const orderShape = r => ({ id:r.id, items:r.items, table:Number(r.table_number), customerName:r.customer_name, note:r.note, total:Number(r.total), status:r.status, createdAt:r.created_at });
const callShape = r => ({ id:r.id, table:Number(r.table_number), kind:r.kind, status:r.status, createdAt:r.created_at });
const reelShape = r => ({ id:r.id, title:r.title, caption:r.caption, mediaType:r.media_type || "video", mediaUrl:r.media_url || r.video_url, videoUrl:r.video_url, createdAt:r.created_at });

async function getRestaurant(slug) {
  const result = await pool.query("SELECT * FROM restaurants WHERE slug=$1 AND status='active'",[slug || DEFAULT_SLUG]);
  return result.rows[0] || null;
}
function sign(payload) { return jwt.sign(payload,SECRET,{expiresIn:"12h"}); }
async function auth(req,res,next) {
  try {
    const token=(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
    req.user=jwt.verify(token,SECRET);
    if(req.user.role!=="restaurant") return res.status(403).json({error:"Restaurant account required."});
    // Check current account status on every protected request. This immediately
    // invalidates existing sessions when the platform owner suspends a restaurant.
    const account=await pool.query(
      "SELECT r.status AS restaurant_status,r.subscription_status,r.trial_ends_at,u.active AS user_active FROM restaurants r JOIN restaurant_users u ON u.restaurant_id=r.id WHERE r.id=$1 AND u.id=$2",
      [req.user.restaurantId,req.user.userId]
    );
    if(!account.rowCount || account.rows[0].restaurant_status!=="active" || !account.rows[0].user_active) {
      return res.status(403).json({error:"This restaurant account has been suspended or deactivated. Contact the platform administrator to restore access.",code:"RESTAURANT_SUSPENDED"});
    }
    if(subscriptionBlocked(account.rows[0])) return subscriptionError(res);
    next();
  } catch { res.status(401).json({error:"Your session has expired. Please sign in again."}); }
}
function masterAuth(req,res,next) {
  try {
    const token=(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
    req.user=jwt.verify(token,SECRET);
    if(req.user.role!=="platform_admin") return res.status(403).json({error:"Platform administrator access required."});
    next();
  } catch { res.status(401).json({error:"Please sign in again."}); }
}
const tenantId=req=>req.user.restaurantId;
app.get("/api/health",async(_,res)=>{ try { await pool.query("SELECT 1"); res.json({ok:true,app:"Ansh Dine API",database:"connected"}); } catch { res.status(503).json({ok:false,database:"unavailable"}); }});

app.get("/api/menu",async(req,res)=>{
  try {
    const restaurant=await getRestaurant(req.query.restaurant);
    if(!restaurant) return res.status(404).json({error:"Restaurant menu not found or unavailable."});
    const [m,c]=await Promise.all([
      pool.query("SELECT * FROM menu_items WHERE restaurant_id=$1 AND available=true ORDER BY created_at",[restaurant.id]),
      pool.query("SELECT categories FROM restaurants WHERE id=$1",[restaurant.id])
    ]);
    res.json({restaurant:restaurantShape(restaurant),categories:c.rows[0].categories,menu:m.rows.map(menuShape),table:Number(req.query.table||0)});
  } catch(e) { console.error(e); res.status(500).json({error:"Could not load menu."}); }
});
app.get("/api/reels",async(req,res)=>{
  try { const restaurant=await getRestaurant(req.query.restaurant); if(!restaurant) return res.json({reels:[]});
    const q=await pool.query("SELECT * FROM reels WHERE restaurant_id=$1 ORDER BY created_at DESC",[restaurant.id]);
    res.json({reels:q.rows.map(reelShape)});
  } catch(e) { console.error(e); res.status(500).json({error:"Could not load reels."}); }
});
app.get("/api/orders/:id",async(req,res)=>{
  try { const restaurant=await getRestaurant(req.query.restaurant); if(!restaurant) return res.status(404).json({error:"Order not found."});
    const q=await pool.query("SELECT * FROM orders WHERE id=$1 AND restaurant_id=$2",[req.params.id,restaurant.id]);
    if(!q.rowCount) return res.status(404).json({error:"Order not found."});
    res.json({order:orderShape(q.rows[0])});
  } catch(e) { console.error(e); res.status(500).json({error:"Could not load order."}); }
});
app.post("/api/orders",orderLimit,async(req,res)=>{
  try {
    const {items,table,customerName,note,restaurant:slug}=req.body||{};
    if(!Array.isArray(items)||!items.length) return res.status(400).json({error:"Your cart is empty."});
    const restaurant=await getRestaurant(slug);
    if(!restaurant) return res.status(404).json({error:"Restaurant not found."});
    if(subscriptionBlocked(restaurant)) return subscriptionError(res);
    const ids=items.map(i=>String(i.id));
    const q=await pool.query("SELECT * FROM menu_items WHERE restaurant_id=$1 AND id::text=ANY($2::text[]) AND available=true",[restaurant.id,ids]);
    const byId=new Map(q.rows.map(x=>[x.id.toString(),x]));
    const clean=items.map(i=>{
      const item=byId.get(String(i.id));
      if(!item) throw new Error("One of the selected dishes is unavailable.");
      const qty=Math.max(1,Math.min(20,Number(i.qty)||1));
      return {id:item.id,name:item.name,price:Number(item.price),qty,veg:item.veg};
    });
    const id=`OD${randomBytes(18).toString("hex").toUpperCase()}`;
    const total=clean.reduce((s,i)=>s+i.price*i.qty,0);
    const saved=await pool.query("INSERT INTO orders(id,restaurant_id,items,table_number,customer_name,note,total) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
      [id,restaurant.id,JSON.stringify(clean),Number(table)||0,String(customerName||"Guest").slice(0,60),String(note||"").slice(0,300),total]);
    res.status(201).json({order:orderShape(saved.rows[0])});
  } catch(e) { if(e.message.includes("unavailable")) return res.status(400).json({error:e.message}); console.error(e); res.status(500).json({error:"Could not place order."}); }
});
app.post("/api/calls",waiterLimit,async(req,res)=>{
  try { const restaurant=await getRestaurant(req.body?.restaurant); if(!restaurant) return res.status(404).json({error:"Restaurant not found."});
    if(subscriptionBlocked(restaurant)) return subscriptionError(res);
    const q=await pool.query("INSERT INTO waiter_calls(restaurant_id,table_number,kind) VALUES($1,$2,$3) RETURNING *",
      [restaurant.id,Number(req.body?.table)||0,String(req.body?.kind||"Waiter").slice(0,30)]);
    res.status(201).json({call:callShape(q.rows[0])});
  } catch(e) { console.error(e); res.status(500).json({error:"Could not send waiter request."}); }
});

app.post("/api/admin/login",loginLimit,async(req,res)=>{
  try {
    const username=String(req.body?.username||req.body?.email||"").trim().toLowerCase();
    const password=String(req.body?.password||"");
    const q=await pool.query("SELECT u.*,r.slug,r.name AS restaurant_name,r.status AS restaurant_status,r.subscription_status,r.trial_ends_at FROM restaurant_users u JOIN restaurants r ON r.id=u.restaurant_id WHERE u.username=$1 AND u.active=true",[username]);
    const user=q.rows[0];
    if(!user||!(await bcrypt.compare(password,user.password_hash))) return res.status(401).json({error:"Incorrect username or password."});
    if(user.restaurant_status!=="active") return res.status(403).json({error:"This restaurant account is suspended. Contact the platform administrator to restore access.",code:"RESTAURANT_SUSPENDED"});
    if(subscriptionBlocked(user)) return subscriptionError(res);
    const token=sign({role:"restaurant",restaurantId:user.restaurant_id,username:user.username,userId:user.id});
    res.json({token,username:user.username,restaurant:{name:user.restaurant_name,slug:user.slug},mustChangePassword:user.must_change_password});
  } catch(e) { console.error(e); res.status(500).json({error:"Login failed."}); }
});
app.post("/api/admin/change-password",auth,async(req,res)=>{
  const password=String(req.body?.newPassword||"");
  if(password.length<10) return res.status(400).json({error:"Use at least 10 characters for the new password."});
  const hash=await bcrypt.hash(password,12);
  await pool.query("UPDATE restaurant_users SET password_hash=$1,must_change_password=false WHERE id=$2 AND restaurant_id=$3",[hash,req.user.userId,tenantId(req)]);
  res.json({ok:true});
});
app.get("/api/admin/overview",auth,async(req,res)=>{
  try {
    const id=tenantId(req);
    const [r,m,o,c,t,v]=await Promise.all([
      pool.query("SELECT * FROM restaurants WHERE id=$1",[id]),
      pool.query("SELECT * FROM menu_items WHERE restaurant_id=$1 ORDER BY created_at DESC",[id]),
      pool.query("SELECT * FROM orders WHERE restaurant_id=$1 ORDER BY created_at DESC LIMIT 500",[id]),
      pool.query("SELECT * FROM waiter_calls WHERE restaurant_id=$1 ORDER BY created_at DESC LIMIT 500",[id]),
      pool.query("SELECT * FROM restaurant_tables WHERE restaurant_id=$1 ORDER BY number",[id]),
      pool.query("SELECT * FROM reels WHERE restaurant_id=$1 ORDER BY created_at DESC",[id])
    ]);
    const restaurant=r.rows[0];
    res.json({restaurant:restaurantShape(restaurant),menu:m.rows.map(menuShape),orders:o.rows.map(orderShape),calls:c.rows.map(callShape),tables:t.rows.map(x=>({id:x.id,number:x.number,label:x.label})),categories:restaurant.categories,reels:v.rows.map(reelShape)});
  } catch(e) { console.error(e); res.status(500).json({error:"Could not load dashboard."}); }
});
app.post("/api/admin/menu",auth,async(req,res)=>{
  const p=req.body||{};
  if(!p.name||!p.category||!Number.isFinite(Number(p.price))||Number(p.price)<0) return res.status(400).json({error:"Name, category and valid price are required."});
  const q=await pool.query("INSERT INTO menu_items(restaurant_id,name,category,price,description,image,veg,popular) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
    [tenantId(req),String(p.name).slice(0,80),String(p.category).slice(0,60),Number(p.price),String(p.description||"").slice(0,220),String(p.image||""),p.veg!==false,!!p.popular]);
  res.status(201).json({item:menuShape(q.rows[0])});
});
app.put("/api/admin/menu/:id",auth,async(req,res)=>{
  const p=req.body||{};
  const q=await pool.query("UPDATE menu_items SET name=COALESCE($1,name),category=COALESCE($2,category),price=COALESCE($3,price),description=COALESCE($4,description),image=COALESCE($5,image),veg=COALESCE($6,veg),available=COALESCE($7,available),popular=COALESCE($8,popular) WHERE id::text=$9 AND restaurant_id=$10 RETURNING *",
    [p.name==null?null:String(p.name).slice(0,80),p.category==null?null:String(p.category),p.price==null?null:Number(p.price),p.description==null?null:String(p.description),p.image==null?null:String(p.image),p.veg??null,p.available??null,p.popular??null,req.params.id,tenantId(req)]);
  if(!q.rowCount) return res.status(404).json({error:"Menu item not found."});
  res.json({item:menuShape(q.rows[0])});
});
app.delete("/api/admin/menu/:id",auth,async(req,res)=>{
  const q=await pool.query("DELETE FROM menu_items WHERE id::text=$1 AND restaurant_id=$2",[req.params.id,tenantId(req)]);
  res.json({ok:true,deleted:q.rowCount});
});
app.post("/api/admin/reels",auth,async(req,res)=>{
  const {title,caption,videoUrl,mediaUrl}=req.body||{};
  const mediaType=req.body?.mediaType==="image"?"image":"video";
  const url=String(mediaUrl||videoUrl||"");
  if(!title||!/^https:\/\//i.test(url)) return res.status(400).json({error:"A title and secure HTTPS media URL are required."});
  const q=await pool.query("INSERT INTO reels(restaurant_id,title,caption,video_url,media_type,media_url) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",[tenantId(req),String(title).slice(0,90),String(caption||"").slice(0,240),mediaType==="video"?url:null,mediaType,url]);
  res.status(201).json({reel:reelShape(q.rows[0])});
});
app.delete("/api/admin/reels/:id",auth,async(req,res)=>{
  const q=await pool.query("DELETE FROM reels WHERE id::text=$1 AND restaurant_id=$2",[req.params.id,tenantId(req)]);
  res.json({ok:true,deleted:q.rowCount});
});
app.patch("/api/admin/orders/:id",auth,async(req,res)=>{
  const allowed=["Received","Preparing","Ready","Completed","Cancelled"];
  if(!allowed.includes(req.body?.status)) return res.status(400).json({error:"Invalid order status."});
  const q=await pool.query("UPDATE orders SET status=$1 WHERE id=$2 AND restaurant_id=$3 RETURNING *",[req.body.status,req.params.id,tenantId(req)]);
  if(!q.rowCount) return res.status(404).json({error:"Order not found."});
  res.json({order:orderShape(q.rows[0])});
});
app.patch("/api/admin/calls/:id",auth,async(req,res)=>{
  const q=await pool.query("UPDATE waiter_calls SET status='Attended' WHERE id::text=$1 AND restaurant_id=$2 RETURNING *",[req.params.id,tenantId(req)]);
  if(!q.rowCount) return res.status(404).json({error:"Call not found."});
  res.json({call:callShape(q.rows[0])});
});
app.put("/api/admin/restaurant",auth,async(req,res)=>{
  const p=req.body||{};
  const q=await pool.query("UPDATE restaurants SET name=COALESCE($1,name),tagline=COALESCE($2,tagline),address=COALESCE($3,address),phone=COALESCE($4,phone),updated_at=NOW() WHERE id=$5 RETURNING *",
    [p.name==null?null:String(p.name).slice(0,100),p.tagline==null?null:String(p.tagline).slice(0,180),p.address==null?null:String(p.address).slice(0,200),p.phone==null?null:String(p.phone).slice(0,30),tenantId(req)]);
  res.json({restaurant:restaurantShape(q.rows[0])});
});
app.post("/api/admin/tables",auth,async(req,res)=>{
  const label=String(req.body?.label||"").trim().slice(0,60);
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    // Lock this restaurant row so simultaneous table additions get distinct numbers.
    await client.query("SELECT id FROM restaurants WHERE id=$1 FOR UPDATE",[tenantId(req)]);
    const next=await client.query("SELECT COALESCE(MAX(number),0)+1 AS number FROM restaurant_tables WHERE restaurant_id=$1",[tenantId(req)]);
    const number=Number(next.rows[0].number);
    const saved=await client.query("INSERT INTO restaurant_tables(restaurant_id,number,label) VALUES($1,$2,$3) RETURNING id,number,label",[tenantId(req),number,label||`Table ${number}`]);
    await client.query("COMMIT");
    res.status(201).json({table:saved.rows[0]});
  } catch(e) {
    await client.query("ROLLBACK");
    console.error(e);
    res.status(500).json({error:"Could not add table."});
  } finally { client.release(); }
});
app.delete("/api/admin/tables/:id",auth,async(req,res)=>{
  try {
    const q=await pool.query("DELETE FROM restaurant_tables WHERE id::text=$1 AND restaurant_id=$2 RETURNING id",[req.params.id,tenantId(req)]);
    if(!q.rowCount) return res.status(404).json({error:"Table not found."});
    res.json({ok:true,deleted:q.rowCount});
  } catch(e) { console.error(e); res.status(500).json({error:"Could not remove table."}); }
});
app.get("/api/admin/qr/:table",auth,async(req,res)=>{
  const origin=process.env.PUBLIC_URL||`${req.protocol}://${req.get("host")}`;
  const q=await pool.query("SELECT slug FROM restaurants WHERE id=$1",[tenantId(req)]);
  const url=`${origin}/?restaurant=${encodeURIComponent(q.rows[0].slug)}&table=${encodeURIComponent(req.params.table)}`;
  res.json({url,dataUrl:await QRCode.toDataURL(url,{width:600,margin:2})});
});

// Platform owner authentication and restaurant provisioning.
app.post("/api/platform/login",loginLimit,async(req,res)=>{
  try {
    const username=String(req.body?.username||"").trim().toLowerCase(), password=String(req.body?.password||"");
    const q=await pool.query("SELECT * FROM platform_admins WHERE username=$1",[username]);
    if(!q.rowCount||!(await bcrypt.compare(password,q.rows[0].password_hash))) return res.status(401).json({error:"Invalid platform administrator credentials."});
    res.json({token:sign({role:"platform_admin",userId:q.rows[0].id,username}),username});
  } catch(e) { console.error(e); res.status(500).json({error:"Platform login failed. Configure master admin credentials in Render."}); }
});
app.get("/api/platform/restaurants",masterAuth,async(_,res)=>{
  const q=await pool.query("SELECT r.*,COUNT(u.id)::int AS user_count FROM restaurants r LEFT JOIN restaurant_users u ON u.restaurant_id=r.id GROUP BY r.id ORDER BY r.created_at DESC");
  res.json({restaurants:q.rows.map(r=>({...restaurantShape(r),status:r.status,plan:r.plan,subscriptionStatus:r.subscription_status,trialEndsAt:r.trial_ends_at,userCount:r.user_count,createdAt:r.created_at}))});
});
app.post("/api/platform/restaurants",masterAuth,async(req,res)=>{
  const name=String(req.body?.name||"").trim(), slug=String(req.body?.slug||"").trim().toLowerCase().replace(/[^a-z0-9-]/g,"-").replace(/-+/g,"-").replace(/^-|-$/g,"");
  const username=String(req.body?.username||"").trim().toLowerCase(), password=String(req.body?.password||"");
  if(!name||slug.length<3||username.length<3||password.length<10) return res.status(400).json({error:"Provide restaurant name, a slug (3+ characters), username (3+ characters), and temporary password (10+ characters)."});
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const r=await client.query("INSERT INTO restaurants(name,slug,tagline,address,phone,trial_ends_at) VALUES($1,$2,$3,$4,$5,NOW()+INTERVAL '14 days') RETURNING *",[name,slug,String(req.body.tagline||""),String(req.body.address||""),String(req.body.phone||"")]);
    const hash=await bcrypt.hash(password,12);
    await client.query("INSERT INTO restaurant_users(restaurant_id,username,password_hash,display_name,role,must_change_password) VALUES($1,$2,$3,$4,'owner',true)",[r.rows[0].id,username,hash,name+" Owner"]);
    for(let n=1;n<=8;n++) await client.query("INSERT INTO restaurant_tables(restaurant_id,number,label) VALUES($1,$2,$3)",[r.rows[0].id,n,`Table ${n}`]);
    await client.query("COMMIT");
    res.status(201).json({restaurant:restaurantShape(r.rows[0]),ownerUsername:username,mustChangePassword:true});
  } catch(e) { await client.query("ROLLBACK"); if(e.code==="23505") return res.status(409).json({error:"That restaurant slug or username is already in use."}); console.error(e); res.status(500).json({error:"Could not create restaurant."}); }
  finally { client.release(); }
});
app.patch("/api/platform/restaurants/:id/subscription",masterAuth,async(req,res)=>{
  const plan=String(req.body?.plan||"").toLowerCase();
  const subscriptionStatus=String(req.body?.subscriptionStatus||"").toLowerCase();
  const allowedPlans=["founder","starter","growth","pro"];
  const allowedStatuses=["trial","active","past_due","cancelled","expired"];
  if(!allowedPlans.includes(plan)||!allowedStatuses.includes(subscriptionStatus)) {
    return res.status(400).json({error:"Choose a valid plan and subscription status."});
  }
  const trialDays=Number(req.body?.trialDays);
  const trialEndsAt=subscriptionStatus==="trial"
    ? (Number.isFinite(trialDays)&&trialDays>=1&&trialDays<=90 ? new Date(Date.now()+trialDays*86400000) : null)
    : null;
  const q=await pool.query(
    "UPDATE restaurants SET plan=$1,subscription_status=$2,trial_ends_at=$3,updated_at=NOW() WHERE id=$4 RETURNING id,name,slug,plan,subscription_status,trial_ends_at",
    [plan,subscriptionStatus,trialEndsAt,req.params.id]
  );
  if(!q.rowCount) return res.status(404).json({error:"Restaurant not found."});
  res.json({restaurant:q.rows[0]});
});
const billingPlans={starter:{amount:49900,name:"Ansh Dine Starter"},growth:{amount:99900,name:"Ansh Dine Growth"},pro:{amount:199900,name:"Ansh Dine Pro"}};
async function razorpayRequest(endpoint,body) {
  const keyId=String(process.env.RAZORPAY_KEY_ID||"").trim();
  const keySecret=String(process.env.RAZORPAY_KEY_SECRET||"").trim();
  if(!keyId||!keySecret) throw new Error("Razorpay API keys are missing. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Render.");
  if(!keyId.startsWith("rzp_test_") && !keyId.startsWith("rzp_live_")) {
    throw new Error("RAZORPAY_KEY_ID must be a valid Test Mode (rzp_test_) or Live Mode (rzp_live_) key.");
  }
  let response;
  try {
    response=await fetch("https://api.razorpay.com/v1"+endpoint,{
      method:"POST",
      headers:{
        Authorization:"Basic "+Buffer.from(keyId+":"+keySecret).toString("base64"),
        "Content-Type":"application/json",
        Accept:"application/json"
      },
      body:JSON.stringify(body),
      signal:AbortSignal.timeout(20000)
    });
  } catch(error) {
    const reason=error.name==="TimeoutError" ? "request timed out" : "network connection failed";
    throw new Error("Could not reach Razorpay: "+reason+". Please retry.");
  }
  const raw=await response.text();
  let data={};
  try { data=raw?JSON.parse(raw):{}; } catch { data={}; }
  if(!response.ok) {
    const detail=data.error||{};
    const parts=[
      detail.description,
      detail.code ? "Code: "+detail.code : "",
      detail.field ? "Field: "+detail.field : "",
      detail.reason ? "Reason: "+detail.reason : ""
    ].filter(Boolean);
    const message=parts.join(" — ") || (raw ? raw.slice(0,300) : "Razorpay returned an empty error response.");
    console.error("Razorpay API rejected request:",{endpoint,status:response.status,code:detail.code||null,description:detail.description||null,field:detail.field||null,reason:detail.reason||null});
    throw new Error("Razorpay API error (HTTP "+response.status+"): "+message);
  }
  return data;
}
async function getRazorpayPlan(planKey) {
  const config=billingPlans[planKey], cached=await pool.query("SELECT razorpay_plan_id,amount_paise FROM razorpay_plan_cache WHERE plan_key=$1",[planKey]);
  if(cached.rowCount&&Number(cached.rows[0].amount_paise)===config.amount) return cached.rows[0].razorpay_plan_id;
  const created=await razorpayRequest("/plans",{period:"monthly",interval:1,item:{name:config.name,amount:config.amount,currency:"INR",description:config.name+" monthly restaurant SaaS subscription"}});
  await pool.query("INSERT INTO razorpay_plan_cache(plan_key,razorpay_plan_id,amount_paise) VALUES($1,$2,$3) ON CONFLICT(plan_key) DO UPDATE SET razorpay_plan_id=EXCLUDED.razorpay_plan_id,amount_paise=EXCLUDED.amount_paise,created_at=NOW()",[planKey,created.id,config.amount]);
  return created.id;
}
app.post("/api/platform/restaurants/:id/checkout",masterAuth,async(req,res)=>{
  try {
    const plan=String(req.body?.plan||"").toLowerCase(); if(!billingPlans[plan]) return res.status(400).json({error:"Choose Starter, Growth or Pro."});
    const restaurant=await pool.query("SELECT id,name,slug FROM restaurants WHERE id=$1",[req.params.id]); if(!restaurant.rowCount) return res.status(404).json({error:"Restaurant not found."});
    const planId=await getRazorpayPlan(plan);
    const sub=await razorpayRequest("/subscriptions",{plan_id:planId,total_count:120,quantity:1,customer_notify:true,notes:{restaurant_id:restaurant.rows[0].id,restaurant_slug:restaurant.rows[0].slug,plan}});
    await pool.query("UPDATE restaurants SET plan=$1,razorpay_subscription_id=$2,updated_at=NOW() WHERE id=$3",[plan,sub.id,restaurant.rows[0].id]);
    res.status(201).json({subscriptionId:sub.id,shortUrl:sub.short_url,plan,amount:billingPlans[plan].amount/100,currency:"INR",restaurant:restaurant.rows[0].name});
  } catch(e) { console.error("Razorpay subscription creation failed:",e.message); res.status(502).json({error:e.message||"Could not create subscription."}); }
});

app.patch("/api/platform/restaurants/:id/status",masterAuth,async(req,res)=>{
  const status=req.body?.status;
  if(!["active","suspended"].includes(status)) return res.status(400).json({error:"Status must be active or suspended."});
  const q=await pool.query("UPDATE restaurants SET status=$1,updated_at=NOW() WHERE id=$2 RETURNING id,name,slug,status",[status,req.params.id]);
  if(!q.rowCount) return res.status(404).json({error:"Restaurant not found."});
  res.json({restaurant:q.rows[0]});
});

const dist=path.resolve(__dirname,"../dist");
if(fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*",(req,res,next)=>req.path.startsWith("/api/")?next():res.sendFile(path.join(dist,"index.html")));
}
initializeDatabase().then(()=>app.listen(PORT,()=>console.log(`Ansh Dine API listening on ${PORT}`))).catch(err=>{console.error("Startup failed:",err.message);process.exit(1);});
