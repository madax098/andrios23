// ANDRIOS - room.js

const socket = io();

// Elements
const meAvatarEl = document.getElementById("meAvatar");
const meNameEl   = document.getElementById("meName");
const roomInfoEl = document.getElementById("roomInfo");

const roomOnlineEl = document.getElementById("roomOnline");

const msgListEl = document.getElementById("msgList");
const usersListEl = document.getElementById("usersList");

const msgInputEl = document.getElementById("msgInput");
const sendBtnEl = document.getElementById("sendBtn");

const typingLineEl = document.getElementById("typingLine");

const btnLeave = document.getElementById("btnLeave");
const btnSettings = document.getElementById("btnSettings");
const settingsPanel = document.getElementById("settingsPanel");
const settingsHint = document.getElementById("settingsHint");

const holdToTalkBtn = document.getElementById("holdToTalk");

// URL params
const params = new URLSearchParams(location.search);
const roomId = (params.get("room") || "").trim().toUpperCase();
const pin = (params.get("pin") || "").trim();

// User data from storage
const user = store.get("andrios_user", null);
const lastJoin = store.get("andrios_lastJoin", null);

let typingTimer = null;
let remoteTyping = new Map(); // socketId -> name

// Audio record
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;

// Theme
applyTheme(store.get("andrios_theme", "sky"));

/* =========================
   GUARDS
========================= */
function goHome(msg){
  if(msg) ui.toast(msg);
  setTimeout(()=> window.location.href = "index.html", 500);
}

if(!user?.name || !user?.avatar){
  goHome("Önce profil seçip giriş yapman lazım.");
}

const effectiveRoomId = roomId || lastJoin?.roomId;
const effectivePin = pin || lastJoin?.pin;

if(!effectiveRoomId || !effectivePin){
  goHome("Oda bilgisi eksik. Lobiye dön.");
}

/* =========================
   INIT USER ON SERVER
========================= */
socket.emit("user:init", { name: user.name, avatar: user.avatar }, (res) => {
  if(!res?.ok){
    goHome("Kullanıcı başlatılamadı.");
    return;
  }
  meAvatarEl.src = user.avatar;
  meNameEl.textContent = user.name;

  joinRoom();
});

/* =========================
   JOIN ROOM
========================= */
function joinRoom(){
  socket.emit("room:join", { roomId: effectiveRoomId, pin: effectivePin }, (res) => {
    if(!res?.ok){
      if(res?.error === "PIN_WRONG") return goHome("PIN yanlış.");
      if(res?.error === "ROOM_NOT_FOUND") return goHome("Oda bulunamadı.");
      return goHome("Odaya girilemedi.");
    }

    roomInfoEl.textContent = `Oda: ${effectiveRoomId} • ${res.room?.name || ""}`;
    roomOnlineEl.textContent = String(res.room?.onlineCount ?? 0);

    // kullanıcı listesi
    renderUsersFromArray(res.users || []);

    // geçmiş mesajlar
    msgListEl.innerHTML = "";
    (res.messages || []).forEach(addMessageToUI);

    scrollDown();
    ui.toast("Odaya bağlandı ✅");
  });
}

/* =========================
   USERS UI
========================= */
function renderUsersFromArray(arr){
  usersListEl.innerHTML = "";
  arr.forEach((u) => addUserToUI({
    socketId: u.socketId || u.id || "",
    name: u.name,
    avatar: u.avatar
  }));
}

function addUserToUI(u){
  const wrap = document.createElement("div");
  wrap.className = "userItem";
  wrap.dataset.sid = u.socketId;

  const img = document.createElement("img");
  img.src = u.avatar || user.avatar;
  img.alt = "u";

  const box = document.createElement("div");
  box.className = "u";

  const n = document.createElement("div");
  n.textContent = u.name || "Biri";
  n.style.fontWeight = "900";

  const s = document.createElement("span");
  s.textContent = (u.socketId === socket.id) ? "Sen" : "Online";

  box.appendChild(n);
  box.appendChild(s);

  wrap.appendChild(img);
  wrap.appendChild(box);

  usersListEl.appendChild(wrap);
}

