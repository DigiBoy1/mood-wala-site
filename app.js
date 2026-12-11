// app.js
const BACKEND_URL = "https://tempo-wala.onrender.com";

const BACKGROUND_VIDEOS = [
  "bg1.webm",
  "bg2.webm",
  "bg3.webm",
  "bg4.webm",
  "bg5.webm",
  "bg6.webm",
  "bg7.webm",
];
var availableBackgrounds = [...BACKGROUND_VIDEOS];
var currentPlayingVideoId = null;

function changeBackgroundRandomly() {
  if (availableBackgrounds.length === 0) {
    availableBackgrounds = [...BACKGROUND_VIDEOS];
  }
  var randomIndex = Math.floor(Math.random() * availableBackgrounds.length);
  var nextBg = availableBackgrounds.splice(randomIndex, 1)[0];

  var videoEl = document.querySelector(".bg-video");
  if (videoEl) {
    videoEl.src = nextBg;
    var playPromise = videoEl.play();
    if (playPromise !== undefined) {
      playPromise.catch(function (e) {
        console.log("Video autoplay blocked:", e);
      });
    }
  }
}

var socket = io(BACKEND_URL, { transports: ["websocket"] });
var player = null;
var pendingSync = null;
var isAdmin = false;
var activePlaylistKey = null;
var trackDuration = 0;
var trackElapsedAtSync = 0;
var syncReceivedAt = Date.now();

// --- Network Latency Optimization ---
var networkLatency = 0;
function measureLatency() {
  socket.emit("pingTime", Date.now());
}
socket.on("pongTime", function (data) {
  var now = Date.now();
  networkLatency = (now - data.clientTime) / 2;
  // Schedule next ping in 30s
  setTimeout(measureLatency, 30000);
});
// Start measuring on connect
socket.on("connect", function () {
  measureLatency();
  if (pendingInviteRoomCode) {
    socket.emit("joinRoom", pendingInviteRoomCode);
  }
});

// --- Clock + date ---
function updateClock() {
  var now = new Date();
  document.getElementById("clock").textContent = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  document.getElementById("dateLine").textContent = now.toLocaleDateString([], {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}
setInterval(updateClock, 1000);
updateClock();

// --- Live user count ---
socket.on("userCount", function (count) {
  document.getElementById("userCount").textContent = count;
});

// --- Admin online/offline badge + request box visibility ---
socket.on("adminStatus", function (data) {
  document.getElementById("adminLiveBadge").hidden = !data.online;
  document.getElementById("requestBox").hidden = !data.online;
});

// --- Room Logic & Invite Link Handling ---
var currentRoomCode = "main";
var hasEnteredRadio = false;
var pendingInviteRoomCode = extractRoomCodeFromUrl();

function extractRoomCodeFromUrl() {
  try {
    var params = new URLSearchParams(window.location.search);
    var raw = params.get("room");
    return normalizeRoomCode(raw);
  } catch (e) {
    return null;
  }
}

function normalizeRoomCode(raw) {
  if (!raw) return null;
  var text = String(raw).trim();
  if (!text) return null;
  // Support pasting a full invite URL into the manual join input
  if (text.indexOf("room=") !== -1) {
    try {
      var parsed = new URL(text, window.location.origin);
      var fromUrl = parsed.searchParams.get("room");
      if (fromUrl) text = fromUrl.trim();
    } catch (e) {}
  }
  text = text.replace(/^#/, "").trim();
  return text || null;
}

function clearInviteQueryParam() {
  pendingInviteRoomCode = null;
  try {
    if (window.location.search && window.history && window.history.replaceState) {
      var url = new URL(window.location.href);
      if (url.searchParams.has("room")) {
        url.searchParams.delete("room");
        var cleanUrl = url.pathname + (url.search ? url.search : "") + (url.hash ? url.hash : "");
        window.history.replaceState({}, "", cleanUrl);
      }
    }
  } catch (e) {}
}

function updateInviteEntryUI(message, isError) {
  var noticeEl = document.getElementById("inviteNotice");
  var labelEl = document.querySelector("#joinBtn .label");
  if (pendingInviteRoomCode && !hasEnteredRadio) {
    if (noticeEl) {
      noticeEl.textContent = message || "🎧 Room #" + pendingInviteRoomCode + " Invite • Tap glass to join";
      noticeEl.classList.toggle("is-error", !!isError);
      noticeEl.hidden = false;
    }
    if (labelEl) {
      labelEl.textContent = "Join Room #" + pendingInviteRoomCode;
    }
  } else {
    if (noticeEl) {
      if (isError && message && !hasEnteredRadio) {
        noticeEl.textContent = message;
        noticeEl.classList.add("is-error");
        noticeEl.hidden = false;
      } else {
        noticeEl.hidden = true;
        noticeEl.classList.remove("is-error");
      }
    }
    if (labelEl) {
      labelEl.textContent = "Tap to join us";
    }
  }
}

// Initialize invite state immediately if opened via ?room=XXXX
if (pendingInviteRoomCode) {
  updateInviteEntryUI("🎧 Room #" + pendingInviteRoomCode + " Invite • Connecting...", false);
  if (socket.connected) {
    socket.emit("joinRoom", pendingInviteRoomCode);
  }
}

function getRoomInviteUrl(code) {
  return window.location.origin + window.location.pathname + "?room=" + encodeURIComponent(code);
}

function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return new Promise(function (resolve, reject) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      if (ok) resolve();
      else reject(new Error("Copy failed"));
    } catch (err) {
      reject(err);
    }
  });
}

