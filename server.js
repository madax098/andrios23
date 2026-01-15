const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// Frontend (public) servis et
app.use(express.static(path.join(__dirname, "public")));

/**
 * In-memory DB (basit)
 * İstersen sonra JSON dosyaya / gerçek DB'ye taşırız.
 */
const rooms = new Map(); // roomId -> { id, name, pin, ownerId, createdAt, users: Map(socketId->user), messages: [] }
let totalOnline = 0;

function genRoomId() {
  return Math.random().toString(36).slice(2, 8).toUpperCase(); // 6 char
}

function safeRoomSummary(room) {
  return {
    id: room.id,
    name: room.name,
    hasPin: !!room.pin,
    createdAt: room.createdAt,
    onlineCount: room.users.size,
  };
}

function emitLobbyStats() {
  // Lobiye bağlı olanlara genel online sayısı
  io.emit("global:online", { totalOnline });
  // Oda listesini güncelle (herkese)
  const list = Array.from(rooms.values()).map(safeRoomSummary);
  io.emit("rooms:list", list);
}

function emitRoomUsers(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;

  const users = Array.from(room.users.values()).map((u) => ({
    socketId: u.socketId,
    name: u.name,
    avatar: u.avatar,
    joinedAt: u.joinedAt,
    isOwner: u.socketId === room.ownerId,
  }));

  io.to(roomId).emit("room:users", {
    roomId,
    onlineCount: room.users.size,
    users,
  });

  // room.html üstte sağdaki online sayısı için
  io.to(roomId).emit("room:onlineCount", { roomId, online: room.users.size });
  emitLobbyStats();
}

