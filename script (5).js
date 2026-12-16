// ===== 1) Firebase 설정 (Realtime Database) =====
// 값을 본인 프로젝트 값으로 바꾸면 서버 시간(ServerValue.TIMESTAMP)으로 저장됩니다.
// 바꾸지 않으면 이 브라우저의 localStorage에 저장되고, 시간은 기기 시간을 사용합니다.
const FIREBASE_CONFIG = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT-default-rtdb.firebaseio.com",
  projectId: "YOUR_PROJECT",
  appId: "YOUR_APP_ID"
};

const useFirebase = FIREBASE_CONFIG.apiKey !== "YOUR_API_KEY";
const $ = (id) => document.getElementById(id);

let entries = [];   // { id, name, ms, ts }  (ms = 기록, ts = 저장 시각)
let best = null;    // { name, ms, ts }      (가장 빠른 기록)
let recordsRef = null, bestRef = null, ServerValue = null;

// ===== 2) 유틸 =====
// "1:23.45", "83.45", "1:02:03.5" → 밀리초(10ms 단위로 반올림). 잘못된 형식이면 null
function parseTime(str) {
  const parts = str.trim().split(":");
  if (!parts[0] || parts.length > 3) return null;
  let sec = 0;
  for (const p of parts) {
    if (!/^\d+(\.\d+)?$/.test(p)) return null;
    sec = sec * 60 + parseFloat(p);
  }
  const ms = Math.round(sec * 100) * 10;
  return ms > 0 ? ms : null;
}
const pad = (n, w = 2) => String(n).padStart(w, "0");
function fmtMs(ms) {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor(ms / 60000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  const c = Math.floor((ms % 1000) / 10);
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}.${pad(c)}` : `${m}:${pad(s)}.${pad(c)}`;
}
const fmtTime = (ts) =>
  new Date(ts).toLocaleString("ko-KR", {
    year: "numeric", month: "long", day: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
  });
const say = (t) => { $("msg").textContent = t; };
// 빠른(작은) 기록이 앞, 같은 기록이면 먼저 등록한 순
const sorted = () => entries.slice().sort((a, b) => a.ms - b.ms || a.ts - b.ts);

// ===== 3) 화면 그리기 =====
function render() {
  const list = $("list");
  list.textContent = "";
  const arr = sorted();

  let rank = 0, prev = null;
  arr.forEach((e, i) => {
    if (e.ms !== prev) { rank = i + 1; prev = e.ms; } // 같은 기록은 같은 순위
    const li = document.createElement("li");
    const r = document.createElement("span");
    r.className = "rk";
    r.textContent = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : rank;
    const n = document.createElement("span");
    n.className = "nm";
    n.textContent = e.name;
    const s = document.createElement("span");
    s.className = "sc";
    s.textContent = fmtMs(e.ms);
    li.append(r, n, s);
    list.appendChild(li);
  });

  $("empty").style.display = arr.length ? "none" : "block";
  $("sCount").textContent = arr.length;
  if (arr.length) {
    const sum = arr.reduce((a, e) => a + e.ms, 0);
    $("sAvg").textContent = fmtMs(Math.round(sum / arr.length));
    $("sTop").textContent = fmtMs(arr[0].ms);
  } else {
    $("sAvg").textContent = "-";
    $("sTop").textContent = "-";
  }

  const b = $("best");
  if (best) {
    b.textContent = "";
    const big = document.createElement("div");
    big.className = "big";
    big.textContent = fmtMs(best.ms) + " · " + best.name;
    const t = document.createElement("div");
    t.className = "sub";
    t.textContent = (useFirebase ? "서버 시간 " : "기기 시간 ") + fmtTime(best.ts) + " 에 저장됨";
    b.append(big, t);
  } else {
    b.textContent = "아직 기록이 없어요.";
  }
}

// ===== 4) 저장소 (Firebase / localStorage) =====
function initStorage() {
  if (useFirebase) {
    firebase.initializeApp(FIREBASE_CONFIG);
    const db = firebase.database();
    ServerValue = firebase.database.ServerValue;
    recordsRef = db.ref("timeRecords");
    bestRef = db.ref("timeBest");

    recordsRef.on("value", (snap) => {
      entries = [];
      snap.forEach((c) => {
        const v = c.val() || {};
        entries.push({ id: c.key, name: String(v.name || ""), ms: Number(v.ms) || 0, ts: Number(v.ts) || 0 });
      });
      render();
    }, () => { $("mode").textContent = "데이터를 불러오지 못했어요."; });

    bestRef.on("value", (snap) => { best = snap.val(); render(); });
  } else {
    entries = JSON.parse(localStorage.getItem("timeRecords") || "[]");
    best = JSON.parse(localStorage.getItem("timeBest") || "null");
    $("mode").textContent = "Firebase 설정 전이라 이 브라우저에만 저장돼요. (기기 시간 사용)";
    render();
  }
}
const saveLocal = () => {
  localStorage.setItem("timeRecords", JSON.stringify(entries));
  localStorage.setItem("timeBest", JSON.stringify(best));
};

// ===== 5) 기록 등록 =====
async function addRecord() {
  const name = $("name").value.trim();
  const ms = parseTime($("time").value);
  if (!name) return say("이름을 입력해 주세요.");
  if (ms === null) return say("기록을 1:23.45 또는 83.45 형식으로 입력해 주세요.");

  $("addBtn").disabled = true;
  try {
    let isBest;
    if (useFirebase) {
      await recordsRef.push({ name, ms, ts: ServerValue.TIMESTAMP });
      // 최고 기록 갱신: 서버에서 현재 값과 비교하고, 시간은 서버 시간으로 기록
      const res = await bestRef.transaction((cur) =>
        !cur || ms < cur.ms ? { name, ms, ts: ServerValue.TIMESTAMP } : undefined
      );
      isBest = res.committed;
    } else {
      const now = Date.now();
      entries.push({ id: String(now), name, ms, ts: now });
      isBest = !best || ms < best.ms;
      if (isBest) best = { name, ms, ts: now };
      saveLocal();
      render();
    }
    say(isBest ? "🎉 새로운 최고 기록이에요! 시간과 함께 저장했어요." : "등록했어요.");
    $("name").value = "";
    $("time").value = "";
    $("name").focus();
  } catch (e) {
    say("저장에 실패했어요. 잠시 후 다시 시도해 주세요.");
  }
  $("addBtn").disabled = false;
}

// ===== 6) 1~3위 제외하고 초기화 =====
async function resetExceptTop3() {
  const remove = sorted().slice(3);
  if (!remove.length) {
    $("confirmBox").hidden = true;
    return say("지울 기록이 없어요. (1~3위만 남아 있어요)");
  }
  $("doReset").disabled = true;
  try {
    if (useFirebase) {
      const updates = {};
      remove.forEach((e) => { updates[e.id] = null; });
      await recordsRef.update(updates);
    } else {
      entries = sorted().slice(0, 3);
      saveLocal();
      render();
    }
    say(remove.length + "개 기록을 초기화했어요. 1~3위는 그대로 유지돼요.");
  } catch (e) {
    say("초기화에 실패했어요. 권한을 확인해 주세요.");
  }
  $("doReset").disabled = false;
  $("confirmBox").hidden = true;
}

// ===== 7) 전체 삭제 (서버 시간과 함께 저장된 최고 기록은 유지) =====
async function clearAll() {
  const count = entries.length;
  if (!count) {
    $("clearBox").hidden = true;
    return say("지울 기록이 없어요.");
  }
  $("doClear").disabled = true;
  try {
    if (useFirebase) {
      await recordsRef.remove(); // timeRecords 노드만 삭제, timeBest 노드는 그대로
    } else {
      entries = [];
      saveLocal();               // best는 그대로 저장
      render();
    }
    say(count + "개 기록을 모두 삭제했어요. 최고 기록은 유지돼요.");
  } catch (e) {
    say("삭제에 실패했어요. 권한을 확인해 주세요.");
  }
  $("doClear").disabled = false;
  $("clearBox").hidden = true;
}

// ===== 8) 이벤트 =====
$("addBtn").addEventListener("click", addRecord);
$("time").addEventListener("keydown", (e) => { if (e.key === "Enter") addRecord(); });
$("resetBtn").addEventListener("click", () => { $("confirmBox").hidden = false; });
$("cancelReset").addEventListener("click", () => { $("confirmBox").hidden = true; });
$("doReset").addEventListener("click", resetExceptTop3);
$("clearBtn").addEventListener("click", () => { $("clearBox").hidden = false; });
$("cancelClear").addEventListener("click", () => { $("clearBox").hidden = true; });
$("doClear").addEventListener("click", clearAll);

initStorage();
