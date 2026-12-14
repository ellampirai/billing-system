import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Mic, ShoppingBasket, Plus, Minus, Trash2, ReceiptText, RefreshCw, Wifi, WifiOff, Languages, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';

const API = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const money = (paise = 0) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(paise) / 100);

export default function App() {
  const [products, setProducts] = useState([]);
  const [cart, setCart] = useState({ items: [], subtotalPaise: 0, taxPaise: 0, grandTotalPaise: 0 });
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(false);
  const [notice, setNotice] = useState('Connect your deployed backend to begin.');
  const [language, setLanguage] = useState('en-IN');
  const [lastBill, setLastBill] = useState(null);

  const request = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error?.message || `Request failed (${response.status})`);
    return data;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([request('/api/products'), request('/api/cart')]);
      setProducts(Array.isArray(p) ? p : p.products || []);
      setCart(c); setOnline(true); setNotice('Connected to VoxCheckout backend.');
    } catch (e) { setOnline(false); setNotice(`${e.message}. Check the backend URL and CORS settings.`); }
  }, [request]);
  useEffect(() => { refresh(); }, [refresh]);

  const categories = useMemo(() => ['All', ...new Set(products.map(p => p.category).filter(Boolean))], [products]);
  const filtered = useMemo(() => products.filter(p => (category === 'All' || p.category === category) && `${p.name} ${p.sku}`.toLowerCase().includes(query.toLowerCase())), [products, category, query]);
  const add = async (productId) => { try { setBusy(true); setCart(await request('/api/cart/add', { method: 'POST', body: JSON.stringify({ productId, quantity: 1 }) })); setNotice('Item added to cart.'); } catch (e) { setNotice(e.message); } finally { setBusy(false); } };
  const update = async (productId, quantity) => { try { setBusy(true); if (quantity <= 0) setCart(await request(`/api/cart/remove/${productId}`, { method: 'DELETE' })); else setCart(await request('/api/cart/update', { method: 'PUT', body: JSON.stringify({ productId, quantity }) })); } catch (e) { setNotice(e.message); } finally { setBusy(false); } };
  const checkout = async () => { try { setBusy(true); const bill = await request('/api/cart/checkout', { method: 'POST' }); setLastBill(bill); setCart(await request('/api/cart')); setNotice(`Checkout successful — ${bill.invoiceNumber || 'invoice created'}.`); } catch (e) { setNotice(e.message); } finally { setBusy(false); } };

  const startVoice = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { setNotice('Voice input is not supported in this browser. Try Chrome.'); return; }
    const recognition = new SpeechRecognition(); recognition.lang = language; recognition.interimResults = false;
    recognition.onresult = (event) => { const spoken = event.results[0][0].transcript; setQuery(spoken); setNotice(`Heard: “${spoken}”. Select the matching product below.`); };
    recognition.onerror = () => setNotice('Could not recognize speech. Please try again.'); recognition.start();
  };
  const printBill = () => window.print();

  return <div className="app-shell">
    <header className="topbar"><div className="brand"><div className="brand-mark"><ShoppingBasket size={22}/></div><div><strong>VoxCheckout <span>AI</span></strong><small>SMART RETAIL BILLING</small></div></div><div className="top-actions"><span className={`connection ${online ? 'connected' : ''}`}>{online ? <Wifi size={15}/> : <WifiOff size={15}/>} {online ? 'Backend connected' : 'Backend disconnected'}</span><button className="icon-btn" onClick={refresh} title="Refresh"><RefreshCw size={17}/></button></div></header>
    <main className="main-wrap"><section className="welcome"><div><div className="eyebrow"><Sparkles size={14}/> RETAIL, MADE SIMPLE</div><h1>Billing that listens.<br/><em>Checkout that thinks.</em></h1><p>Search products, add items, and complete your checkout in seconds.</p></div><div className="welcome-art"><div className="art-circle"><ShoppingBasket size={54}/></div><div className="art-chip">VOICE + SMART CART</div></div></section>
    <div className={`notice ${online ? 'good' : 'warn'}`}><span>{online ? <CheckCircle2 size={17}/> : <AlertCircle size={17}/>}</span>{notice}</div>
    <div className="workspace"><section className="catalog panel"><div className="panel-heading"><div><span className="eyebrow">YOUR STORE</span><h2>Products <small>{products.length}</small></h2></div><span className="live-dot">LIVE CATALOG</span></div>
      <div className="search-row"><div className="searchbox"><Search size={18}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search products or say an item..."/><button className="mic-btn" onClick={startVoice} title="Voice search"><Mic size={18}/></button></div><label className="language"><Languages size={15}/><select value={language} onChange={e=>setLanguage(e.target.value)}><option value="en-IN">English</option><option value="ta-IN">தமிழ்</option><option value="hi-IN">हिन्दी</option><option value="te-IN">తెలుగు</option><option value="ml-IN">മലയാളം</option></select></label></div>
      <div className="category-row">{categories.map(c=><button key={c} onClick={()=>setCategory(c)} className={category===c?'active':''}>{c}</button>)}</div>
      <div className="product-grid">{filtered.map(p=><article className="product-card" key={p.id}><div className="product-icon">{(p.name||'P').slice(0,1).toUpperCase()}</div><div className="product-info"><strong>{p.name}</strong><small>{p.sku} · {p.category || 'Store'}</small><div className="product-bottom"><b>{money(p.pricePaise)}</b><small>{p.stockQty ?? p.stock_qty ?? '—'} {p.unit || ''} left</small></div></div><button className="add-btn" disabled={busy || Number(p.stockQty ?? p.stock_qty ?? 1) <= 0} onClick={()=>add(p.id)}><Plus size={17}/></button></article>)}{filtered.length===0&&<div className="empty-products">{products.length ? 'No matching products.' : 'No products loaded. Confirm the backend /api/products endpoint is available.'}</div>}</div>
    </section>
    <aside className="cart-panel panel"><div className="panel-heading"><div><span className="eyebrow">CURRENT ORDER</span><h2>Your Cart <small>{cart.items?.length || 0}</small></h2></div><span className="cart-icon"><ShoppingBasket size={19}/></span></div>
      <div className="cart-items">{(cart.items || []).map(item=><div className="cart-item" key={item.productId}><div className="item-avatar">{item.name?.slice(0,1)}</div><div className="item-main"><strong>{item.name}</strong><small>{money(item.unitPricePaise)} / {item.unit}</small><div className="qty-control"><button disabled={busy} onClick={()=>update(item.productId, Number(item.quantity)-1)}><Minus size={13}/></button><span>{item.quantity}</span><button disabled={busy} onClick={()=>update(item.productId, Number(item.quantity)+1)}><Plus size={13}/></button></div></div><div className="item-price"><b>{money(item.lineTotalPaise)}</b><button className="remove-btn" onClick={()=>update(item.productId,0)} title="Remove"><Trash2 size={14}/></button></div></div>)}{(!cart.items || cart.items.length===0)&&<div className="empty-cart"><div className="empty-cart-icon"><ShoppingBasket size={27}/></div><strong>Your cart is waiting</strong><p>Add products from the catalog to start a bill.</p></div>}</div>
      <div className="bill-summary"><div><span>Subtotal</span><b>{money(cart.subtotalPaise)}</b></div><div><span>GST / Tax</span><b>{money(cart.taxPaise)}</b></div><div className="grand-total"><span>Total payable</span><strong>{money(cart.grandTotalPaise)}</strong></div><button className="checkout-btn" disabled={busy || !cart.items?.length || !online} onClick={checkout}>{busy?'Please wait...':'Complete checkout'} <span>→</span></button><p className="secure-note">Stock is validated by the server at checkout.</p></div>
    </aside></div>
    {lastBill&&<section className="last-bill panel"><div><span className="eyebrow">CHECKOUT COMPLETE</span><h2>{lastBill.invoiceNumber}</h2><p>Order #{lastBill.orderId} · Total {money(lastBill.grandTotalPaise)}</p></div><button className="secondary-btn" onClick={printBill}><ReceiptText size={16}/> Print invoice</button></section>}
    <footer>VOXCHECKOUT AI <span>·</span> Smart billing for modern retail</footer></main>
  </div>;
}