function flashButtonText(btn, tempText) {
  if (!btn) return;
  if (!btn.dataset.origText) {
    btn.dataset.origText = btn.textContent;
  }
  btn.textContent = tempText;
  clearTimeout(btn._flashTimer);
  btn._flashTimer = setTimeout(function () {
    btn.textContent = btn.dataset.origText;
  }, 2000);
}

document.getElementById("createRoomBtn").addEventListener("click", function () {
  socket.emit("createRoom");
});

function submitManualJoin() {
  var input = document.getElementById("joinRoomInput");
  var code = normalizeRoomCode(input ? input.value : "");
  if (code) {
    socket.emit("joinRoom", code);
  }
}

document.getElementById("joinRoomBtn").addEventListener("click", submitManualJoin);
document.getElementById("joinRoomInput").addEventListener("keydown", function (e) {
  if (e.key === "Enter") submitManualJoin();
});

document.getElementById("leaveRoomBtn").addEventListener("click", function () {
  clearInviteQueryParam();
  updateInviteEntryUI("", false);
  socket.emit("leaveRoom");
});

document.getElementById("copyRoomBtn").addEventListener("click", function () {
  var btn = this;
  if (currentRoomCode && currentRoomCode !== "main") {
    copyTextToClipboard(currentRoomCode).then(function () {
      flashButtonText(btn, "Code Copied!");
    });
  }
});

document.getElementById("copyLinkBtn").addEventListener("click", function () {
  var btn = this;
  if (currentRoomCode && currentRoomCode !== "main") {
    copyTextToClipboard(getRoomInviteUrl(currentRoomCode)).then(function () {
      flashButtonText(btn, "Link Copied!");
    });
  }
});

document.getElementById("roomInviteLinkBox").addEventListener("click", function () {
  if (currentRoomCode && currentRoomCode !== "main") {
    var linkBtn = document.getElementById("copyLinkBtn");
    copyTextToClipboard(getRoomInviteUrl(currentRoomCode)).then(function () {
      flashButtonText(linkBtn, "Link Copied!");
    });
  }
});

document.getElementById("shareRoomBtn").addEventListener("click", function () {
  var btn = this;
  if (!currentRoomCode || currentRoomCode === "main") return;
  var inviteUrl = getRoomInviteUrl(currentRoomCode);
  var shareMessage = "Listen together with me on Mood Wala! Tap to join Room #" + currentRoomCode + ":";

  if (navigator.share) {
    navigator
      .share({
        title: "Join my Mood Wala Room 🎧",
        text: shareMessage,
        url: inviteUrl,
      })
      .then(function () {
        flashButtonText(btn, "Shared!");
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") return;
        copyTextToClipboard(inviteUrl).then(function () {
          flashButtonText(btn, "Link Copied!");
        });
      });
  } else {
    copyTextToClipboard(inviteUrl).then(function () {
      flashButtonText(btn, "Link Copied!");
    });
  }
});

