const $ = (id) => document.getElementById(id);
const STORAGE_KEY = "golf-shot-ai-shots-v1";
let stream = null;
let recorder = null;
let chunks = [];
let sessionStarted = false;
let sessionDate = null;
let recordingStartedAt = 0;
let recordingTimer = null;
let latestClipUrl = null;

function loadShots() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); }
  catch { return []; }
}
function saveShots(shots) { localStorage.setItem(STORAGE_KEY, JSON.stringify(shots)); }
function currentShots() {
  return loadShots().filter(s => !sessionDate || s.sessionDate === sessionDate);
}
function updateView() {
  const shots = currentShots();
  $("shotCount").textContent = shots.length;
  const values = shots.map(s => Number(s.carry)).filter(v => Number.isFinite(v) && v > 0);
  $("avgCarry").textContent = values.length ? (values.reduce((a,b)=>a+b,0)/values.length).toFixed(1) : "—";
  $("maxCarry").textContent = values.length ? Math.max(...values).toFixed(1) : "—";
  const list = $("shotList");
  if (!shots.length) {
    list.innerHTML = '<p class="empty">まだショットがありません</p>';
    return;
  }
  list.innerHTML = shots.slice().reverse().map((s,i) => `
    <article class="shot">
      <div class="shot-top"><span>${escapeHTML(s.club)} · ${shots.length-i}球目</span><span>${new Date(s.createdAt).toLocaleTimeString("ja-JP",{hour:"2-digit",minute:"2-digit"})}</span></div>
      <div class="shot-data">キャリー ${escapeHTML(s.carry || "—")} yd　/　初速 ${escapeHTML(s.speed || "—")} m/s　/　打ち出し角 ${escapeHTML(s.angle || "—")}°${s.note ? "<br>"+escapeHTML(s.note) : ""}</div>
    </article>`).join("");
}
function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function setCameraState(connected) {
  $("camera").style.display = connected ? "block" : "none";
  $("cameraPlaceholder").style.display = connected ? "none" : "flex";
  $("cameraStatus").textContent = connected ? "接続中" : "未接続";
  $("cameraButton").textContent = connected ? "カメラを停止" : "カメラを起動";
  $("recordButton").disabled = !connected || !window.MediaRecorder || !sessionStarted;
}
async function startCamera() {
  if (stream) return true;
  if (!navigator.mediaDevices?.getUserMedia) {
    alert("このブラウザではカメラを利用できません。GitHub PagesのHTTPSアドレスで開いてください。");
    return false;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 60 }
      }
    });
    $("camera").srcObject = stream;
    await $("camera").play().catch(() => {});
    const track = stream.getVideoTracks()[0];
    const settings = track?.getSettings?.() || {};
    $("cameraDetail").textContent = settings.width && settings.height
      ? `背面カメラ · ${settings.width}×${settings.height}${settings.frameRate ? ` · ${Math.round(settings.frameRate)}fps` : ""}`
      : "背面カメラ · 横向き設置がおすすめ";
    setCameraState(true);
    return true;
  } catch (e) {
    stream = null;
    alert("カメラを起動できませんでした。ブラウザのカメラ許可を確認してください。\n" + e.message);
    return false;
  }
}
function stopCamera() {
  if (recorder?.state === "recording") {
    alert("先に録画を停止してください。");
    return;
  }
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  $("camera").srcObject = null;
  setCameraState(false);
  $("cameraDetail").textContent = "背面カメラ・横向き設置がおすすめ";
}
function formatDuration(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2,"0")}:${String(seconds % 60).padStart(2,"0")}`;
}
function setPracticeScreen(active) {
  // CSSの読み込み状態に左右されず、練習中はカメラ専用表示にする
  ["shotEntryPanel", "statsPanel", "historyPanel", "appFooter"].forEach(id => {
    const el = $(id);
    if (el) el.hidden = active;
  });
  document.body.classList.toggle("camera-mode", active);
}
function finishRecording() {
  clearInterval(recordingTimer);
  recordingTimer = null;
  $("recordingBadge").hidden = true;
  $("recordingTime").textContent = "00:00";
  $("recordButton").textContent = "● 録画開始";
  $("recordButton").classList.remove("is-recording");
}

$("sessionButton").addEventListener("click", async () => {
  if (!sessionStarted) {
    sessionStarted = true;
    setPracticeScreen(true);
    sessionDate = new Date().toISOString().slice(0,10) + "-" + Date.now();
    $("sessionStatus").textContent = "練習中 · " + new Date().toLocaleString("ja-JP");
    $("sessionButton").textContent = "練習を終了";
    setCameraState(!!stream);
    // カメラ専用画面に切り替えてから撮影エリアを画面上部へ表示
    requestAnimationFrame(() => $("cameraPanel").scrollIntoView({behavior:"smooth", block:"start"}));
    await startCamera();
    $("recordButton").disabled = !stream || !window.MediaRecorder;
  } else {
    if (recorder?.state === "recording") recorder.stop();
    sessionStarted = false;
    setPracticeScreen(false);
    $("sessionStatus").textContent = "セッション終了 · 記録は端末に保存されています";
    $("sessionButton").textContent = "新しい練習を開始";
    $("recordButton").disabled = true;
    sessionDate = null;
  }
  updateView();
});

$("cameraButton").addEventListener("click", async () => {
  if (stream) stopCamera();
  else {
    const ok = await startCamera();
    if (ok) $("recordButton").disabled = !sessionStarted || !window.MediaRecorder;
  }
});

$("recordButton").addEventListener("click", () => {
  if (!stream || !sessionStarted) return;
  if (recorder?.state === "recording") {
    recorder.stop();
    return;
  }
  if (!window.MediaRecorder) {
    alert("このブラウザは動画録画に対応していません。");
    return;
  }
  chunks = [];
  const mime = ["video/mp4;codecs=h264","video/mp4","video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm"].find(t => MediaRecorder.isTypeSupported?.(t));
  try {
    recorder = new MediaRecorder(stream, mime ? {mimeType:mime} : undefined);
  } catch (e) {
    alert("動画録画を開始できませんでした。このブラウザの録画形式に対応していない可能性があります。\n" + e.message);
    return;
  }
  recorder.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
  recorder.onerror = () => alert("録画中にエラーが発生しました。もう一度お試しください。");
  recorder.onstop = () => {
    finishRecording();
    if (!chunks.length) {
      alert("動画データがありませんでした。もう一度録画してください。");
      return;
    }
    const type = recorder.mimeType || chunks[0].type || "video/mp4";
    const blob = new Blob(chunks, {type});
    if (latestClipUrl) URL.revokeObjectURL(latestClipUrl);
    latestClipUrl = URL.createObjectURL(blob);
    const ext = type.includes("mp4") ? "mp4" : "webm";
    $("downloadClip").href = latestClipUrl;
    $("downloadClip").download = `GolfShot-${new Date().toISOString().replace(/[:.]/g,"-")}.${ext}`;
    $("clipMessage").textContent = `撮影完了 · ${(blob.size / 1024 / 1024).toFixed(1)} MB · 「動画を保存」を押してください`;
    $("clipResult").hidden = false;
    $("clipResult").scrollIntoView({behavior:"smooth", block:"nearest"});
  };
  recorder.start(1000);
  recordingStartedAt = Date.now();
  $("recordingBadge").hidden = false;
  $("recordButton").textContent = "■ 録画停止";
  $("recordButton").classList.add("is-recording");
  $("clipResult").hidden = true;
  $("recordingTime").textContent = "00:00";
  recordingTimer = setInterval(() => {
    $("recordingTime").textContent = formatDuration(Date.now() - recordingStartedAt);
  }, 500);
});

$("shotForm").addEventListener("submit", e => {
  e.preventDefault();
  if (!sessionStarted) {
    alert("先に「練習を開始」を押してください。");
    return;
  }
  const shot = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    sessionDate,
    createdAt: new Date().toISOString(),
    club: $("club").value,
    carry: $("carry").value,
    speed: $("speed").value,
    angle: $("angle").value,
    note: $("note").value.trim()
  };
  const shots = loadShots();
  shots.push(shot);
  saveShots(shots);
  $("carry").value = $("speed").value = $("angle").value = $("note").value = "";
  updateView();
});

$("exportButton").addEventListener("click", () => {
  const rows = [["日時","クラブ","キャリーyd","初速m/s","打ち出し角","メモ"],
    ...loadShots().map(s => [s.createdAt,s.club,s.carry,s.speed,s.angle,s.note])];
  const csv = "\uFEFF" + rows.map(row => row.map(v => `"${String(v ?? "").replace(/"/g,'""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  const a = document.createElement("a"); a.href=url; a.download="golf-shot-history.csv"; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(()=>{}));
}
updateView();