// Socket
io.on("connection", (socket) => {
  totalOnline++;
  emitLobbyStats();

  // Bu socket'in user bilgisi
  socket.data.user = null;
  socket.data.roomId = null;

  // Kullanıcı kendini tanıtsın (index/app.js bunu çağıracak)
  socket.on("user:init", (payload, cb) => {
    const name = (payload?.name || "").trim().slice(0, 18);
    const avatar = (payload?.avatar || "").trim().slice(0, 120);

    if (!name) {
      cb?.({ ok: false, error: "NAME_REQUIRED" });
      return;
    }

    socket.data.user = {
      socketId: socket.id,
      name,
      avatar,
      joinedAt: Date.now(),
    };

    cb?.({ ok: true, user: socket.data.user });
  });

  // Oda oluştur
  socket.on("room:create", (payload, cb) => {
    if (!socket.data.user) {
      cb?.({ ok: false, error: "USER_NOT_INIT" });
      return;
    }

    const name = (payload?.name || "").trim().slice(0, 30);
    const pin = String(payload?.pin || "").trim().slice(0, 20);

    if (!name) return cb?.({ ok: false, error: "ROOM_NAME_REQUIRED" });
    if (!pin) return cb?.({ ok: false, error: "PIN_REQUIRED" });

    let id = genRoomId();
    while (rooms.has(id)) id = genRoomId();

    const room = {
      id,
      name,
      pin,
      ownerId: socket.id,
      createdAt: Date.now(),
      users: new Map(),
      messages: [], // {id, from, text, ts, readBy:Set}
    };

    rooms.set(id, room);

    cb?.({ ok: true, room: safeRoomSummary(room), roomId: id });
    emitLobbyStats();
  });

  // Odaya gir
  socket.on("room:join", async (payload, cb) => {
    try {
      if (!socket.data.user) return cb?.({ ok: false, error: "USER_NOT_INIT" });

      const roomId = String(payload?.roomId || "").trim().toUpperCase();
      const pin = String(payload?.pin || "").trim();

      const room = rooms.get(roomId);
      if (!room) return cb?.({ ok: false, error: "ROOM_NOT_FOUND" });
      if (room.pin !== pin) return cb?.({ ok: false, error: "PIN_WRONG" });

      // Önce eski odadan çık
      if (socket.data.roomId) {
        const old = socket.data.roomId;
        socket.leave(old);
        const oldRoom = rooms.get(old);
        if (oldRoom) {
          oldRoom.users.delete(socket.id);
          // Boş kaldıysa sil (istersen kapatırız)
          if (oldRoom.users.size === 0) rooms.delete(old);
          else emitRoomUsers(old);
        }
      }

      // Yeni odaya gir
      socket.join(roomId);
      socket.data.roomId = roomId;
      room.users.set(socket.id, socket.data.user);

      // Odaya init bilgileri
      cb?.({
        ok: true,
        room: safeRoomSummary(room),
        users: Array.from(room.users.values()),
        // son 50 mesaj
        messages: room.messages.slice(-50).map((m) => ({
          id: m.id,
          from: m.from,
          avatar: m.avatar,
          text: m.text,
          ts: m.ts,
          readBy: Array.from(m.readBy),
        })),
      });

      emitRoomUsers(roomId);
    } catch (e) {
      cb?.({ ok: false, error: "JOIN_FAILED" });
    }
  });

  // Oda listesi iste
  socket.on("rooms:get", (_payload, cb) => {
    const list = Array.from(rooms.values()).map(safeRoomSummary);
    cb?.({ ok: true, rooms: list });
  });

  // Mesaj gönder
  socket.on("msg:send", (payload, cb) => {
    const roomId = socket.data.roomId;
    const room = rooms.get(roomId);
    if (!room) return cb?.({ ok: false, error: "NOT_IN_ROOM" });
    if (!socket.data.user) return cb?.({ ok: false, error: "USER_NOT_INIT" });

    const text = String(payload?.text || "").trim().slice(0, 800);
    if (!text) return cb?.({ ok: false, error: "EMPTY" });

    const messageId =
      Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

    const msg = {
      id: messageId,
      from: socket.data.user.name,
      avatar: socket.data.user.avatar,
      text,
      ts: Date.now(),
      readBy: new Set([socket.id]), // gönderen okumuş sayılır
    };

    room.messages.push(msg);
    // çok büyümesin
    if (room.messages.length > 500) room.messages.splice(0, room.messages.length - 500);

    io.to(roomId).emit("msg:new", {
      id: msg.id,
      from: msg.from,
      avatar: msg.avatar,
      text: msg.text,
      ts: msg.ts,
      readBy: Array.from(msg.readBy),
    });

    cb?.({ ok: true, id: msg.id });
  });

  // Typing göstergesi
  socket.on("typing", (payload) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const isTyping = !!payload?.isTyping;

    // Kendisine değil diğerlerine
    socket.to(roomId).emit("typing", {
      socketId: socket.id,
      name: socket.data.user?.name || "Biri",
      isTyping,
    });
  });

  // Okundu bilgisi
  socket.on("msg:read", (payload) => {
    const roomId = socket.data.roomId;
    const room = rooms.get(roomId);
    if (!room) return;

    const messageId = String(payload?.messageId || "");
    const msg = room.messages.find((m) => m.id === messageId);
    if (!msg) return;

    msg.readBy.add(socket.id);

    io.to(roomId).emit("msg:readUpdate", {
      messageId,
      readBy: Array.from(msg.readBy),
    });
  });

  // Odadan çık
  socket.on("room:leave", (_payload, cb) => {
    const roomId = socket.data.roomId;
    if (!roomId) return cb?.({ ok: true });

    const room = rooms.get(roomId);
    socket.leave(roomId);
    socket.data.roomId = null;

    if (room) {
      room.users.delete(socket.id);
      if (room.users.size === 0) rooms.delete(roomId);
      else emitRoomUsers(roomId);
    }

    cb?.({ ok: true });
    emitLobbyStats();
  });

  // Bağlantı kesilince temizle
  socket.on("disconnect", () => {
    totalOnline--;
    const roomId = socket.data.roomId;
    const room = rooms.get(roomId);

    if (room) {
      room.users.delete(socket.id);
      if (room.users.size === 0) rooms.delete(roomId);
      else emitRoomUsers(roomId);
    }

    emitLobbyStats();
  });
});

server.listen(PORT, () => {
  console.log(`Andrios running: http://localhost:${PORT}`);
});