socket.on("roomCreated", function (code) {
  clearInviteQueryParam();
  updateInviteEntryUI("", false);
  currentRoomCode = code;
  showRoomJoinedUI(code);
});

socket.on("roomJoined", function (code) {
  currentRoomCode = code;
  if (code === "main") {
    showRoomNotJoinedUI();
    if (!pendingInviteRoomCode) {
      updateInviteEntryUI("", false);
    }
  } else {
    if (pendingInviteRoomCode && code !== pendingInviteRoomCode) {
      clearInviteQueryParam();
      updateInviteEntryUI("", false);
    }
    showRoomJoinedUI(code);
    if (pendingInviteRoomCode && code === pendingInviteRoomCode && !hasEnteredRadio) {
      updateInviteEntryUI("🎧 Room #" + code + " Ready • Tap glass to enter & listen", false);
    }
  }
  document.getElementById("roomErrorMsg").hidden = true;
});

socket.on("roomError", function (msg) {
  var err = document.getElementById("roomErrorMsg");
  err.textContent = msg;
  err.hidden = false;
  if (pendingInviteRoomCode) {
    var failedCode = pendingInviteRoomCode;
    clearInviteQueryParam();
    updateInviteEntryUI("⚠️ Room #" + failedCode + " not found or ended — tap to join Main Radio", true);
  }
});

socket.on("roomDestroyed", function (msg) {
  clearInviteQueryParam();
  updateInviteEntryUI("", false);
  alert(msg);
  socket.emit("leaveRoom");
});

function showRoomJoinedUI(code) {
  document.getElementById("roomNotJoined").hidden = true;
  document.getElementById("roomJoined").hidden = false;
  document.getElementById("currentRoomCodeLabel").textContent = code;
  var linkTextEl = document.getElementById("roomInviteLinkText");
  if (linkTextEl) {
    linkTextEl.textContent = getRoomInviteUrl(code);
  }
}

function showRoomNotJoinedUI() {
  document.getElementById("roomNotJoined").hidden = false;
  document.getElementById("roomJoined").hidden = true;
}

socket.on("upNext", function (data) {
  var banner = document.getElementById("upNextBanner");
  banner.textContent = "🎵 Coming up: " + data.title;
  banner.hidden = false;
  setTimeout(
    function () {
      banner.hidden = true;
    },
    (data.seconds || 10) * 1000,
  );
});

// --- Sync events (which song is playing right now) ---
socket.on("sync", function (data) {
  // Apply latency compensation to elapsed time
  data.elapsed += networkLatency / 1000;

  updateNowPlaying(data);
  if (!hasEnteredRadio || !player || typeof player.loadVideoById !== "function") {
    pendingSync = data;
    return;
  }
  applySync(data);
});

function applySync(data) {
  player.loadVideoById({ videoId: data.videoId, startSeconds: data.elapsed });
}

var lastSyncCorrection = 0;

// Continuous drift-correction
socket.on("resync", function (data) {
  if (!player || typeof player.getCurrentTime !== "function") return;
  try {
    var current = player.getVideoData();
    if (!current || current.video_id !== data.videoId) return; // different song, ignore

    // Apply latency compensation
    var adjustedElapsed = data.elapsed + networkLatency / 1000;

    trackElapsedAtSync = adjustedElapsed;
    syncReceivedAt = Date.now();

    // Only attempt to correct drift every 5 seconds
    var now = Date.now();
    if (now - lastSyncCorrection < 3000) return;

    var myTime = player.getCurrentTime();
    var drift = Math.abs(myTime - adjustedElapsed);

    // Tight drift threshold (0.3s) for near-zero latency
    if (drift > 0.3) {
      player.seekTo(adjustedElapsed, true);
      lastSyncCorrection = now;
    }
  } catch (e) {
    // player not ready yet — safe to ignore
  }
});

function splitTitle(rawTitle) {
  if (!rawTitle) return { song: "—", artist: "—" };
  var parts = rawTitle.split(/\s-\s|\s\|\s/);
  if (parts.length >= 2) {
    return { song: parts[0].trim(), artist: parts.slice(1).join(" - ").trim() };
  }
  return { song: rawTitle.trim(), artist: "Nitinsinghverse Radio" };
}