/* =========================
   MESSAGES UI
========================= */
function addMessageToUI(m){
  const row = document.createElement("div");
  row.className = "msg";
  row.dataset.mid = m.id;

  const av = document.createElement("img");
  av.className = "a";
  av.src = m.avatar || user.avatar;
  av.alt = "a";

  const bubble = document.createElement("div");
  bubble.className = "bub";

  const meta = document.createElement("div");
  meta.className = "meta";

  const left = document.createElement("div");
  left.textContent = `${m.from || "?"} • ${fmtTime(m.ts)}`;

  const right = document.createElement("div");
  const read = document.createElement("span");
  read.className = "readState";
  read.textContent = "✔"; // default

  // okunduysa (başkaları da okuduyssa) ✔✔
  const readBy = m.readBy || [];
  if(readBy.length >= 2) { // en az 2 kişi okudu varsayımı
    read.textContent = "✔✔";
    read.classList.add("read");
  }

  right.appendChild(read);
  meta.appendChild(left);
  meta.appendChild(right);

  const text = document.createElement("div");
  text.className = "text";

  if(m.type === "audio" && m.audioUrl){
    // basit audio player (bar'ı sonra güzelleştiririz)
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.src = m.audioUrl;
    audio.style.width = "260px";
    text.appendChild(audio);
  } else {
    text.textContent = m.text || "";
  }

  bubble.appendChild(meta);
  bubble.appendChild(text);

  row.appendChild(av);
  row.appendChild(bubble);

  msgListEl.appendChild(row);

  // mesaj geldikten sonra okundu bildirimi (ekranda görünüyorsa)
  requestAnimationFrame(() => {
    tryMarkRead(m.id);
  });
}

/* =========================
   HELPERS
========================= */
function fmtTime(ts){
  if(!ts) return "";
  const d = new Date(ts);
  const h = String(d.getHours()).padStart(2,"0");
  const m = String(d.getMinutes()).padStart(2,"0");
  return `${h}:${m}`;
}
function scrollDown(){
  msgListEl.scrollTop = msgListEl.scrollHeight;
}

function tryMarkRead(messageId){
  // Basit: yeni mesaj gelince hemen "read" bas
  socket.emit("msg:read", { messageId });
}

/* =========================
   SEND MESSAGE
========================= */
function sendText(){
  const text = (msgInputEl.value || "").trim();
  if(!text) return;

  socket.emit("msg:send", { text }, (res) => {
    if(!res?.ok) ui.toast("Mesaj gönderilemedi.");
  });

  msgInputEl.value = "";
  stopTyping();
}

sendBtnEl.addEventListener("click", sendText);
msgInputEl.addEventListener("keydown", (e) => {
  if(e.key === "Enter") sendText();
});

/* =========================
   TYPING
========================= */
function startTyping(){
  socket.emit("typing", { isTyping: true });
  clearTimeout(typingTimer);
  typingTimer = setTimeout(stopTyping, 900);
}
function stopTyping(){
  socket.emit("typing", { isTyping: false });
  clearTimeout(typingTimer);
  typingTimer = null;
}
msgInputEl.addEventListener("input", () => startTyping());

function renderTypingLine(){
  const names = Array.from(remoteTyping.values());
  if(!names.length){
    typingLineEl.textContent = "";
    return;
  }
  if(names.length === 1){
    typingLineEl.textContent = `${names[0]} yazıyor...`;
    return;
  }
  typingLineEl.textContent = `${names.slice(0,2).join(", ")} yazıyor...`;
}

/* =========================
   LEAVE
========================= */
btnLeave.addEventListener("click", () => {
  socket.emit("room:leave", {}, () => {
    ui.toast("Odadan çıktın.");
    window.location.href = "index.html";
  });
});

/* =========================
   SETTINGS / THEME
========================= */
btnSettings.addEventListener("click", () => {
  settingsPanel.classList.toggle("hidden");
});

document.querySelectorAll(".themeBtn").forEach(btn => {
  btn.addEventListener("click", () => {
    const t = btn.dataset.theme;
    store.set("andrios_theme", t);
    applyTheme(t);
    ui.hint(settingsHint, `Tema: ${t}`, true);
  });
});

