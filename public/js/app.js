// ANDRIOS - app.js (index page)

const socket = io();

// Elements
const globalOnlineEl = document.getElementById("globalOnline");

const avatarPreview = document.getElementById("avatarPreview");
const avatarGrid = document.getElementById("avatarGrid");
const shuffleBtn = document.getElementById("shuffleAvatars");

const nameInput = document.getElementById("nameInput");

const btnCreateScreen = document.getElementById("btnCreateScreen");
const btnJoinScreen = document.getElementById("btnJoinScreen");

const createPanel = document.getElementById("createPanel");
const joinPanel = document.getElementById("joinPanel");

const createRoomName = document.getElementById("createRoomName");
const createRoomPin  = document.getElementById("createRoomPin");
const btnCreateRoom  = document.getElementById("btnCreateRoom");
const createMsg      = document.getElementById("createMsg");

const joinRoomId = document.getElementById("joinRoomId");
const joinRoomPin = document.getElementById("joinRoomPin");
const btnJoinRoom = document.getElementById("btnJoinRoom");
const joinMsg     = document.getElementById("joinMsg");

const roomsListEl = document.getElementById("roomsList");

// Avatar pool (bilim-kurgu hissi veren seed'ler)
// İstersen bunu sonradan assets/avatars gerçek görsellerle değiştiririz.
let avatarSeeds = [
  "andrios-nova",
  "andrios-cyber",
  "andrios-void",
  "andrios-quantum",
  "andrios-orion",
  "andrios-neon"
];

function avatarUrl(seed){
  // Telifsiz hızlı çözüm: picsum seed
  // İstersen bunu: assets/avatars/ava1.png ... yaparız
  return `https://picsum.photos/seed/${encodeURIComponent(seed)}/160`;
}

let selectedAvatarSeed = avatarSeeds[0];

function renderAvatars(){
  avatarGrid.innerHTML = "";
  avatarSeeds.forEach((seed) => {
    const tile = document.createElement("div");
    tile.className = "avatarTile" + (seed === selectedAvatarSeed ? " active" : "");
    const img = document.createElement("img");
    img.src = avatarUrl(seed);
    img.alt = "avatar";
    tile.appendChild(img);
    tile.onclick = () => {
      selectedAvatarSeed = seed;
      avatarPreview.src = avatarUrl(seed);
      renderAvatars();
    };
    avatarGrid.appendChild(tile);
  });
}

function shuffleAvatars(){
  avatarSeeds = avatarSeeds
    .map(v => ({v, r: Math.random()}))
    .sort((a,b)=>a.r-b.r)
    .map(x=>x.v);

  selectedAvatarSeed = avatarSeeds[0];
  avatarPreview.src = avatarUrl(selectedAvatarSeed);
  renderAvatars();
}

// Panels
function showCreate(){
  createPanel.classList.remove("hidden");
  joinPanel.classList.add("hidden");
  ui.hint(createMsg, "");
  ui.hint(joinMsg, "");
}
function showJoin(){
  joinPanel.classList.remove("hidden");
  createPanel.classList.add("hidden");
  ui.hint(createMsg, "");
  ui.hint(joinMsg, "");
}

// Init UI
(function boot(){
  // restore last user
  const last = store.get("andrios_user", null);
  if(last?.name){
    nameInput.value = last.name;
  }
  if(last?.avatarSeed){
    selectedAvatarSeed = last.avatarSeed;
    avatarPreview.src = avatarUrl(selectedAvatarSeed);
  }

  renderAvatars();
  showJoin(); // default join
})();

shuffleBtn?.addEventListener("click", shuffleAvatars);
btnCreateScreen?.addEventListener("click", showCreate);
btnJoinScreen?.addEventListener("click", showJoin);

/* =========================
   SOCKET EVENTS
========================= */
socket.on("global:online", (data) => {
  if(globalOnlineEl) globalOnlineEl.textContent = String(data?.totalOnline ?? 0);
});

