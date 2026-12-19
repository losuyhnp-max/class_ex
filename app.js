(function () {
  "use strict";

  const STORAGE_KEY = "science_beaker_rewards_v1";
  const SYNC_URL_STORAGE_KEY = "science_beaker_sync_url_v1";
  // 모든 접속자가 별도 설정 없이 같은 DB를 쓰려면 아래에 Firebase Realtime Database URL을 입력하세요.
  const DEFAULT_SHARED_DB_URL = "";
  const CLIENT_ID = "client_" + Math.random().toString(36).slice(2, 10);

  const COLOR_THEMES = [
    { id: "sky", name: "파스텔 하늘", main: "#6cb8e6", light: "#a3d8f4", soft: "#e8f5fc" },
    { id: "rose", name: "파스텔 핑크", main: "#e87ca5", light: "#f7b2cc", soft: "#fdebf2" },
    { id: "emerald", name: "파스텔 민트", main: "#6bc9a6", light: "#a3e4cb", soft: "#e6f8f1" },
    { id: "violet", name: "파스텔 라벤더", main: "#a68ee0", light: "#cabaf2", soft: "#f2edfc" },
    { id: "amber", name: "파스텔 레몬", main: "#ebb25b", light: "#f7d494", soft: "#fef6e4" },
    { id: "teal", name: "파스텔 아쿠아", main: "#66c2be", light: "#9ee0dd", soft: "#e6f7f6" },
    { id: "orange", name: "파스텔 피치", main: "#f09973", light: "#f7bfa6", soft: "#fef0ea" },
    { id: "indigo", name: "파스텔 블루", main: "#8498e6", light: "#b3c0f5", soft: "#edf0fc" },
  ];

  const DEFAULT_BEHAVIORS = [
    { id: "safety", icon: "🧪", name: "안전 제일", desc: "실험 안전 수칙 준수", points: 1 },
    { id: "cleanup", icon: "🧹", name: "깔끔 정리", desc: "실험 도구 세척 및 정리", points: 2 },
    { id: "teamwork", icon: "🤝", name: "최고의 팀워크", desc: "모둠 협력과 배려", points: 1 },
    { id: "focus", icon: "⚡", name: "번개 집중", desc: "집중 신호에 빠른 반응", points: 1 },
    { id: "curiosity", icon: "💡", name: "반짝이는 탐구", desc: "적극적 질문과 발표", points: 2 },
    { id: "perfect", icon: "🌟", name: "실험 완벽 마무리", desc: "활동·정리·발표 모두 우수", points: 3 },
  ];

  function createDefaultClasses() {
    const classes = {};
    const grade3Nicknames = ["호기심 탐험대", "반짝 실험실", "미래 과학자들", "꼬마 발명왕"];
    const grade5Nicknames = ["사이언스 랩", "우주 탐사단", "케미 폭발반", "논리 탐구반"];

    [3, 5].forEach((grade) => {
      for (let sec = 1; sec <= 4; sec++) {
        const id = `${grade}-${sec}`;
        const themeIdx = grade === 3 ? sec - 1 : sec + 3;
        classes[id] = {
          id,
          grade,
          section: sec,
          nickname: grade === 3 ? grade3Nicknames[sec - 1] : grade5Nicknames[sec - 1],
          score: 0,
          target: grade === 3 ? 30 : 40,
          rewardName: "전체 간식",
          colorId: COLOR_THEMES[themeIdx].id,
          round: 1,
          earnedCount: 0,
          history: [],
        };
      }
    });
    return classes;
  }

  function createDefaultState() {
    return {
      selectedGrade: 3,
      selectedClassId: "3-1",
      soundEnabled: true,
      behaviors: DEFAULT_BEHAVIORS.map((b) => ({ ...b })),
      classes: createDefaultClasses(),
    };
  }

  let state = loadState();

  function normalizeLoadedData(parsed) {
    const base = createDefaultState();
    const mergedClasses = { ...base.classes, ...(parsed.classes || {}) };
    const oldDefaults = new Set(["간식 타임 & 과학 보드게임 10분", "자유 탐구 시간 & 과학 영상 감상"]);
    Object.values(mergedClasses).forEach((cls) => {
      if (!Array.isArray(cls.history)) cls.history = [];
      if (oldDefaults.has(cls.rewardName)) {
        cls.rewardName = "전체 간식";
      }
    });
    const behaviors =
      Array.isArray(parsed.behaviors) && parsed.behaviors.length > 0 ? parsed.behaviors : base.behaviors;
    behaviors.forEach((b) => {
      if (b.id === "curiosity" && b.points === 1) {
        b.points = 2;
      }
    });
    return {
      ...base,
      ...parsed,
      behaviors,
      classes: mergedClasses,
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      return normalizeLoadedData(JSON.parse(raw));
    } catch {
      return createDefaultState();
    }
  }

  function saveState(syncRemote = true) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // 저장 공간 초과 등 예외 무시
    }
    if (syncRemote && activeSyncUrl) {
      pushStateToRemote();
    }
  }

  // ===== 실시간 공유 DB 동기화 (Firebase Realtime Database REST + SSE) =====
  let activeSyncUrl = "";
  let syncEventSource = null;

  function normalizeDbUrl(raw) {
    const trimmed = String(raw || "").trim().replace(/\/+$/, "");
    if (!trimmed) return "";
    return trimmed.replace(/\.json$/, "");
  }

  function getSyncEndpoint(baseUrl) {
    return `${baseUrl}/science_beaker_v1.json`;
  }

  function updateSyncUI(status, message) {
    const btn = document.getElementById("btn-sync-status");
    const dot = document.getElementById("sync-dot");
    const label = document.getElementById("sync-label");
    const hint = document.getElementById("sync-hint");
    const input = document.getElementById("input-sync-url");

    if (input && activeSyncUrl && document.activeElement !== input) {
      input.value = activeSyncUrl;
    }
    btn.classList.remove("connected", "error");

    if (status === "connected") {
      btn.classList.add("connected");
      dot.textContent = "🟢";
      label.textContent = "실시간 공유 중";
      if (hint) hint.textContent = message || "모든 접속자와 실시간으로 점수가 동기화됩니다.";
    } else if (status === "connecting") {
      dot.textContent = "🟡";
      label.textContent = "연결 중...";
      if (hint) hint.textContent = message || "공유 DB에 연결하고 있습니다...";
    } else if (status === "error") {
      btn.classList.add("error");
      dot.textContent = "🔴";
      label.textContent = "연결 오류";
      if (hint) hint.textContent = message || "연결에 실패했습니다. DB 주소와 권한 규칙을 확인하세요.";
    } else {
      dot.textContent = "⚪";
      label.textContent = "로컬 모드";
      if (hint) hint.textContent = message || "현재 이 브라우저에만 저장 중입니다.";
    }
  }

  async function pushStateToRemote() {
    if (!activeSyncUrl) return;
    try {
      const res = await fetch(getSyncEndpoint(activeSyncUrl), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          behaviors: state.behaviors,
          classes: state.classes,
          updatedBy: CLIENT_ID,
          updatedAt: Date.now(),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch {
      updateSyncUI("error", "점수 전송에 실패했습니다. 네트워크와 Firebase 권한을 확인하세요.");
    }
  }

  function applyRemoteData(data) {
    if (!data || !data.classes) return;
    const normalized = normalizeLoadedData({
      selectedGrade: state.selectedGrade,
      selectedClassId: state.selectedClassId,
      soundEnabled: state.soundEnabled,
      behaviors: data.behaviors,
      classes: data.classes,
    });
    state = normalized;
    saveState(false);
    renderAll();
    if (!document.getElementById("modal-overview").classList.contains("hidden")) {
      renderOverviewModal();
    }
  }

  function disconnectSharedDb() {
    if (syncEventSource) {
      syncEventSource.close();
      syncEventSource = null;
    }
    activeSyncUrl = "";
    localStorage.removeItem(SYNC_URL_STORAGE_KEY);
    const input = document.getElementById("input-sync-url");
    if (input) input.value = "";
    updateSyncUI("local");
  }

  function connectSharedDb(rawUrl) {
    const cleanUrl = normalizeDbUrl(rawUrl);
    if (!cleanUrl) {
      disconnectSharedDb();
      return;
    }

    if (syncEventSource) {
      syncEventSource.close();
      syncEventSource = null;
    }

    activeSyncUrl = cleanUrl;
    localStorage.setItem(SYNC_URL_STORAGE_KEY, cleanUrl);
    updateSyncUI("connecting");

    try {
      const es = new EventSource(getSyncEndpoint(cleanUrl));
      syncEventSource = es;

      es.addEventListener("put", (event) => {
        try {
          const payload = JSON.parse(event.data);
          updateSyncUI("connected");
          if (payload.path === "/") {
            if (payload.data === null) {
              pushStateToRemote();
            } else if (payload.data && payload.data.updatedBy !== CLIENT_ID) {
              applyRemoteData(payload.data);
            }
          } else {
            // 부분 경로 변경 시 전체 재조회
            fetch(getSyncEndpoint(cleanUrl))
              .then((r) => r.json())
              .then((fullData) => {
                if (fullData) applyRemoteData(fullData);
              })
              .catch(() => {});
          }
        } catch {
          // 잘못된 이벤트 무시
        }
      });

      es.onerror = () => {
        updateSyncUI("error");
      };
    } catch {
      updateSyncUI("error");
    }
  }

  function initSharedSync() {
    const params = new URLSearchParams(window.location.search);
    const urlFromQuery = params.get("db");
    if (urlFromQuery) {
      connectSharedDb(urlFromQuery);
      return;
    }
    const savedUrl = localStorage.getItem(SYNC_URL_STORAGE_KEY) || DEFAULT_SHARED_DB_URL;
    if (savedUrl) {
      connectSharedDb(savedUrl);
    } else {
      updateSyncUI("local");
    }
  }

  // ===== 유틸리티 =====
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatTime(isoOrDate) {
    const d = isoOrDate ? new Date(isoOrDate) : new Date();
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  }

  function getTheme(colorId) {
    return COLOR_THEMES.find((c) => c.id === colorId) || COLOR_THEMES[0];
  }

  function getCurrentClass() {
    return state.classes[state.selectedClassId] || Object.values(state.classes)[0];
  }

  // ===== Web Audio API 효과음 =====
  let audioCtx = null;

  function ensureAudioContext() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    return audioCtx;
  }

  function playTone(freq, startTime, duration, type = "sine", gainVal = 0.14) {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.exponentialRampToValueAtTime(gainVal, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  function playPointSound(points) {
    if (!state.soundEnabled) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (points >= 3) {
      playTone(523.25, now, 0.14, "triangle", 0.15);
      playTone(659.25, now + 0.08, 0.14, "triangle", 0.15);
      playTone(783.99, now + 0.16, 0.22, "triangle", 0.16);
    } else if (points === 2) {
      playTone(587.33, now, 0.12, "triangle", 0.14);
      playTone(783.99, now + 0.09, 0.18, "triangle", 0.15);
    } else {
      playTone(659.25, now, 0.11, "sine", 0.14);
      playTone(880.0, now + 0.06, 0.15, "sine", 0.12);
    }
  }

  function playCelebrationSound() {
    if (!state.soundEnabled) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      playTone(n, now + idx * 0.1, 0.26, "triangle", 0.16);
    });
  }

  function playTimerAlarmSound() {
    if (!state.soundEnabled) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      playTone(880, now + i * 0.28, 0.18, "sine", 0.16);
    }
  }

  // ===== 캔버스 폭죽 =====
  const confettiCanvas = document.getElementById("confetti-canvas");
  const confettiCtx = confettiCanvas.getContext("2d");
  let confettiParticles = [];
  let confettiAnimId = null;

  function resizeConfettiCanvas() {
    confettiCanvas.width = window.innerWidth;
    confettiCanvas.height = window.innerHeight;
  }
  window.addEventListener("resize", resizeConfettiCanvas);
  resizeConfettiCanvas();

  function launchConfetti() {
    const colors = ["#0ea5e9", "#10b981", "#f59e0b", "#f43f5e", "#8b5cf6", "#38bdf8"];
    for (let i = 0; i < 110; i++) {
      confettiParticles.push({
        x: Math.random() * confettiCanvas.width,
        y: -15 - Math.random() * 80,
        vx: (Math.random() - 0.5) * 6,
        vy: 3 + Math.random() * 5,
        size: 6 + Math.random() * 6,
        color: colors[Math.floor(Math.random() * colors.length)],
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.2,
      });
    }
    if (!confettiAnimId) {
      animateConfetti();
    }
  }

  function animateConfetti() {
    confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    confettiParticles = confettiParticles.filter((p) => p.y < confettiCanvas.height + 30);

    confettiParticles.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.08;
      p.rotation += p.vRot;
      confettiCtx.save();
      confettiCtx.translate(p.x, p.y);
      confettiCtx.rotate(p.rotation);
      confettiCtx.fillStyle = p.color;
      confettiCtx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
      confettiCtx.restore();
    });

    if (confettiParticles.length > 0) {
      confettiAnimId = requestAnimationFrame(animateConfetti);
    } else {
      confettiAnimId = null;
      confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    }
  }

  // ===== 렌더링 =====
  function applyTheme(theme) {
    const root = document.documentElement;
    root.style.setProperty("--theme-main", theme.main);
    root.style.setProperty("--theme-light", theme.light);
    root.style.setProperty("--theme-soft", theme.soft);
  }

  function renderHeaderSwitcher() {
    document.querySelectorAll(".grade-tab").forEach((btn) => {
      const grade = Number(btn.dataset.grade);
      const isActive = grade === state.selectedGrade;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    });

    const container = document.getElementById("section-pills");
    container.innerHTML = "";
    for (let sec = 1; sec <= 4; sec++) {
      const id = `${state.selectedGrade}-${sec}`;
      const cls = state.classes[id];
      const theme = getTheme(cls.colorId);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `section-pill${id === state.selectedClassId ? " active" : ""}`;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(id === state.selectedClassId));
      btn.innerHTML = `<span class="pill-dot" style="background:${theme.main}"></span><span>${sec}반</span>`;
      btn.addEventListener("click", () => {
        state.selectedClassId = id;
        saveState(false);
        renderAll();
      });
      container.appendChild(btn);
    }
  }

  function renderBeakerPanel() {
    const cls = getCurrentClass();
    const theme = getTheme(cls.colorId);
    applyTheme(theme);

    document.getElementById("current-class-title").textContent = `${cls.grade}학년 ${cls.section}반`;
    document.getElementById("current-round-badge").textContent = `${cls.round}라운드`;
    document.getElementById("current-class-nickname").textContent = cls.nickname;

    const ratio = Math.min(1, Math.max(0, cls.score / cls.target));
    const percent = Math.round(ratio * 100);

    // SVG 비커 용액 위치 (0% = 238, 100% = 66)
    const liquidY = 238 - ratio * (238 - 66);
    document.getElementById("liquid-level-group").setAttribute("transform", `translate(0, ${liquidY.toFixed(1)})`);

    document.getElementById("score-current").textContent = cls.score;
    document.getElementById("score-target").textContent = cls.target;
    document.getElementById("progress-bar-fill").style.width = `${percent}%`;

    const remainingEl = document.getElementById("score-remaining");
    const claimBtn = document.getElementById("btn-claim-reward");

    if (cls.score >= cls.target) {
      remainingEl.textContent = "🎉 목표 점수를 달성했어요! 보상을 사용해 보세요!";
      claimBtn.classList.remove("hidden");
    } else {
      remainingEl.textContent = `목표까지 ${cls.target - cls.score}점 남았어요! (${percent}%)`;
      claimBtn.classList.add("hidden");
    }

    document.getElementById("reward-name").textContent = cls.rewardName;
    document.getElementById("earned-count").textContent = `🏆 ${cls.earnedCount}회 달성`;
  }

  function renderBehaviors() {
    const grid = document.getElementById("behavior-grid");
    grid.innerHTML = "";

    state.behaviors.forEach((b) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "behavior-btn";
      btn.innerHTML = `
        <div class="behavior-left">
          <span class="behavior-icon" aria-hidden="true">${escapeHtml(b.icon)}</span>
          <div class="behavior-text">
            <span class="behavior-name">${escapeHtml(b.name)}</span>
            <span class="behavior-sub">${escapeHtml(b.desc || "과학실 칭찬 행동")}</span>
          </div>
        </div>
        <span class="behavior-points">+${b.points}</span>
      `;
      btn.addEventListener("click", () => awardPoints(b.points, `${b.icon} ${b.name}`));
      grid.appendChild(btn);
    });
  }

  function renderHistory() {
    const cls = getCurrentClass();
    const list = document.getElementById("history-list");
    const undoBtn = document.getElementById("btn-undo");
    list.innerHTML = "";

    const pointLogs = cls.history.filter((h) => h.type !== "reward");
    undoBtn.disabled = pointLogs.length === 0;

    if (cls.history.length === 0) {
      list.innerHTML = `<li class="history-empty">아직 오늘 기록이 없습니다. 칭찬 버튼을 눌러 시작해 보세요!</li>`;
      return;
    }

    cls.history.slice(0, 10).forEach((entry) => {
      const li = document.createElement("li");
      li.className = "history-item";
      if (entry.type === "reward") {
        li.innerHTML = `
          <div class="history-item-left">
            <span class="history-time">${formatTime(entry.time)}</span>
            <span>🏆 <strong>${escapeHtml(entry.label)}</strong></span>
          </div>
          <span class="history-pts">보상 사용</span>
        `;
      } else {
        li.innerHTML = `
          <div class="history-item-left">
            <span class="history-time">${formatTime(entry.time)}</span>
            <span>${escapeHtml(entry.label)}</span>
          </div>
          <span class="history-pts">+${entry.points}점</span>
        `;
      }
      list.appendChild(li);
    });
  }

  function renderSoundButton() {
    const icon = document.getElementById("sound-icon");
    const label = document.getElementById("sound-label");
    const btn = document.getElementById("btn-sound");
    icon.textContent = state.soundEnabled ? "🔊" : "🔇";
    label.textContent = state.soundEnabled ? "소리 켜짐" : "음소거";
    btn.setAttribute("aria-pressed", String(state.soundEnabled));
  }

  function renderAll() {
    renderHeaderSwitcher();
    renderBeakerPanel();
    renderBehaviors();
    renderHistory();
    renderSoundButton();
  }

  // ===== 핵심 액션: 점수 부여 & 보상 =====
  function showFloatingFeedback(points) {
    const layer = document.getElementById("floating-feedback-layer");
    const wrapper = document.querySelector(".beaker-wrapper");
    const el = document.createElement("div");
    el.className = "floating-score";
    el.textContent = `+${points}점!`;
    layer.appendChild(el);

    wrapper.classList.remove("pulse");
    void wrapper.offsetWidth;
    wrapper.classList.add("pulse");

    setTimeout(() => el.remove(), 950);
  }

  function awardPoints(points, label) {
    const cls = getCurrentClass();
    const prevScore = cls.score;
    cls.score += points;
    cls.history.unshift({
      id: Date.now() + Math.random(),
      type: "point",
      label,
      points,
      time: new Date().toISOString(),
    });
    if (cls.history.length > 50) cls.history.length = 50;

    saveState();
    renderBeakerPanel();
    renderHistory();
    showFloatingFeedback(points);

    const justReachedGoal = prevScore < cls.target && cls.score >= cls.target;
    if (justReachedGoal) {
      playCelebrationSound();
      launchConfetti();
      openCelebrationModal(cls);
    } else {
      playPointSound(points);
    }
  }

  function undoLastPoint() {
    const cls = getCurrentClass();
    const idx = cls.history.findIndex((h) => h.type !== "reward");
    if (idx === -1) return;
    const [removed] = cls.history.splice(idx, 1);
    cls.score = Math.max(0, cls.score - removed.points);
    saveState();
    renderBeakerPanel();
    renderHistory();
  }

  function claimReward() {
    const cls = getCurrentClass();
    if (cls.score < cls.target) return;

    cls.earnedCount += 1;
    cls.round += 1;
    cls.score = Math.max(0, cls.score - cls.target);
    cls.history.unshift({
      id: Date.now() + Math.random(),
      type: "reward",
      label: `${cls.rewardName} 달성!`,
      points: 0,
      time: new Date().toISOString(),
    });
    saveState();
    closeModal("modal-celebration");
    renderBeakerPanel();
    renderHistory();
  }

  // ===== 모달 제어 =====
  function openModal(id) {
    document.getElementById(id).classList.remove("hidden");
  }

  function closeModal(id) {
    document.getElementById(id).classList.add("hidden");
  }

  function openCelebrationModal(cls) {
    document.getElementById("celebration-desc").textContent =
      `${cls.grade}학년 ${cls.section}반(${cls.nickname})이 목표 점수 ${cls.target}점을 달성했어요!`;
    document.getElementById("celebration-reward-box").textContent = `🎁 ${cls.rewardName}`;
    openModal("modal-celebration");
  }

  function renderOverviewModal() {
    const body = document.getElementById("overview-body");
    body.innerHTML = "";

    [3, 5].forEach((grade) => {
      const block = document.createElement("div");
      block.className = "overview-grade-block";
      block.innerHTML = `<h3 class="overview-grade-title">${grade}학년 전체 현황</h3>`;

      const grid = document.createElement("div");
      grid.className = "overview-grid";

      for (let sec = 1; sec <= 4; sec++) {
        const cls = state.classes[`${grade}-${sec}`];
        const theme = getTheme(cls.colorId);
        const pct = Math.min(100, Math.round((cls.score / cls.target) * 100));

        const card = document.createElement("button");
        card.type = "button";
        card.className = "overview-card";
        card.style.setProperty("--card-color", theme.main);
        card.innerHTML = `
          <div class="overview-card-top">
            <span class="overview-card-title">${grade}학년 ${sec}반</span>
            <span class="overview-card-trophy">🏆 ${cls.earnedCount}</span>
          </div>
          <div class="overview-mini-bar">
            <div class="overview-mini-fill" style="width:${pct}%; background:${theme.main}"></div>
          </div>
          <div class="overview-card-score">${cls.score} / ${cls.target}점 (${pct}%)</div>
        `;
        card.addEventListener("click", () => {
          state.selectedGrade = grade;
          state.selectedClassId = cls.id;
          saveState();
          closeModal("modal-overview");
          renderAll();
        });
        grid.appendChild(card);
      }
      block.appendChild(grid);
      body.appendChild(block);
    });
  }

  // ===== 반 꾸미기 모달 =====
  let editingColorId = "sky";

  function openEditClassModal() {
    const cls = getCurrentClass();
    document.getElementById("edit-class-title").textContent = `✏️ ${cls.grade}학년 ${cls.section}반 설정`;
    document.getElementById("input-class-nickname").value = cls.nickname;
    document.getElementById("input-class-target").value = cls.target;
    document.getElementById("input-class-reward").value = cls.rewardName;
    editingColorId = cls.colorId;
    renderColorSwatches();
    openModal("modal-edit-class");
  }

  function renderColorSwatches() {
    const row = document.getElementById("color-picker-row");
    row.innerHTML = "";
    COLOR_THEMES.forEach((theme) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `color-swatch${theme.id === editingColorId ? " selected" : ""}`;
      btn.style.background = theme.main;
      btn.title = theme.name;
      btn.setAttribute("aria-label", `${theme.name} 색상`);
      btn.addEventListener("click", () => {
        editingColorId = theme.id;
        renderColorSwatches();
      });
      row.appendChild(btn);
    });
  }

  // ===== 칭찬 항목 편집 모달 =====
  function renderBehaviorManageList() {
    const list = document.getElementById("behavior-manage-list");
    list.innerHTML = "";
    state.behaviors.forEach((b, index) => {
      const li = document.createElement("li");
      li.className = "behavior-manage-item";
      li.innerHTML = `
        <span>${escapeHtml(b.icon)} <strong>${escapeHtml(b.name)}</strong> (+${b.points}점)</span>
        <button type="button" class="danger-text-btn" ${state.behaviors.length <= 1 ? "disabled" : ""}>삭제</button>
      `;
      li.querySelector("button").addEventListener("click", () => {
        if (state.behaviors.length <= 1) return;
        state.behaviors.splice(index, 1);
        saveState();
        renderBehaviorManageList();
        renderBehaviors();
      });
      list.appendChild(li);
    });
  }

  // ===== 실험/정리 타이머 =====
  let timerTotalSeconds = 180;
  let timerRemaining = 180;
  let timerInterval = null;

  function formatMMSS(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  function updateTimerUI() {
    const formatted = formatMMSS(timerRemaining);
    document.getElementById("timer-display").textContent = formatted;
    const headerBtn = document.getElementById("btn-timer");
    const headerLabel = document.getElementById("header-timer-label");
    const toggleBtn = document.getElementById("btn-timer-toggle");

    if (timerInterval) {
      headerBtn.classList.add("timer-running");
      headerLabel.textContent = formatted;
      toggleBtn.textContent = "⏸ 일시정지";
    } else {
      headerBtn.classList.remove("timer-running");
      headerLabel.textContent = timerRemaining !== timerTotalSeconds && timerRemaining > 0 ? formatted : "타이머";
      toggleBtn.textContent = "▶ 시작";
    }
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    updateTimerUI();
  }

  function toggleTimer() {
    if (timerInterval) {
      stopTimer();
      return;
    }
    if (timerRemaining <= 0) {
      timerRemaining = timerTotalSeconds;
    }
    timerInterval = setInterval(() => {
      timerRemaining -= 1;
      if (timerRemaining <= 0) {
        timerRemaining = 0;
        stopTimer();
        playTimerAlarmSound();
        document.getElementById("timer-display").textContent = "00:00";
        return;
      }
      updateTimerUI();
    }, 1000);
    updateTimerUI();
  }

  // ===== 이벤트 바인딩 =====
  function bindEvents() {
    // 학년 탭 전환
    document.querySelectorAll(".grade-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const grade = Number(btn.dataset.grade);
        if (grade === state.selectedGrade) return;
        state.selectedGrade = grade;
        state.selectedClassId = `${grade}-1`;
        saveState(false);
        renderAll();
      });
    });

    // 빠른 칭찬 점수
    document.querySelectorAll("[data-quick-points]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pts = Number(btn.dataset.quickPoints);
        awardPoints(pts, `✨ 직접 칭찬`);
      });
    });

    // 되돌리기 & 보상 사용
    document.getElementById("btn-undo").addEventListener("click", undoLastPoint);
    document.getElementById("btn-claim-reward").addEventListener("click", claimReward);
    document.getElementById("btn-modal-claim").addEventListener("click", claimReward);

    // 소리 토글
    document.getElementById("btn-sound").addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      saveState(false);
      renderSoundButton();
      if (state.soundEnabled) playPointSound(1);
    });

    // 전체 현황 모달
    document.getElementById("btn-overview").addEventListener("click", () => {
      renderOverviewModal();
      openModal("modal-overview");
    });

    // 타이머 모달
    document.getElementById("btn-timer").addEventListener("click", () => {
      updateTimerUI();
      openModal("modal-timer");
    });
    document.querySelectorAll("[data-timer-sec]").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopTimer();
        timerTotalSeconds = Number(btn.dataset.timerSec);
        timerRemaining = timerTotalSeconds;
        updateTimerUI();
      });
    });
    document.getElementById("btn-timer-toggle").addEventListener("click", toggleTimer);
    document.getElementById("btn-timer-reset").addEventListener("click", () => {
      stopTimer();
      timerRemaining = timerTotalSeconds;
      updateTimerUI();
    });

    // 반 꾸미기 모달
    document.getElementById("btn-edit-class").addEventListener("click", openEditClassModal);
    document.getElementById("form-edit-class").addEventListener("submit", (e) => {
      e.preventDefault();
      const cls = getCurrentClass();
      cls.nickname = document.getElementById("input-class-nickname").value.trim() || cls.nickname;
      cls.target = Math.max(5, Number(document.getElementById("input-class-target").value) || 30);
      cls.rewardName = document.getElementById("input-class-reward").value.trim() || cls.rewardName;
      cls.colorId = editingColorId;
      saveState();
      closeModal("modal-edit-class");
      renderAll();
    });
    document.getElementById("btn-reset-class-score").addEventListener("click", () => {
      const cls = getCurrentClass();
      if (!confirm(`${cls.grade}학년 ${cls.section}반의 현재 점수와 기록을 0으로 초기화할까요?`)) return;
      cls.score = 0;
      cls.history = [];
      saveState();
      closeModal("modal-edit-class");
      renderAll();
    });

    // 칭찬 항목 편집 모달
    document.getElementById("btn-manage-behaviors").addEventListener("click", () => {
      renderBehaviorManageList();
      openModal("modal-behaviors");
    });
    document.getElementById("form-add-behavior").addEventListener("submit", (e) => {
      e.preventDefault();
      const icon = document.getElementById("new-behavior-icon").value.trim() || "🌟";
      const name = document.getElementById("new-behavior-name").value.trim();
      const points = Math.max(1, Number(document.getElementById("new-behavior-points").value) || 1);
      if (!name) return;
      state.behaviors.push({
        id: `custom_${Date.now()}`,
        icon,
        name,
        desc: "사용자 추가 항목",
        points,
      });
      document.getElementById("new-behavior-name").value = "";
      saveState();
      renderBehaviorManageList();
      renderBehaviors();
    });

    // 설정 & 백업/복원 & 실시간 공유 모달
    document.getElementById("btn-sync-status").addEventListener("click", () => openModal("modal-settings"));
    document.getElementById("btn-settings").addEventListener("click", () => openModal("modal-settings"));
    document.getElementById("form-sync-db").addEventListener("submit", (e) => {
      e.preventDefault();
      const url = document.getElementById("input-sync-url").value;
      connectSharedDb(url);
    });
    document.getElementById("btn-copy-share-link").addEventListener("click", () => {
      const url = normalizeDbUrl(document.getElementById("input-sync-url").value || activeSyncUrl);
      if (!url) {
        alert("먼저 Firebase Realtime Database 주소를 입력해 주세요.");
        return;
      }
      const shareUrl = `${window.location.origin}${window.location.pathname}?db=${encodeURIComponent(url)}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareUrl).then(
          () => alert("공유 링크가 복사되었습니다! 이 링크로 접속하면 모든 사람이 같은 점수를 보게 됩니다."),
          () => prompt("아래 공유 링크를 복사해 주세요:", shareUrl)
        );
      } else {
        prompt("아래 공유 링크를 복사해 주세요:", shareUrl);
      }
    });
    document.getElementById("btn-disconnect-sync").addEventListener("click", () => {
      disconnectSharedDb();
    });
    document.getElementById("btn-export-json").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `과학전담_학급보상_백업_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
    document.getElementById("input-import-json").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = JSON.parse(reader.result);
          if (!imported || !imported.classes) throw new Error("올바르지 않은 백업 파일입니다.");
          state = { ...createDefaultState(), ...imported };
          saveState();
          closeModal("modal-settings");
          renderAll();
          alert("백업 데이터를 성공적으로 불러왔습니다!");
        } catch {
          alert("백업 파일을 읽는 데 실패했습니다. 올바른 JSON 파일인지 확인해 주세요.");
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });
    document.getElementById("btn-reset-all").addEventListener("click", () => {
      if (!confirm("3학년, 5학년 모든 학급의 점수와 기록이 초기화됩니다. 계속할까요?")) return;
      state = createDefaultState();
      saveState();
      closeModal("modal-settings");
      renderAll();
    });

    // 모달 닫기 공통 (닫기 버튼, 배경 클릭, ESC)
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) backdrop.classList.add("hidden");
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal-backdrop:not(.hidden)").forEach((m) => m.classList.add("hidden"));
      }
    });
  }

  bindEvents();
  renderAll();
  initSharedSync();
})();