function updateNowPlaying(data) {
  var split = splitTitle(data.title);
  var titleEl = document.getElementById("songTitle");
  var artistEl = document.getElementById("songArtist");
  var artEl = document.getElementById("albumArt");
  var upNextEl = document.getElementById("upNextLine");

  if (data.videoId && data.videoId !== currentPlayingVideoId) {
    currentPlayingVideoId = data.videoId;
    changeBackgroundRandomly();
  }

  if (titleEl) titleEl.textContent = split.song;
  if (artistEl) artistEl.textContent = split.artist;
  if (artEl && data.videoId) {
    artEl.src = "https://img.youtube.com/vi/" + data.videoId + "/hqdefault.jpg";
  }
  if (upNextEl) {
    upNextEl.textContent = data.upNextTitle
      ? "Up next: " + splitTitle(data.upNextTitle).song
      : "";
  }
  if (data.title) {
    document.title = data.title + " — Nitinsinghverse";
  }

  if (typeof data.roomListeners !== "undefined") {
    var ruCount = document.getElementById("roomUserCount");
    if (ruCount) ruCount.textContent = data.roomListeners;
  }

  trackDuration = data.duration || 0;
  trackElapsedAtSync = data.elapsed || 0;
  syncReceivedAt = Date.now();
}

function getEstimatedElapsed() {
  return trackElapsedAtSync + (Date.now() - syncReceivedAt) / 1000;
}

function formatTime(s) {
  s = Math.max(0, Math.floor(s));
  var m = Math.floor(s / 60);
  var sec = s % 60;
  return m + ":" + (sec < 10 ? "0" : "") + sec;
}

function updateProgressBar() {
  var fill = document.getElementById("progressFill");
  var timeText = document.getElementById("progressTime");
  if (!fill || !trackDuration) return;
  var elapsed = Math.min(getEstimatedElapsed(), trackDuration);
  var pct = (elapsed / trackDuration) * 100;
  fill.style.width = pct + "%";
  if (timeText)
    timeText.textContent =
      formatTime(elapsed) + " / " + formatTime(trackDuration);
}
setInterval(updateProgressBar, 1000);

// Admin can click/tap anywhere on the timeline to jump there — synced for everyone
var progressTrack = document.getElementById("progressTrack");
progressTrack.addEventListener("click", function (e) {
  if (!isAdmin || !trackDuration) return;
  var rect = progressTrack.getBoundingClientRect();
  var pct = (e.clientX - rect.left) / rect.width;
  pct = Math.min(Math.max(pct, 0), 1);
  var seekSeconds = Math.floor(pct * trackDuration);
  socket.emit("adminSeek", seekSeconds);
});

// --- YouTube IFrame API setup ---
window.onYouTubeIframeAPIReady = function () {
  player = new YT.Player("player", {
    height: "250",
    width: "250",
    videoId: "",
    playerVars: { autoplay: 0, controls: 0 },
    events: {
      onReady: function () {
        if (hasEnteredRadio && pendingSync) {
          var synced = Object.assign({}, pendingSync, {
            elapsed: getEstimatedElapsed(),
          });
          applySync(synced);
          if (typeof player.unMute === "function") player.unMute();
          if (typeof player.playVideo === "function") player.playVideo();
          pendingSync = null;
        }
        var slider = document.getElementById("volumeSlider");
        if (slider) player.setVolume(parseInt(slider.value, 10));
      },
      onError: function (event) {
        console.error("YouTube Player Error:", event.data);
        if ([2, 5, 100, 101, 150].includes(event.data)) {
          if (currentVideo && currentVideo.id) {
            socket.emit("reportPlaybackError", {
              videoId: currentVideo.id,
              errorCode: event.data,
            });
          }
        }
      },
    },
  });
};

document.getElementById("volumeSlider").addEventListener("input", function (e) {
  if (player && typeof player.setVolume === "function") {
    player.setVolume(parseInt(e.target.value, 10));
  }
});