socket.on("rooms:list", (list) => {
  renderRooms(list || []);
});

function renderRooms(list){
  roomsListEl.innerHTML = "";

  if(!list.length){
    const empty = document.createElement("div");
    empty.className = "hint";
    empty.textContent = "Şu an aktif oda yok. İstersen sen oluştur 🙂";
    roomsListEl.appendChild(empty);
    return;
  }

  list
    .sort((a,b)=> (b.onlineCount||0) - (a.onlineCount||0))
    .forEach((r) => {
      const item = document.createElement("div");
      item.className = "roomItem";
      item.title = "Seçmek için tıkla";

      const meta = document.createElement("div");
      meta.className = "roomMeta";

      const name = document.createElement("div");
      name.className = "roomName";
      name.textContent = r.name;

      const sub = document.createElement("div");
      sub.className = "roomSub";
      sub.textContent = `Kod: ${r.id} • Online: ${r.onlineCount ?? 0} • PIN: ${r.hasPin ? "Var" : "Yok"}`;

      meta.appendChild(name);
      meta.appendChild(sub);

      const go = document.createElement("div");
      go.className = "chip";
      go.textContent = "Seç";

      item.appendChild(meta);
      item.appendChild(go);

      item.onclick = () => {
        joinRoomId.value = r.id;
        ui.toast(`Oda seçildi: ${r.id}`);
      };

      roomsListEl.appendChild(item);
    });
}

/* =========================
   HELPERS
========================= */
function getUserOrWarn(){
  const name = (nameInput.value || "").trim();
  if(!name){
    ui.toast("İsim yazman lazım kanka 🙂");
    return null;
  }
  const avatarSeed = selectedAvatarSeed;
  return { name, avatarSeed, avatar: avatarUrl(avatarSeed) };
}

function initUser(cb){
  const u = getUserOrWarn();
  if(!u) return;

  store.set("andrios_user", u);

  socket.emit("user:init", { name: u.name, avatar: u.avatar }, (res) => {
    if(!res?.ok){
      ui.toast("Kullanıcı başlatılamadı.");
      return;
    }
    cb?.(u);
  });
}

/* =========================
   CREATE ROOM
========================= */
btnCreateRoom?.addEventListener("click", () => {
  initUser(() => {
    const rname = (createRoomName.value || "").trim();
    const pin = (createRoomPin.value || "").trim();

    if(!rname) return ui.hint(createMsg, "Oda adı gerekli.", false);
    if(!pin) return ui.hint(createMsg, "PIN zorunlu.", false);

    socket.emit("room:create", { name: rname, pin }, (res) => {
      if(!res?.ok){
        ui.hint(createMsg, "Oda oluşturulamadı.", false);
        return;
      }
      ui.hint(createMsg, `Oda oluşturuldu! Kod: ${res.roomId}`, true);

      // Direkt odaya yönlendir
      const roomId = res.roomId;
      store.set("andrios_lastJoin", { roomId, pin });
      window.location.href = `room.html?room=${encodeURIComponent(roomId)}&pin=${encodeURIComponent(pin)}`;
    });
  });
});

/* =========================
   JOIN ROOM
========================= */
btnJoinRoom?.addEventListener("click", () => {
  initUser(() => {
    const roomId = (joinRoomId.value || "").trim().toUpperCase();
    const pin = (joinRoomPin.value || "").trim();

    if(!roomId) return ui.hint(joinMsg, "Oda kodu gerekli.", false);
    if(!pin) return ui.hint(joinMsg, "PIN gerekli.", false);

    // Biz join işlemini room.html içinde yapacağız (daha temiz)
    store.set("andrios_lastJoin", { roomId, pin });
    window.location.href = `room.html?room=${encodeURIComponent(roomId)}&pin=${encodeURIComponent(pin)}`;
  });
});

// İlk açılışta oda listesini iste
socket.emit("rooms:get", {}, (res) => {
  if(res?.ok) renderRooms(res.rooms || []);
});