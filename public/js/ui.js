// ANDRIOS - ui.js

/* =========================
   SAAT
========================= */
(function startClock(){
  const el = document.getElementById("clock");
  if(!el) return;

  function tick(){
    const d = new Date();
    const h = String(d.getHours()).padStart(2,"0");
    const m = String(d.getMinutes()).padStart(2,"0");
    el.textContent = `${h}:${m}`;
  }
  tick();
  setInterval(tick, 1000);
})();

/* =========================
   TOAST / HINT
========================= */
window.ui = {
  hint(el, text, ok=true){
    if(!el) return;
    el.textContent = text || "";
    el.style.color = ok ? "rgba(234,243,255,.75)" : "#ff8aa1";
  },

  toast(text, ms=2200){
    const t = document.createElement("div");
    t.textContent = text;
    t.style.position = "fixed";
    t.style.left = "50%";
    t.style.bottom = "24px";
    t.style.transform = "translateX(-50%)";
    t.style.background = "rgba(0,0,0,.6)";
    t.style.border = "1px solid rgba(255,255,255,.15)";
    t.style.borderRadius = "14px";
    t.style.padding = "12px 14px";
    t.style.backdropFilter = "blur(8px)";
    t.style.zIndex = "9999";
    t.style.fontWeight = "700";
    document.body.appendChild(t);

    setTimeout(()=> t.remove(), ms);
  }
};

/* =========================
   LOCAL STORAGE
========================= */
window.store = {
  set(k,v){ localStorage.setItem(k, JSON.stringify(v)); },
  get(k, d=null){
    try{
      const v = localStorage.getItem(k);
      return v ? JSON.parse(v) : d;
    }catch(e){ return d; }
  },
  del(k){ localStorage.removeItem(k); }
};