document.getElementById("joinBtn").addEventListener("click", function () {
  hasEnteredRadio = true;
  var noticeEl = document.getElementById("inviteNotice");
  if (noticeEl) noticeEl.hidden = true;

  if (player && typeof player.loadVideoById === "function" && pendingSync) {
    var synced = Object.assign({}, pendingSync, {
      elapsed: getEstimatedElapsed(),
    });
    applySync(synced);
    if (typeof player.unMute === "function") player.unMute();
    if (typeof player.playVideo === "function") player.playVideo();
    pendingSync = null;
  } else if (player && typeof player.playVideo === "function") {
    if (typeof player.unMute === "function") player.unMute();
    player.playVideo();
  }

  setTimeout(function () {
    document.getElementById("entryControls").classList.add("hidden");
    document.getElementById("entryCenterStack").classList.add("radio-active");
    document.getElementById("dock").hidden = false;
    var seoSection = document.getElementById("seoSection");
    if (seoSection) {
      seoSection.classList.add("hidden");
    }
  }, 1200);
});

// =====================================================
// ADMIN LOGIN
// =====================================================
var brandLogo = document.getElementById("brandLogo");
var adminModal = document.getElementById("adminModal");
var adminPasswordInput = document.getElementById("adminPasswordInput");
var adminError = document.getElementById("adminError");

brandLogo.addEventListener("click", function () {
  if (isAdmin) return; // already admin, nothing to do
  adminModal.hidden = false;
  adminError.hidden = true;
  adminPasswordInput.value = "";
  adminPasswordInput.focus();
});

document
  .getElementById("adminCancelBtn")
  .addEventListener("click", function () {
    adminModal.hidden = true;
  });

adminModal.addEventListener("click", function (e) {
  if (e.target === adminModal) {
    adminModal.hidden = true;
  }
});

document
  .getElementById("adminSubmitBtn")
  .addEventListener("click", submitAdminLogin);
adminPasswordInput.addEventListener("keydown", function (e) {
  if (e.key === "Enter") submitAdminLogin();
});

function submitAdminLogin() {
  socket.emit("adminLogin", adminPasswordInput.value);
}

socket.on("adminLoginResult", function (res) {
  if (!res.success) {
    adminError.hidden = false;
    return;
  }
  isAdmin = true;
  adminModal.hidden = true;
  document.getElementById("adminPanel").hidden = false;
  document.getElementById("adminTransport").hidden = false;
  document.getElementById("searchWidget").hidden = false;
  document.getElementById("progressTrack").classList.add("admin-mode");
  activePlaylistKey = res.currentPlaylistKey;
  renderPlaylistButtons(res.playlists);
  renderRequests(res.requests);
  updateSearchCountLabel(res.searchCount);
});

socket.on("adminDemoted", function () {
  isAdmin = false;
  document.getElementById("adminPanel").hidden = true;
  document.getElementById("adminTransport").hidden = true;
  document.getElementById("searchWidget").hidden = true;
  document.getElementById("songListPanel").hidden = true;
  document.getElementById("progressTrack").classList.remove("admin-mode");
});

function renderPlaylistButtons(playlists) {
  var container = document.getElementById("playlistButtons");
  container.innerHTML = "";
  playlists.forEach(function (p) {
    var btn = document.createElement("button");
    btn.textContent = p.name;
    if (p.key === activePlaylistKey) btn.classList.add("active");
    btn.addEventListener("click", function () {
      Array.from(container.children).forEach(function (b) {
        b.classList.remove("active");
      });
      btn.classList.add("active");
      socket.emit("adminSwitchPlaylist", p.key); // asks server for this playlist's song list
    });
    container.appendChild(btn);
  });
}

socket.on("playlistSongs", function (data) {
  var panel = document.getElementById("songListPanel");
  var list = document.getElementById("songListItems");
  list.innerHTML = "";
  data.songs.forEach(function (s) {
    var item = document.createElement("div");
    item.className = "song-list-item";
    item.textContent = splitTitle(s.title).song;
    item.addEventListener("click", function () {
      socket.emit("adminPlaySong", { key: data.key, index: s.index });
    });
    list.appendChild(item);
  });
  panel.hidden = false;
});

document.getElementById("prevBtn").addEventListener("click", function () {
  socket.emit("adminPrev");
});
document.getElementById("nextBtn").addEventListener("click", function () {
  socket.emit("adminNext");
});

var searchDebounceTimer = null;
document
  .getElementById("searchInput")
  .addEventListener("keydown", function (e) {
    if (e.key === "Enter") runSearch();
  });