function applyTheme(t){
  // basit theme class
  document.body.dataset.theme = t;
  // küçük farklar:
  if(t === "dark"){
    document.body.style.filter = "saturate(0.9)";
  } else if(t === "neon"){
    document.body.style.filter = "saturate(1.2) contrast(1.05)";
  } else {
    document.body.style.filter = "none";
  }
}

/* =========================
   AUDIO (HOLD TO TALK)
   - Basılı tut: kayıt başlat
   - Bırak: blob -> base64 -> mesaj olarak yolla (şimdilik URL yok, sonra server/storage)
========================= */
async function startRecord(){
  if(isRecording) return;
  isRecording = true;
  audioChunks = [];
  holdToTalkBtn.textContent = "⏺";

  try{
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    mediaRecorder = new MediaRecorder(stream);

    mediaRecorder.ondataavailable = (e) => {
      if(e.data && e.data.size > 0) audioChunks.push(e.data);
    };

    mediaRecorder.onstop = async () => {
      // stream kapat
      stream.getTracks().forEach(t=>t.stop());

      const blob = new Blob(audioChunks, { type: "audio/webm" });
      const url = URL.createObjectURL(blob);

      // Şimdilik: aynı odadakilere "audioUrl" olarak gönderelim (kalıcı değil)
      // Kalıcı yapmak için: Storage lazım (bir sonraki adım).
      socket.emit("msg:send", { text: `[Sesli mesaj] ${url}` }, (res) => {
        if(!res?.ok) ui.toast("Sesli mesaj gönderilemedi.");
      });

      holdToTalkBtn.textContent = "🎤";
      isRecording = false;
    };

    mediaRecorder.start();
    ui.toast("Kayıt başladı (basılı tut)...");
  } catch(e){
    isRecording = false;
    holdToTalkBtn.textContent = "🎤";
    ui.toast("Mikrofon izni gerekli.");
  }
}

function stopRecord(){
  if(!isRecording || !mediaRecorder) return;
  try{
    mediaRecorder.stop();
  }catch(e){}
}

// Basılı tutma olayları (mouse + touch)
holdToTalkBtn.addEventListener("mousedown", startRecord);
holdToTalkBtn.addEventListener("mouseup", stopRecord);
holdToTalkBtn.addEventListener("mouseleave", stopRecord);

holdToTalkBtn.addEventListener("touchstart", (e) => { e.preventDefault(); startRecord(); }, {passive:false});
holdToTalkBtn.addEventListener("touchend", (e) => { e.preventDefault(); stopRecord(); }, {passive:false});

/* =========================
   SOCKET LISTENERS
========================= */
socket.on("room:onlineCount", (data) => {
  if(data?.roomId === effectiveRoomId){
    roomOnlineEl.textContent = String(data?.online ?? 0);
  }
});

socket.on("room:users", (data) => {
  if(data?.roomId !== effectiveRoomId) return;

  usersListEl.innerHTML = "";
  (data.users || []).forEach(addUserToUI);

  // online sayısı da güncelle
  roomOnlineEl.textContent = String(data?.onlineCount ?? 0);
});

socket.on("msg:new", (m) => {
  // Sesli mesaj demo: text içinde blob url varsa audio render etmiyoruz,
  // şimdilik düz text.
  addMessageToUI(m);
  scrollDown();
});

socket.on("typing", (data) => {
  if(!data) return;
  if(data.isTyping){
    remoteTyping.set(data.socketId, data.name || "Biri");
  } else {
    remoteTyping.delete(data.socketId);
  }
  renderTypingLine();
});

socket.on("msg:readUpdate", (data) => {
  const mid = data?.messageId;
  if(!mid) return;

  const el = msgListEl.querySelector(`[data-mid="${mid}"] .readState`);
  if(!el) return;

  const count = (data.readBy || []).length;
  if(count >= 2){
    el.textContent = "✔✔";
    el.classList.add("read");
  } else {
    el.textContent = "✔";
    el.classList.remove("read");
  }
});