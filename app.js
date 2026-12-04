const $ = (id) => document.getElementById(id);
const STORAGE_KEY = "golf-shot-ai-shots-v1";
let stream = null;
let recorder = null;
let chunks = [];
let sessionStarted = false;
let sessionDate = null;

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
      <div class="shot-data">キャリー ${s.carry || "—"} yd　/　初速 ${s.speed || "—"} m/s　/　打ち出し角 ${s.angle || "—"}°${s.note ? "<br>"+escapeHTML(s.note) : ""}</div>
    </article>`).join("");
}
function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

$("sessionButton").addEventListener("click", () => {
  if (!sessionStarted) {
    sessionStarted = true;
    sessionDate = new Date().toISOString().slice(0,10) + "-" + Date.now();
    $("sessionStatus").textContent = "練習中 · " + new Date().toLocaleString("ja-JP");
    $("sessionButton").textContent = "練習を終了";
  } else {
    sessionStarted = false;
    $("sessionStatus").textContent = "セッション終了 · 記録は端末に保存されています";
    $("sessionButton").textContent = "新しい練習を開始";
    sessionDate = null;
  }
  updateView();
});

$("cameraButton").addEventListener("click", async () => {
  if (stream) {
    stream.getTracks().forEach(t => t.stop());
    stream = null;
    $("camera").srcObject = null;
    $("camera").style.display = "none";
    $("cameraPlaceholder").style.display = "flex";
    $("cameraStatus").textContent = "未接続";
    $("cameraButton").textContent = "カメラを起動";
    $("recordButton").disabled = true;
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60, max: 60 } }
    });
    $("camera").srcObject = stream;
    $("camera").style.display = "block";
    $("cameraPlaceholder").style.display = "none";
    $("cameraStatus").textContent = "接続中";
    $("cameraButton").textContent = "カメラを停止";
    $("recordButton").disabled = !window.MediaRecorder;
  } catch (e) {
    alert("カメラを起動できませんでした。HTTPSで開いているか、ブラウザのカメラ・マイク許可を確認してください。\n" + e.message);
  }
});

$("recordButton").addEventListener("click", () => {
  if (!stream) return;
  if (recorder && recorder.state === "recording") {
    recorder.stop();
    $("recordButton").textContent = "動画を録画";
    return;
  }
  chunks = [];
  const mime = ["video/mp4","video/webm;codecs=vp9","video/webm"].find(t => MediaRecorder.isTypeSupported(t));
  recorder = new MediaRecorder(stream, mime ? { mimeType:mime } : undefined);
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = () => {
    const blob = new Blob(chunks, {type: recorder.mimeType || "video/webm"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `GolfShot-${Date.now()}.${blob.type.includes("mp4")?"mp4":"webm"}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };
  recorder.start();
  $("recordButton").textContent = "録画を停止";
});

$("shotForm").addEventListener("submit", e => {
  e.preventDefault();
  if (!sessionStarted) {
    alert("先に「練習を開始」を押してください。");
    return;
  }
  const shot = {
    id: crypto.randomUUID(),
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
  URL.revokeObjectURL(url);
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(()=>{}));
}
updateView();
