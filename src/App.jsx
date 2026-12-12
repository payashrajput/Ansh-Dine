import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Bell, Check, ChefHat, ChevronDown, Clock3, Coffee, Flame, LayoutDashboard, Leaf, LogOut, Menu as MenuIcon, Minus, Moon, Plus, Search, Settings, ShoppingBag, ShoppingCart, Sun, Trash2, Utensils, X, Video, Play } from "lucide-react";

const API = import.meta.env.VITE_API_URL || "";
const RESTAURANT_SLUG = new URLSearchParams(window.location.search).get("restaurant") || "ansh-dine";
const money = n => `₹${Number(n || 0).toLocaleString("en-IN")}`;
async function request(path, options = {}) {
  const token = localStorage.getItem("ansh_admin_token");
  const res = await fetch(`${API}${path}`, { cache: "no-store", ...options, headers: { "Cache-Control": "no-cache", "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
const placeholder = "https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=900";
function App() {
  const [data, setData] = useState(null), [category, setCategory] = useState("All"), [search, setSearch] = useState(""), [cart, setCart] = useState([]), [table, setTable] = useState(Number(new URLSearchParams(location.search).get("table")) || 0);
  const [page, setPage] = useState("menu"), [admin, setAdmin] = useState(false), [login, setLogin] = useState({ email: "", password: "" }), [dark, setDark] = useState(true);
  const [toast, setToast] = useState(""), [customer, setCustomer] = useState(""), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [orderDone, setOrderDone] = useState(null), [qr, setQr] = useState(null);
  const [form, setForm] = useState({ name: "", category: "Starters", price: "", description: "", image: "", veg: true, popular: false });
  const [restaurantForm, setRestaurantForm] = useState({});
  const [newTableLabel, setNewTableLabel] = useState("");
  const [reels, setReels] = useState([]), [customerOrders, setCustomerOrders] = useState([]), [reelForm, setReelForm] = useState({ title: "", caption: "", videoUrl: "" }), [reelFile, setReelFile] = useState(null), [reelMediaType, setReelMediaType] = useState("video"), [uploading, setUploading] = useState(false);
  const [mobileNav, setMobileNav] = useState(false), [alertsEnabled, setAlertsEnabled] = useState(false);
  const [platformLogin, setPlatformLogin] = useState({ username: "", password: "" }), [platformRestaurants, setPlatformRestaurants] = useState([]), [billingLinks, setBillingLinks] = useState({});
  const [newRestaurant, setNewRestaurant] = useState({ name: "", slug: "", username: "", password: "", phone: "", address: "" });
  const [firstPassword, setFirstPassword] = useState("");
  const notificationSnapshot = useRef(null), audioContextRef = useRef(null);
  const notify = msg => { setToast(msg); setTimeout(() => setToast(""), 2800); };
  const loadMenu = async () => { try { setData(await request(`/api/menu?table=${table}&restaurant=${encodeURIComponent(RESTAURANT_SLUG)}`)); } catch (e) { notify(e.message); } };
  const loadReels = async () => { try { const r = await request(`/api/reels?restaurant=${encodeURIComponent(RESTAURANT_SLUG)}`); setReels(r.reels || []); } catch (e) { /* reels are optional */ } };
  const loadCustomerOrders = async () => { const ids = JSON.parse(localStorage.getItem("ansh_order_ids") || "[]"); const rows = await Promise.all(ids.map(async id => { try { return (await request(`/api/orders/${encodeURIComponent(id)}?restaurant=${encodeURIComponent(RESTAURANT_SLUG)}`)).order; } catch { return null; } })); setCustomerOrders(rows.filter(Boolean)); };
  const playNotificationSound = (kind, force = false) => {
    if (!alertsEnabled && !force) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = audioContextRef.current || (audioContextRef.current = new AudioContextClass());
      const play = () => {
        if (ctx.state !== "running") return;
        const notes = kind === "order" ? [660, 880, 990] : [880, 660, 880, 1040];
        notes.forEach((frequency, index) => {
          const start = ctx.currentTime + index * 0.24;
          const oscillator = ctx.createOscillator(), gain = ctx.createGain();
          oscillator.type = "sine"; oscillator.frequency.setValueAtTime(frequency, start);
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.32, start + 0.035);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.21);
          oscillator.connect(gain); gain.connect(ctx.destination);
          oscillator.start(start); oscillator.stop(start + 0.22);
        });
      };
      if (ctx.state !== "running") ctx.resume().then(play).catch(() => {});
      else play();
    } catch { /* sound is optional */ }
  };
  const unlockNotificationAudio = () => {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) { notify("This browser does not support sound alerts."); return; }
      const ctx = audioContextRef.current || (audioContextRef.current = new AudioContextClass());
      ctx.resume().then(() => {
        setAlertsEnabled(true);
        playNotificationSound("order", true);
        notify("Sound alerts enabled. Keep this admin tab open for live alerts.");
      }).catch(() => notify("Browser blocked audio. Check this tab's sound permissions and try again."));
    } catch { notify("Could not enable sound in this browser."); }
  };
  const loadAdmin = async () => {
    try {
      const d = await request("/api/admin/overview");
      const next = { orders: (d.orders || []).map(o => o.id), calls: (d.calls || []).filter(c => c.status === "Pending").map(c => c.id) };
      const previous = notificationSnapshot.current;
      if (previous) {
        if (next.orders.some(id => !previous.orders.includes(id))) playNotificationSound("order");
        if (next.calls.some(id => !previous.calls.includes(id))) playNotificationSound("waiter");
      }
      notificationSnapshot.current = next;
      setData(d); setRestaurantForm(d.restaurant);
    } catch (e) {
      // A suspended restaurant receives 403 from every protected API call.
      // Clear its local session and return it to the login screen immediately.
      if (/suspended|deactivated/i.test(e.message)) {
        localStorage.removeItem("ansh_admin_token");
        setAdmin(false);
        setData(null);
        notificationSnapshot.current = null;
        setPage("login");
        notify("Restaurant access suspended. You have been logged out. Contact the platform administrator.");
      } else {
        setAdmin(false);
        localStorage.removeItem("ansh_admin_token");
        setPage("login");
        notify(e.message);
      }
    }
  };
  useEffect(() => { loadMenu(); loadReels(); loadCustomerOrders(); }, []);
  useEffect(() => { document.documentElement.dataset.theme = dark ? "dark" : "light"; }, [dark]);
  const categories = data?.categories || ["All", "Starters", "Main Course", "Breads", "Desserts", "Beverages"];
  const menu = data?.menu || [];
  const filtered = useMemo(() => menu.filter(i => (category === "All" || i.category === category) && `${i.name} ${i.description}`.toLowerCase().includes(search.toLowerCase())), [menu, category, search]);
  const count = cart.reduce((s, i) => s + i.qty, 0), total = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const add = item => setCart(old => old.some(x => x.id === item.id) ? old.map(x => x.id === item.id ? { ...x, qty: x.qty + 1 } : x) : [...old, { ...item, qty: 1 }]);
  const changeQty = (id, d) => setCart(old => old.map(x => x.id === id ? { ...x, qty: x.qty + d } : x).filter(x => x.qty > 0));
  async function placeOrder() {
    setBusy(true);
    try { const r = await request("/api/orders", { method: "POST", body: JSON.stringify({ items: cart, table, customerName: customer, note, restaurant: RESTAURANT_SLUG }) }); const ids = JSON.parse(localStorage.getItem("ansh_order_ids") || "[]"); localStorage.setItem("ansh_order_ids", JSON.stringify([r.order.id, ...ids.filter(x => x !== r.order.id)].slice(0, 30))); setOrderDone(r.order); setCart([]); await loadCustomerOrders(); }
    catch (e) { notify(e.message); } finally { setBusy(false); }
  }
  async function callWaiter(kind = "Waiter") {
    try { await request("/api/calls", { method: "POST", body: JSON.stringify({ table, kind, restaurant: RESTAURANT_SLUG }) }); notify(`${kind} request sent to the team.`); }
    catch (e) { notify(e.message); }
  }
  async function platformRequest(path, options = {}) {
    const token = localStorage.getItem("ansh_platform_token");
    const res = await fetch(`${API}${path}`, { ...options, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || "Platform request failed.");
    return body;
  }
  async function signInPlatform(e) {
    e.preventDefault(); setBusy(true);
    try {
      const r = await platformRequest("/api/platform/login", { method: "POST", body: JSON.stringify(platformLogin) });
      localStorage.setItem("ansh_platform_token", r.token);
      setPage("platform-dashboard");
      const list = await platformRequest("/api/platform/restaurants");
      setPlatformRestaurants(list.restaurants || []);
    } catch (e) { notify(e.message); } finally { setBusy(false); }
  }
  async function createRestaurant(e) {
    e.preventDefault(); setBusy(true);
    try {
      await platformRequest("/api/platform/restaurants", { method: "POST", body: JSON.stringify(newRestaurant) });
      setNewRestaurant({ name: "", slug: "", username: "", password: "", phone: "", address: "" });
      const list = await platformRequest("/api/platform/restaurants");
      setPlatformRestaurants(list.restaurants || []);
      notify("Restaurant created. Share its username and temporary password securely.");
    } catch (e) { notify(e.message); } finally { setBusy(false); }
  }
  async function changeRestaurantSubscription(id, plan, subscriptionStatus, trialDays) {
    try {
      await platformRequest(`/api/platform/restaurants/${id}/subscription`, { method: "PATCH", body: JSON.stringify({ plan, subscriptionStatus, trialDays }) });
      const list = await platformRequest("/api/platform/restaurants");
      setPlatformRestaurants(list.restaurants || []);
      notify("Restaurant subscription updated.");
    } catch (e) { notify(e.message); }
  }
  async function createBillingLink(id, plan) {
    try { const r = await platformRequest("/api/platform/restaurants/" + id + "/checkout", { method: "POST", body: JSON.stringify({ plan }) }); setBillingLinks(old => ({ ...old, [id]: r })); notify("Razorpay subscription link created. Share it with the restaurant owner."); } catch (e) { notify(e.message); }
  }
  async function changeRestaurantStatus(id, status) {
    try {
      await platformRequest(`/api/platform/restaurants/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
      const list = await platformRequest("/api/platform/restaurants");
      setPlatformRestaurants(list.restaurants || []);
      notify(`Restaurant ${status}.`);
    } catch (e) { notify(e.message); }
  }
  async function signIn(e) {
    e.preventDefault(); setBusy(true);
    try {
      const r = await request("/api/admin/login", { method: "POST", body: JSON.stringify(login) });
      localStorage.setItem("ansh_admin_token", r.token);
      if (r.mustChangePassword) { setFirstPassword(""); setPage("change-password"); }
      else { setAdmin(true); setPage("dashboard"); await loadAdmin(); }
    } catch (e) { notify(e.message); } finally { setBusy(false); }
  }
  async function completeFirstLogin(e) {
    e.preventDefault();
    if (firstPassword.length < 10) return notify("Use at least 10 characters for your new password.");
    setBusy(true);
    try {
      await request("/api/admin/change-password", { method: "POST", body: JSON.stringify({ newPassword: firstPassword }) });
      setAdmin(true); setPage("dashboard"); await loadAdmin(); notify("Password updated. Welcome to your restaurant workspace.");
    } catch (e) { notify(e.message); } finally { setBusy(false); }
  }
  async function saveItem(e) {
    e.preventDefault();
    try { await request("/api/admin/menu", { method: "POST", body: JSON.stringify(form) }); setForm({ name: "", category: "Starters", price: "", description: "", image: "", veg: true, popular: false }); await loadAdmin(); notify("Dish added to your menu."); }
    catch (e) { notify(e.message); }
  }
  async function updateItem(item, patch) { await request(`/api/admin/menu/${item.id}`, { method: "PUT", body: JSON.stringify({ ...item, ...patch }) }); await loadAdmin(); }
  async function deleteItem(id) { if (!confirm("Delete this dish from the menu?")) return; await request(`/api/admin/menu/${id}`, { method: "DELETE" }); await loadAdmin(); notify("Dish removed."); }
  async function updateOrder(id, status) { await request(`/api/admin/orders/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }); await loadAdmin(); }
  async function showQr(t) { try { setQr(await request(`/api/admin/qr/${t.number}`)); } catch (e) { notify(e.message); } }
  async function addTable(e) {
    e.preventDefault();
    try {
      await request("/api/admin/tables", { method: "POST", body: JSON.stringify({ label: newTableLabel }) });
      setNewTableLabel("");
      await loadAdmin();
      notify("New table added.");
    } catch (e) { notify(e.message); }
  }
  async function removeTable(t) {
    if (!confirm(`Remove ${t.label}? Its QR code will no longer open a table-specific menu. Existing orders will remain in your records.`)) return;
    try {
      await request(`/api/admin/tables/${t.id}`, { method: "DELETE" });
      setQr(null);
      await loadAdmin();
      notify(`${t.label} removed.`);
    } catch (e) { notify(e.message); }
  }
  async function saveRestaurant(e) { e.preventDefault(); await request("/api/admin/restaurant", { method: "PUT", body: JSON.stringify(restaurantForm) }); await loadAdmin(); notify("Restaurant profile updated."); }
  async function saveReel(e) { e.preventDefault(); setUploading(true); try { let mediaUrl = reelForm.videoUrl.trim(); if (reelFile) { const cloud = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME, preset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET; if (!cloud || !preset) throw new Error("To upload media files, configure VITE_CLOUDINARY_CLOUD_NAME and VITE_CLOUDINARY_UPLOAD_PRESET in Render. You can use a hosted media URL meanwhile."); const fd = new FormData(); fd.append("file", reelFile); fd.append("upload_preset", preset); const resource = reelMediaType === "image" ? "image" : "video"; const up = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/${resource}/upload`, { method: "POST", body: fd }); const media = await up.json(); if (!up.ok) throw new Error(media.error?.message || "Media upload failed."); mediaUrl = media.secure_url; } if (!mediaUrl) throw new Error(`Choose a ${reelMediaType} file or enter a hosted URL.`); await request("/api/admin/reels", { method: "POST", body: JSON.stringify({ ...reelForm, mediaType: reelMediaType, mediaUrl }) }); setReelForm({ title: "", caption: "", videoUrl: "" }); setReelFile(null); await loadAdmin(); await loadReels(); notify(reelMediaType === "image" ? "Promotional image published." : "Your promotional reel is live."); } catch (e) { notify(e.message); } finally { setUploading(false); } }
  async function deleteReel(id) { if (!confirm("Remove this promotional reel?")) return; await request(`/api/admin/reels/${id}`, { method: "DELETE" }); await loadAdmin(); await loadReels(); notify("Reel removed."); }
  const isAdminPage = ["dashboard", "manage", "orders", "tables", "settings", "reels"].includes(page);
  useEffect(() => {
    if (!isAdminPage || !localStorage.getItem("ansh_admin_token")) return;
    let stopped = false, timer = null;
    // Poll sequentially: a slow request must never overlap the next poll and
    // overwrite a newer order snapshot before its sound can be played.
    const poll = async () => {
      await loadAdmin();
      if (!stopped) timer = window.setTimeout(poll, 8000);
    };
    poll();
    const resumeAudio = () => {
      const ctx = audioContextRef.current;
      if (alertsEnabled && ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    };
    document.addEventListener("visibilitychange", resumeAudio);
    window.addEventListener("focus", resumeAudio);
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resumeAudio);
      window.removeEventListener("focus", resumeAudio);
    };
  }, [page, admin, alertsEnabled]);
  const goAdmin = () => { if (localStorage.getItem("ansh_admin_token")) { setAdmin(true); loadAdmin().then(() => setPage("dashboard")); } else setPage("login"); };
  return <div className="app-shell">
    <header className="topbar">
      <button className="brand" onClick={() => { setPage("menu"); setAdmin(false); }}><span className="brand-mark"><Utensils size={19}/></span><span><b>{data?.restaurant?.name || "Ansh Dine"}</b><small>THE ART OF GOOD FOOD</small></span></button>
      <nav className="desktop-nav">{!isAdminPage && <><button className={page === "menu" ? "active" : ""} onClick={() => setPage("menu")}>Menu</button><button className={page === "my-orders" ? "active" : ""} onClick={() => { setPage("my-orders"); loadCustomerOrders(); }}>My Orders</button><button onClick={() => document.getElementById("about")?.scrollIntoView({ behavior: "smooth" })}>Our story</button></>}</nav>
      <div className="top-actions">
        <button className="icon-btn" title="Toggle theme" onClick={() => setDark(!dark)}>{dark ? <Sun size={18}/> : <Moon size={18}/>}</button>
        {!isAdminPage && <button className="cart-trigger" onClick={() => setPage("checkout")}><ShoppingBag size={17}/><span>Checkout</span><b>{count}</b></button>}
        {isAdminPage ? <button className="icon-btn" title="Back to menu" onClick={() => setPage("menu")}><ArrowLeft size={18}/></button> : <button className="admin-link" onClick={goAdmin}>Restaurant login <ArrowRight size={15}/></button>}
      </div>
    </header>

    {!isAdminPage && page === "menu" && <><section className="hero">
        <div className="hero-copy"><span className="eyebrow"><span className="live-dot"/> FRESHLY PREPARED · MADE WITH LOVE</span><h1>Good food.<br/><em>Great moments.</em></h1><p>{data?.restaurant?.tagline || "A little taste of something wonderful. Discover flavours made to bring people together."}</p><div className="hero-meta"><span><Clock3 size={15}/> 25–35 min</span><i/><span><ChefHat size={16}/> Chef's specials</span><i/><span><Leaf size={15}/> Fresh ingredients</span></div></div>
        <div className="hero-art"><div className="hero-image-wrap"><img src="https://images.unsplash.com/photo-1547592180-85f173990554?w=1200" alt="Beautifully served Indian meal"/><div className="image-stamp"><Flame size={15}/><span>MADE FRESH<br/><b>EVERY DAY</b></span></div></div><div className="hero-orbit orbit-one"/><div className="hero-orbit orbit-two"/></div>
        <div className="hero-bottom"><span>SCROLL TO EXPLORE</span><span className="scroll-line"/></div>
      </section>
      <main className="menu-area">
        <div className="section-heading"><div><span className="eyebrow">A MENU TO REMEMBER</span><h2>Explore our <em>menu</em></h2></div><div className="search-box"><Search size={17}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Find your favourite dish..."/><kbd>⌘ K</kbd></div></div>
        <div className="category-row">{categories.map(c => <button key={c} className={category === c ? "selected" : ""} onClick={() => setCategory(c)}>{c}</button>)}</div>
        <div className="menu-grid">{filtered.map(item => <article className="food-card" key={item.id}><div className="food-image"><img src={item.image || placeholder} alt={item.name} onError={e => e.currentTarget.src = placeholder}/>{item.popular && <span className="popular-tag"><Flame size={12}/> CUSTOMER FAVOURITE</span>}<span className={`food-type ${item.veg ? "veg" : "nonveg"}`}><i/></span><button className="quick-add" onClick={() => add(item)}><Plus size={18}/></button></div><div className="food-info"><div className="food-title"><h3>{item.name}</h3><b>{money(item.price)}</b></div><p>{item.description}</p><div className="food-foot"><span>{item.category}</span><button onClick={() => add(item)}>Add to order <Plus size={14}/></button></div></div></article>)}</div>
        {!filtered.length && <div className="empty-state"><Search size={28}/><h3>No dishes found</h3><p>Try another search or category.</p></div>}
      </main>
      <section className="reels-section"><div className="section-heading"><div><span className="eyebrow">A LITTLE LOOK BEHIND THE FLAVOUR</span><h2>Fresh from <em>our kitchen.</em></h2><p className="reels-intro">Watch our latest restaurant moments, signature dishes and special offers.</p></div><span className="reels-pill"><Play size={13}/> RESTAURANT REELS</span></div><div className="reels-grid">{reels.length ? reels.map(reel => <article className="reel-card" key={reel.id}>{reel.mediaType === "image" ? <img src={reel.mediaUrl || reel.videoUrl} alt={reel.title}/> : <video src={reel.mediaUrl || reel.videoUrl} controls playsInline preload="metadata" poster={reel.poster || undefined}/>}<div className="reel-copy"><b>{reel.title}</b><p>{reel.caption}</p></div></article>) : <div className="reels-empty"><Video size={24}/><span>Our latest food and restaurant videos will appear here.</span></div>}</div></section>
      <section className="callout" id="about"><div className="callout-icon"><Bell size={22}/></div><div><span className="eyebrow">NEED A HAND?</span><h2>We're just a tap <em>away.</em></h2><p>Need recommendations, an extra plate, or ready to order? Let our team know.</p></div><div className="callout-actions"><button className="outline-btn" onClick={() => callWaiter("Waiter")}>Call a waiter <Bell size={15}/></button><button className="solid-btn" onClick={() => setPage("checkout")}>Go to checkout <ArrowRight size={16}/></button></div></section>
      <footer><div className="footer-brand"><span className="brand-mark"><Utensils size={18}/></span><b>{data?.restaurant?.name || "Ansh Dine"}</b></div><span>{data?.restaurant?.address || "Your city, India"}</span><span>© {new Date().getFullYear()} · MADE FOR GOOD TIMES</span></footer>
    </>}

    {page === "checkout" && <main className="inner-page"><button className="back-link" onClick={() => setPage("menu")}><ArrowLeft size={16}/> Back to menu</button><div className="inner-title"><span className="eyebrow">SECURE YOUR SELECTION</span><h1>Checkout <em>made easy.</em></h1><p>Review your items, add your details and send your order to the restaurant.</p></div><div className="cart-layout"><section className="panel cart-items">{cart.length ? cart.map(i => <div className="cart-line" key={i.id}><img src={i.image || placeholder}/><div className="cart-line-main"><b>{i.name}</b><small>{money(i.price)} each</small><div className="qty-control"><button onClick={() => changeQty(i.id, -1)}><Minus size={13}/></button><span>{i.qty}</span><button onClick={() => changeQty(i.id, 1)}><Plus size={13}/></button></div></div><strong>{money(i.price * i.qty)}</strong><button className="remove-btn" onClick={() => setCart(c => c.filter(x => x.id !== i.id))}><Trash2 size={15}/></button></div>) : <div className="empty-state"><ShoppingBag size={32}/><h3>Your order is waiting</h3><p>Add something delicious from our menu.</p><button className="solid-btn" onClick={() => setPage("menu")}>Explore menu</button></div>}</section><aside className="panel checkout"><h3>Order summary</h3><div className="summary-row"><span>Subtotal · {count} items</span><b>{money(total)}</b></div><div className="summary-row"><span>Taxes</span><span>Included at checkout</span></div><div className="summary-total"><span>Total</span><b>{money(total)}</b></div><label>Your name<input value={customer} onChange={e => setCustomer(e.target.value)} placeholder="Name for the order" required/></label><label>Special instructions<textarea value={note} onChange={e => setNote(e.target.value)} placeholder="Any preferences? (optional)"/></label><button className="solid-btn full-btn" disabled={!cart.length || busy || !customer.trim()} onClick={placeOrder}>{busy ? "Placing order..." : "Confirm and place order"} <ArrowRight size={16}/></button><small className="secure-note"><Check size={13}/> Your order is sent directly to our team</small></aside></div></main>}

    {page === "my-orders" && <main className="inner-page customer-orders-page"><button className="back-link" onClick={() => setPage("menu")}><ArrowLeft size={16}/> Back to menu</button><div className="inner-title"><span className="eyebrow">YOUR DINING ACTIVITY</span><h1>My <em>orders.</em></h1><p>Follow your orders from the kitchen to your table.</p></div>{customerOrders.length ? <div className="customer-order-list">{customerOrders.map(o => <article className="customer-order-card" key={o.id}><div className="customer-order-top"><div><span className="eyebrow">ORDER #{o.id}</span><h3>{o.customerName || "Guest"}</h3><small>{new Date(o.createdAt).toLocaleString()} · Table {o.table || "—"}</small></div><span className={`status ${String(o.status).toLowerCase()}`}>{o.status}</span></div><div className="customer-order-items">{o.items.map(i => <span key={i.id}>{i.name} × {i.qty}</span>)}</div><div className="summary-total"><span>Order total</span><b>{money(o.total)}</b></div>{o.note && <p className="order-note">Note: {o.note}</p>}</article>)}</div> : <div className="panel empty-state"><ShoppingBag size={34}/><h3>No orders yet</h3><p>Once you place an order, its live status will appear here.</p><button className="solid-btn" onClick={() => setPage("menu")}>Explore menu <ArrowRight size={15}/></button></div>}</main>}

    {page === "login" && <main className="login-page"><div className="login-card"><span className="brand-mark large"><Utensils size={23}/></span><span className="eyebrow">RESTAURANT CONTROL CENTRE</span><h1>Welcome <em>back.</em></h1><p>Sign in with the username provided by your platform administrator.</p><form onSubmit={signIn}><label>Restaurant username<input type="text" autoComplete="username" value={login.email} onChange={e => setLogin({ ...login, email: e.target.value })} required/></label><label>Password<input type="password" value={login.password} onChange={e => setLogin({ ...login, password: e.target.value })} required placeholder="Enter your password"/></label><button className="solid-btn full-btn" disabled={busy}>{busy ? "Signing in..." : "Sign in to restaurant dashboard"} <ArrowRight size={16}/></button></form><button className="back-link centered" onClick={() => setPage("platform-login")}>Platform owner sign in <ArrowRight size={14}/></button><button className="back-link centered" onClick={() => setPage("menu")}><ArrowLeft size={15}/> Return to digital menu</button></div></main>}


    {page === "change-password" && <main className="login-page"><div className="login-card"><span className="brand-mark large"><Utensils size={23}/></span><span className="eyebrow">SECURE YOUR WORKSPACE</span><h1>Set your <em>password.</em></h1><p>Your platform administrator created a temporary password. Choose a new one before continuing.</p><form onSubmit={completeFirstLogin}><label>New password<input type="password" value={firstPassword} onChange={e => setFirstPassword(e.target.value)} minLength="10" autoComplete="new-password" required placeholder="At least 10 characters"/></label><button className="solid-btn full-btn" disabled={busy}>{busy ? "Saving..." : "Save password and continue"} <ArrowRight size={16}/></button></form><button className="back-link centered" onClick={() => { localStorage.removeItem("ansh_admin_token"); setPage("login"); }}>Sign out</button></div></main>}
    {page === "platform-login" && <main className="login-page"><div className="login-card"><span className="brand-mark large"><Utensils size={23}/></span><span className="eyebrow">ANSH DINE PLATFORM</span><h1>Platform <em>owner.</em></h1><p>Sign in to create and manage restaurant accounts.</p><form onSubmit={signInPlatform}><label>Platform username<input value={platformLogin.username} onChange={e => setPlatformLogin({ ...platformLogin, username: e.target.value })} required autoComplete="username"/></label><label>Password<input type="password" value={platformLogin.password} onChange={e => setPlatformLogin({ ...platformLogin, password: e.target.value })} required autoComplete="current-password"/></label><button className="solid-btn full-btn" disabled={busy}>{busy ? "Signing in..." : "Open platform dashboard"} <ArrowRight size={16}/></button></form><button className="back-link centered" onClick={() => setPage("login")}><ArrowLeft size={15}/> Restaurant sign in</button></div></main>}
    {page === "platform-dashboard" && <main className="inner-page"><div className="admin-heading"><div><span className="eyebrow">SAAS CONTROL CENTRE</span><h1>Platform <em>dashboard.</em></h1><p>Create restaurant workspaces and manage their access.</p></div><button className="outline-btn" onClick={() => { localStorage.removeItem("ansh_platform_token"); setPage("platform-login"); }}>Sign out</button></div><div className="manage-grid"><form className="admin-panel add-form" onSubmit={createRestaurant}><h3>Create a restaurant</h3><label>Restaurant name<input value={newRestaurant.name} onChange={e => setNewRestaurant({ ...newRestaurant, name: e.target.value })} required placeholder="e.g. The Urban Kitchen"/></label><label>Menu URL slug<input value={newRestaurant.slug} onChange={e => setNewRestaurant({ ...newRestaurant, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g,"-") })} required placeholder="the-urban-kitchen"/></label><label>Owner username<input value={newRestaurant.username} onChange={e => setNewRestaurant({ ...newRestaurant, username: e.target.value.toLowerCase() })} required minLength="3"/></label><label>Temporary password<input type="password" value={newRestaurant.password} onChange={e => setNewRestaurant({ ...newRestaurant, password: e.target.value })} required minLength="10"/></label><label>Phone<input value={newRestaurant.phone} onChange={e => setNewRestaurant({ ...newRestaurant, phone: e.target.value })}/></label><label>Address<input value={newRestaurant.address} onChange={e => setNewRestaurant({ ...newRestaurant, address: e.target.value })}/></label><button className="solid-btn full-btn" disabled={busy}>Create restaurant account <Plus size={16}/></button><small className="muted">The owner must change this temporary password after signing in.</small></form><div className="admin-panel"><div className="panel-heading"><h3>Restaurant accounts ({platformRestaurants.length})</h3><button onClick={async () => { try { const r = await platformRequest("/api/platform/restaurants"); setPlatformRestaurants(r.restaurants || []); } catch (e) { notify(e.message); } }}>Refresh</button></div>{platformRestaurants.map(r => <div className="platform-account" key={r.id}><div className="platform-account-head"><div><b>{r.name}</b><small>/{r.slug} · {r.userCount} users</small><small><a href={`/?restaurant=${r.slug}`} target="_blank" rel="noreferrer">Open customer menu ↗</a></small></div><span className={`status ${r.status}`}>{r.status}</span></div><div className="platform-sub-meta"><span>Plan: <b>{r.plan}</b></span><span>Subscription: <b>{r.subscriptionStatus}</b></span><span>{r.trialEndsAt ? `Trial ends ${new Date(r.trialEndsAt).toLocaleDateString()}` : "No trial deadline"}</span></div><div className="platform-actions"><button className="tiny-action" onClick={() => changeRestaurantSubscription(r.id,"starter","active")}>Activate Starter</button><button className="tiny-action" onClick={() => changeRestaurantSubscription(r.id,"growth","active")}>Activate Growth</button><button className="tiny-action" onClick={() => changeRestaurantSubscription(r.id,"pro","active")}>Activate Pro</button><button className="tiny-action" onClick={() => changeRestaurantSubscription(r.id,r.plan==="founder"?"starter":r.plan,"trial",14)}>14-day trial</button><button className="tiny-action" onClick={() => changeRestaurantSubscription(r.id,r.plan,"past_due")}>Mark past due</button><button className="tiny-action" onClick={() => changeRestaurantStatus(r.id,r.status === "active" ? "suspended" : "active")}>{r.status === "active" ? "Suspend" : "Activate account"}</button><button className="tiny-action" onClick={() => createBillingLink(r.id,"starter")}>₹499/mo</button><button className="tiny-action" onClick={() => createBillingLink(r.id,"growth")}>₹999/mo</button><button className="tiny-action" onClick={() => createBillingLink(r.id,"pro")}>₹1,999/mo</button></div>{billingLinks[r.id] && <p className="platform-sub-meta">Payment link ({billingLinks[r.id].plan}): <a href={billingLinks[r.id].shortUrl} target="_blank" rel="noreferrer">Open Razorpay checkout ↗</a> · Share with the owner. Access updates after verified webhook confirmation.</p>}</div>)}{!platformRestaurants.length && <p className="muted">No restaurant accounts yet.</p>}</div></div></main>}

    {isAdminPage && <div className="admin-layout"><aside className={`sidebar ${mobileNav ? "open" : ""}`}><div className="sidebar-label">WORKSPACE</div>{[["dashboard","Overview",LayoutDashboard],["manage","Menu management",Utensils],["orders","Orders",ShoppingCart],["reels","Promotional reels",Video],["tables","Table QR codes",Coffee],["settings","Restaurant profile",Settings]].map(([id,label,Icon]) => <button key={id} className={page === id ? "side-active" : ""} onClick={() => { setPage(id); setMobileNav(false); }}>{<Icon size={17}/>} {label}{id === "orders" && data?.orders?.filter(o => !["Completed","Cancelled"].includes(o.status)).length > 0 && <i className="side-count">{data.orders.filter(o => !["Completed","Cancelled"].includes(o.status)).length}</i>}</button>)}<div className="sidebar-bottom"><button onClick={() => { localStorage.removeItem("ansh_admin_token"); setAdmin(false); setPage("menu"); loadMenu(); }}><LogOut size={17}/> Sign out</button></div></aside><section className="admin-main"><div className="admin-mobile-head"><button className="icon-btn" onClick={() => setMobileNav(!mobileNav)}><MenuIcon/></button><b>ANSH DINE / ADMIN</b></div>
      {page === "dashboard" && <><div className="admin-heading"><div><span className="eyebrow">YOUR RESTAURANT AT A GLANCE</span><h1>Overview<span>.</span></h1><p>Here's what's happening at {data?.restaurant?.name || "your restaurant"} today.</p></div><div className="admin-heading-actions"><button className="outline-btn" onClick={unlockNotificationAudio}>{alertsEnabled ? "Sound alerts on" : "Enable sound alerts"} <Bell size={15}/></button><button className="outline-btn" onClick={() => playNotificationSound("order", true)}>Test order sound</button><button className="outline-btn" onClick={() => playNotificationSound("waiter", true)}>Test waiter sound</button><button className="outline-btn" onClick={loadAdmin}>Refresh data <Clock3 size={15}/></button></div></div><div className="stats-grid"><div className="stat-card"><span>TOTAL MENU ITEMS</span><b>{data?.menu?.length || 0}</b><small>Across all categories</small></div><div className="stat-card"><span>TOTAL ORDERS</span><b>{data?.orders?.length || 0}</b><small>All-time orders</small></div><div className="stat-card"><span>ACTIVE ORDERS</span><b>{data?.orders?.filter(o => !["Completed","Cancelled"].includes(o.status)).length || 0}</b><small>Need your attention</small></div><div className="stat-card"><span>WAITER REQUESTS</span><b>{data?.calls?.filter(c => c.status === "Pending").length || 0}</b><small>Waiting to be attended</small></div></div><div className="admin-columns"><div className="admin-panel"><div className="panel-heading"><h3>Recent orders</h3><button onClick={() => setPage("orders")}>View all <ArrowRight size={14}/></button></div>{(data?.orders || []).slice(0,5).map(o => <div className="mini-order" key={o.id}><div><b>{o.id}</b><small>Table {o.table || "—"} · {new Date(o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small></div><span className={`status ${o.status.toLowerCase()}`}>{o.status}</span><strong>{money(o.total)}</strong></div>)}{!data?.orders?.length && <p className="muted">New orders will appear here.</p>}</div><div className="admin-panel"><div className="panel-heading"><h3>Waiter requests</h3><span className="muted">{data?.calls?.filter(c => c.status === "Pending").length || 0} pending</span></div>{(data?.calls || []).filter(c => c.status === "Pending").slice(0,5).map(c => <div className="mini-order" key={c.id}><div><b>{c.kind} · Table {c.table || "—"}</b><small>{new Date(c.createdAt).toLocaleTimeString()}</small></div><button className="tiny-action" onClick={async () => { await request(`/api/admin/calls/${c.id}`, { method: "PATCH", body: "{}" }); loadAdmin(); }}>Attend</button></div>)}{!data?.calls?.some(c => c.status === "Pending") && <p className="muted">No pending requests.</p>}</div></div></>}
      {page === "manage" && <><div className="admin-heading"><div><span className="eyebrow">KEEP THINGS DELICIOUS</span><h1>Menu <em>management.</em></h1><p>Add dishes, update availability and keep your menu fresh.</p></div></div><div className="manage-grid"><form className="admin-panel add-form" onSubmit={saveItem}><h3>Add a new dish</h3><label>Dish name<input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required placeholder="e.g. Shahi Paneer"/></label><div className="two-fields"><label>Category<select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>{categories.filter(x => x !== "All").map(x => <option>{x}</option>)}</select></label><label>Price (₹)<input type="number" min="1" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} required/></label></div><label>Description<textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Describe your dish"/></label><label>Image URL<input value={form.image} onChange={e => setForm({ ...form, image: e.target.value })} placeholder="https://..."/></label><div className="check-row"><label><input type="checkbox" checked={form.veg} onChange={e => setForm({ ...form, veg: e.target.checked })}/> Vegetarian</label><label><input type="checkbox" checked={form.popular} onChange={e => setForm({ ...form, popular: e.target.checked })}/> Bestseller</label></div><button className="solid-btn full-btn">Add dish <Plus size={16}/></button></form><div className="admin-panel"><div className="panel-heading"><h3>Your dishes ({data?.menu?.length || 0})</h3></div><div className="dish-list">{(data?.menu || []).map(i => <div className="dish-row" key={i.id}><img src={i.image || placeholder}/><div className="dish-row-info"><b>{i.name}</b><small>{i.category} · {money(i.price)}</small><label className="availability"><input type="checkbox" checked={i.available} onChange={e => updateItem(i, { available: e.target.checked })}/> Available</label></div><button className="remove-btn" onClick={() => deleteItem(i.id)}><Trash2 size={16}/></button></div>)}</div></div></div></>}
      {page === "orders" && <><div className="admin-heading"><div><span className="eyebrow">THE KITCHEN BOARD</span><h1>Incoming <em>orders.</em></h1><p>Track every order from received to completed.</p></div><div className="admin-heading-actions"><button className="outline-btn" onClick={unlockNotificationAudio}>{alertsEnabled ? "Sound alerts on" : "Enable sound alerts"} <Bell size={15}/></button><button className="outline-btn" onClick={() => playNotificationSound("order", true)}>Test order sound</button><button className="outline-btn" onClick={() => playNotificationSound("waiter", true)}>Test waiter sound</button><button className="outline-btn" onClick={loadAdmin}>Refresh <Clock3 size={15}/></button></div></div><div className="admin-panel table-panel"><div className="data-table"><div className="data-head"><span>ORDER</span><span>TABLE / CUSTOMER</span><span>ITEMS</span><span>TOTAL</span><span>STATUS</span></div>{(data?.orders || []).map(o => <div className="data-row" key={o.id}><b>{o.id}<small>{new Date(o.createdAt).toLocaleString()}</small></b><span>Table {o.table || "—"}<small>{o.customerName}</small></span><span>{o.items.map(i => `${i.name} ×${i.qty}`).join(", ")}</span><b>{money(o.total)}</b><select value={o.status} onChange={e => updateOrder(o.id, e.target.value)}>{["Received","Preparing","Ready","Completed","Cancelled"].map(s => <option>{s}</option>)}</select></div>)}</div>{!data?.orders?.length && <p className="muted">No orders yet. Customer orders will show up here.</p>}</div></>}
      {page === "reels" && <><div className="admin-heading"><div><span className="eyebrow">SHOWCASE YOUR RESTAURANT</span><h1>Promotions <em>& reels.</em></h1><p>Publish offer posters, food photos, announcements and short restaurant videos.</p></div></div><div className="manage-grid reels-admin-grid"><form className="admin-panel add-form" onSubmit={saveReel}><h3>Add a promotion</h3><label>Content type<select value={reelMediaType} onChange={e => { setReelMediaType(e.target.value); setReelFile(null); setReelForm({ ...reelForm, videoUrl: "" }); }}><option value="video">Video reel</option><option value="image">Offer / promotional image</option></select></label><label>{reelMediaType === "image" ? "Promotion title" : "Reel title"}<input value={reelForm.title} onChange={e => setReelForm({ ...reelForm, title: e.target.value })} required placeholder={reelMediaType === "image" ? "e.g. 20% off this weekend" : "e.g. Our signature butter paneer"}/></label><label>Caption<textarea value={reelForm.caption} onChange={e => setReelForm({ ...reelForm, caption: e.target.value })} placeholder="Offer details, dates, terms or a short description."/></label><label>Upload {reelMediaType === "image" ? "image" : "video"} file<input type="file" accept={reelMediaType === "image" ? "image/jpeg,image/png,image/webp" : "video/mp4,video/webm,video/quicktime"} onChange={e => setReelFile(e.target.files?.[0] || null)}/></label><p className="muted">{reelMediaType === "image" ? "JPG, PNG or WebP. Great for discount posters, festival offers and food photography." : "MP4, WebM or MOV. Uploads are hosted securely through Cloudinary."} Configure the Cloudinary unsigned upload preset in Render.</p><div className="reel-or">OR USE A HOSTED {reelMediaType.toUpperCase()} LINK</div><label>{reelMediaType === "image" ? "Image URL" : "Video URL"}<input type="url" value={reelForm.videoUrl} onChange={e => setReelForm({ ...reelForm, videoUrl: e.target.value })} placeholder={reelMediaType === "image" ? "https://...jpg" : "https://...mp4"}/></label><button className="solid-btn full-btn" disabled={uploading}>{uploading ? "Publishing..." : reelMediaType === "image" ? "Publish promotion" : "Publish reel"} <Play size={15}/></button></form><div className="admin-panel"><div className="panel-heading"><h3>Published promotions ({data?.reels?.length || reels.length})</h3></div><div className="admin-reel-list">{(data?.reels || reels).map(r => <div className="admin-reel-row" key={r.id}>{r.mediaType === "image" ? <img src={r.mediaUrl || r.videoUrl} alt={r.title}/> : <video src={r.mediaUrl || r.videoUrl} controls playsInline/>}<div><b>{r.title}</b><small>{r.caption}</small><small>{r.mediaType === "image" ? "Image promotion" : "Video reel"}</small></div><button className="remove-btn" onClick={() => deleteReel(r.id)}><Trash2 size={16}/></button></div>)}{!(data?.reels || reels).length && <p className="muted">Your published promotions and reels will appear here.</p>}</div></div></div></>}
    {page === "tables" && <><div className="admin-heading"><div><span className="eyebrow">SCAN. BROWSE. ENJOY.</span><h1>Table <em>management.</em></h1><p>Add or remove dining tables and generate a unique QR code for each one.</p></div></div><div className="admin-panel add-form table-add-panel"><form onSubmit={addTable}><h3>Add a table</h3><label>Table name or label<input value={newTableLabel} onChange={e => setNewTableLabel(e.target.value)} placeholder="e.g. Window Table (optional)"/></label><button className="solid-btn full-btn"><Plus size={16}/> Add table</button><small className="muted">A table number will be assigned automatically.</small></form></div><div className="qr-grid">{(data?.tables || []).map(t => <div className="admin-panel qr-card" key={t.id}><span className="eyebrow">TABLE {t.number}</span><div className="qr-placeholder"><Utensils size={30}/></div><h3>{t.label}</h3><button className="outline-btn" onClick={() => showQr(t)}>Generate QR <ArrowRight size={14}/></button><button className="remove-btn table-remove" onClick={() => removeTable(t)} title={`Remove ${t.label}`}><Trash2 size={16}/> Remove table</button></div>)}</div>{!(data?.tables || []).length && <div className="admin-panel empty-state"><Coffee size={30}/><h3>No tables added yet</h3><p>Add your first dining table above to generate its QR code.</p></div>}{qr && <div className="modal-backdrop" onClick={() => setQr(null)}><div className="qr-modal" onClick={e => e.stopPropagation()}><button className="modal-close" onClick={() => setQr(null)}><X/></button><h2>Table QR code</h2><img src={qr.dataUrl}/><p>{qr.url}</p><a className="solid-btn" href={qr.dataUrl} download="ansh-dine-table-qr.png">Download QR <ArrowRight size={15}/></a></div></div>}</>}
      {page === "settings" && <><div className="admin-heading"><div><span className="eyebrow">MAKE IT YOURS</span><h1>Restaurant <em>profile.</em></h1><p>These details appear on your customer-facing digital menu.</p></div></div><form className="admin-panel settings-form" onSubmit={saveRestaurant}><label>Restaurant name<input value={restaurantForm.name || ""} onChange={e => setRestaurantForm({ ...restaurantForm, name: e.target.value })}/></label><label>Tagline<input value={restaurantForm.tagline || ""} onChange={e => setRestaurantForm({ ...restaurantForm, tagline: e.target.value })}/></label><label>Address<input value={restaurantForm.address || ""} onChange={e => setRestaurantForm({ ...restaurantForm, address: e.target.value })}/></label><label>Contact number<input value={restaurantForm.phone || ""} onChange={e => setRestaurantForm({ ...restaurantForm, phone: e.target.value })}/></label><button className="solid-btn">Save changes <Check size={15}/></button></form></>}
      </section></div>}

    {orderDone && <div className="modal-backdrop"><div className="success-modal"><div className="success-icon"><Check size={30}/></div><span className="eyebrow">ORDER RECEIVED</span><h2>That's a <em>great choice.</em></h2><p>Your order <b>{orderDone.id}</b> has been sent to our team. We'll get started shortly.</p><div className="summary-total"><span>Order total</span><b>{money(orderDone.total)}</b></div><button className="solid-btn full-btn" onClick={() => { setOrderDone(null); setPage("my-orders"); loadCustomerOrders(); }}>View my orders <ArrowRight size={16}/></button></div></div>}
    {toast && <div className="toast"><Check size={16}/>{toast}</div>}
  </div>;
}
export default App;