document.getElementById("searchInput").addEventListener("input", function () {
  clearTimeout(searchDebounceTimer);
  var value = this.value.trim();
  if (value.length < 2) return; // wait for at least 2 characters
  searchDebounceTimer = setTimeout(runSearch, 500); // waits 0.5s after you stop typing
});

function runSearch() {
  var input = document.getElementById("searchInput");
  if (!input.value.trim()) return;
  socket.emit("adminSearch", input.value.trim());
}

socket.on("searchResults", function (data) {
  var container = document.getElementById("searchResults");
  container.innerHTML = "";
  data.results.forEach(function (r) {
    var item = document.createElement("div");
    item.className = "search-result-item";
    item.innerHTML =
      '<img src="' + r.thumbnail + '"><span>' + escapeHtml(r.title) + "</span>";
    item.addEventListener("click", function () {
      socket.emit("adminPlaySearchResult", r.videoId);
      container.innerHTML = "";
      document.getElementById("searchInput").value = "";
    });
    container.appendChild(item);
  });
  updateSearchCountLabel(data.searchCount);
});

function updateSearchCountLabel(count) {
  var label = document.getElementById("searchCountLabel");
  if (label && typeof count === "number") {
    label.textContent = "(" + count + " searches today)";
  }
}

document.getElementById("linkPlayBtn").addEventListener("click", function () {
  var input = document.getElementById("linkInput");
  var timeInput = document.getElementById("startTimeInput");
  if (!input.value.trim()) return;
  var startText = timeInput ? timeInput.value.trim() : "";
  var startSeconds = parseTimeToSeconds(startText);
  socket.emit("adminPlayLink", {
    url: input.value.trim(),
    startSeconds: startSeconds,
  });
  input.value = "";
  if (timeInput) timeInput.value = "";
});

function parseTimeToSeconds(text) {
  if (!text) return 0;
  if (text.indexOf(":") !== -1) {
    var parts = text.split(":");
    var mins = parseInt(parts[0], 10) || 0;
    var secs = parseInt(parts[1], 10) || 0;
    return mins * 60 + secs;
  }
  return parseInt(text, 10) || 0;
}

function renderRequests(requests) {
  var list = document.getElementById("requestList");
  list.innerHTML = "";
  requests.slice().reverse().forEach(addRequestToList);
  document.getElementById("requestCount").textContent = requests.length
    ? "(" + requests.length + ")"
    : "";
}

function deleteRequest(id) {
  socket.emit("adminDeleteRequest", id);
  var el = document.getElementById("req-" + id);
  if (el) el.remove();
}
window.deleteRequest = deleteRequest;

function addRequestToList(entry) {
  var list = document.getElementById("requestList");
  var item = document.createElement("div");
  item.className = "request-item";
  item.id = "req-" + entry.id;
  item.style.display = "flex";
  item.style.justifyContent = "space-between";
  item.style.alignItems = "center";
  item.style.padding = "6px 0";
  item.style.borderBottom = "1px solid rgba(255,255,255,0.05)";

  item.innerHTML =
    '<div style="flex-grow:1; word-break:break-word; margin-right:10px;">🎶 ' +
    escapeHtml(entry.text) +
    "</div>" +
    '<div style="display:flex; align-items:center; gap:10px; min-width:max-content;">' +
    '<span class="req-time" style="opacity:0.6; font-size:11px;">' +
    entry.time +
    "</span>" +
    '<button onclick="deleteRequest(' +
    entry.id +
    ')" style="background:transparent; border:none; color:#ff4444; cursor:pointer; font-size:14px; padding:4px;" title="Delete Message">✖</button>' +
    "</div>";

  list.insertBefore(item, list.firstChild);
}

function escapeHtml(str) {
  var div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

socket.on("newRequest", function (entry) {
  addRequestToList(entry);
});

document
  .getElementById("requestSendBtn")
  .addEventListener("click", sendRequest);
document
  .getElementById("requestInput")
  .addEventListener("keydown", function (e) {
    if (e.key === "Enter") sendRequest();
  });

function sendRequest() {
  var input = document.getElementById("requestInput");
  if (!input.value.trim()) return;
  socket.emit("songRequest", input.value.trim());
  input.value = "";
}
