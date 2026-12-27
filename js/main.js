import { PROFILES, MIN_LANE_SPEED_KMH } from "./config.js";
import { adasAudio } from "./audio.js";
import { LaneDetector } from "./lane.js";
import { RoadObjectDetector } from "./objects.js";

const ui = {
  video: document.getElementById("webcam"),
  canvas: document.getElementById("overlay"),
  ctx: document.getElementById("overlay").getContext("2d"),
  speedVal: document.getElementById("speed-val"),
  badge: document.getElementById("status-badge"),
  fpsText: document.getElementById("fps-text"),
  objText: document.getElementById("obj-text"),
  laneText: document.getElementById("lane-text"),
  trafficText: document.getElementById("traffic-text"),
  chkLane: document.getElementById("chk-lane"),
  chkVehicles: document.getElementById("chk-vehicles"),
  chkTraffic: document.getElementById("chk-traffic"),
  chkSigns: document.getElementById("chk-signs"),
  chkSound: document.getElementById("chk-sound"),
  chkVoice: document.getElementById("chk-voice"),
  profileSelect: document.getElementById("profile-select"),
  distSlider: document.getElementById("dist-slider"),
  distVal: document.getElementById("dist-val"),
  startBtn: document.getElementById("start-btn"),
  saveClipBtn: document.getElementById("save-clip-btn")
};

const state = {
  isRunning: false,
  stream: null,
  lastTime: 0,
  recorder: null,
  videoChunks: [],
  currentSpeedKmh: null, // null = GPS еще ищет спутники, число = точная скорость в км/ч
  gpsWatchId: null
};

const laneDetector = new LaneDetector();
const objectDetector = new RoadObjectDetector();

ui.distSlider.oninput = (e) => {
  ui.distVal.textContent = e.target.value;
};

// Запуск GPS-спидометра
function startGpsTracker() {
  if (!("geolocation" in navigator)) return;
  state.gpsWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      // Браузер возвращает скорость в метрах в секунду (м/с) -> умножаем на 3.6 для км/ч
      if (pos.coords.speed !== null && !Number.isNaN(pos.coords.speed)) {
        const kmh = Math.round(pos.coords.speed * 3.6);
        // Отсекаем мелкий дрейф GPS на месте (< 3 км/ч считаем за 0)
        state.currentSpeedKmh = kmh < 3 ? 0 : kmh;
        ui.speedVal.textContent = state.currentSpeedKmh;
      }
    },
    (err) => {
      console.warn("GPS недоступен:", err.message);
      state.currentSpeedKmh = null;
      ui.speedVal.textContent = "--";
    },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 5000 }
  );
}

function stopGpsTracker() {
  if (state.gpsWatchId !== null) {
    navigator.geolocation.clearWatch(state.gpsWatchId);
    state.gpsWatchId = null;
  }
  state.currentSpeedKmh = null;
  ui.speedVal.textContent = "0";
}

function startDvrBuffer(stream) {
  if (!window.MediaRecorder) return;
  try {
    state.videoChunks = [];
    state.recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    state.recorder.ondataavailable = (e) => {
      if (e.data.size > 0) {
        state.videoChunks.push(e.data);
        if (state.videoChunks.length > 15) state.videoChunks.shift();
      }
    };
    state.recorder.start(2000);
    ui.saveClipBtn.disabled = false;
  } catch (err) {}
}

ui.saveClipBtn.onclick = () => {
  if (state.videoChunks.length === 0) return;
  const blob = new Blob(state.videoChunks, { type: "video/webm" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `RoadGuard_${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.webm`;
  a.click();
  URL.revokeObjectURL(url);
};

ui.startBtn.onclick = async () => {
  if (state.isRunning) {
    state.isRunning = false;
    stopGpsTracker();
    if (state.recorder && state.recorder.state !== "inactive") state.recorder.stop();
    if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
    ui.startBtn.textContent = "▶ Старт ADAS";
    ui.startBtn.classList.replace("btn-danger", "btn-primary");
    ui.badge.textContent = "⏸ На паузе";
    ui.badge.className = "badge badge-init";
    return;
  }

  await adasAudio.unlock();
  if ("wakeLock" in navigator) navigator.wakeLock.request("screen").catch(() => {});
  startGpsTracker();

  const prof = PROFILES[ui.profileSelect.value];
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: "environment",
      width: { ideal: prof.WIDTH },
      height: { ideal: prof.HEIGHT },
      frameRate: { max: prof.FPS }
    }
  });

  state.stream = stream;
  ui.video.srcObject = stream;
  ui.video.onloadeddata = () => {
    state.isRunning = true;
    ui.startBtn.textContent = "⏸ Стоп";
    ui.startBtn.classList.replace("btn-primary", "btn-danger");
    startDvrBuffer(stream);
    loop();
  };
};

function loop() {
  if (!state.isRunning) return;

  const now = performance.now();
  const prof = PROFILES[ui.profileSelect.value];

  if (now - state.lastTime >= prof.FRAME_INTERVAL_MS) {
    const fps = Math.round(1000 / (now - state.lastTime));
    state.lastTime = now;
    ui.fpsText.textContent = `FPS: ${fps}`;

    ui.canvas.width = ui.video.videoWidth;
    ui.canvas.height = ui.video.videoHeight;
    ui.ctx.clearRect(0, 0, ui.canvas.width, ui.canvas.height);

    let laneStatus = { detected: false, departure: false };
    let objStatus = { count: 0, collisionDanger: false, personDanger: false, detectedSign: null, trafficState: "OFF" };

    // 1. Контроль полосы (работает только если скорость >= порога ИЛИ если GPS еще не поймал спутники)
    const speedAllowsLane = state.currentSpeedKmh === null || state.currentSpeedKmh >= MIN_LANE_SPEED_KMH;

   if (!ui.chkLane.checked) {
      ui.laneText.textContent = "Полоса: Выкл";
    } else {
      // Рисуем калибровочную сетку всегда, когда модуль полосы включен
      laneDetector.drawCalibrationGrid(ui.ctx, ui.canvas.width, ui.canvas.height);

      if (!speedAllowsLane) {
        ui.laneText.textContent = `Полоса: Ожид. (<${MIN_LANE_SPEED_KMH} км/ч)`;
      } else {
        laneStatus = laneDetector.detect(ui.video, ui.ctx, ui.canvas.width, ui.canvas.height);
        ui.laneText.textContent = laneStatus.departure
          ? "Полоса: ⚠️ УХОД!"
          : laneStatus.detected ? "Полоса: ✅ ОК" : "Полоса: Поиск...";
      }
    }

    // 2. Объекты и пробка (работают на любой скорости, включая 0 км/ч!)
    if (ui.chkVehicles.checked || ui.chkSigns.checked || ui.chkTraffic.checked) {
      const detections = objectDetector.detect(ui.video, now);
      objStatus = objectDetector.drawAndEvaluate(
        detections,
        ui.ctx,
        ui.canvas.width,
        ui.canvas.height,
        {
          detectVehicles: ui.chkVehicles.checked,
          detectTraffic: ui.chkTraffic.checked,
          detectSigns: ui.chkSigns.checked,
          dangerThresholdPct: parseInt(ui.distSlider.value, 10)
        },
        now
      );
      ui.objText.textContent = `Объектов: ${objStatus.count}`;
    } else {
      ui.objText.textContent = "Объекты: Выкл";
    }

    const tMap = {
      OFF: "Пробка: Выкл",
      NONE: "Пробка: Свободно",
      TRACKING: "Пробка: Слежение...",
      STOPPED: "Пробка: 🛑 Стоим",
      GO: "Пробка: 🟢 ПОЕХАЛИ!"
    };
    ui.trafficText.textContent = tMap[objStatus.trafficState] || "Пробка: --";

    // 3. Звук и голос
    const beepOn = ui.chkSound.checked;
    const voiceOn = ui.chkVoice.checked;

    if (objStatus.collisionDanger) {
      ui.badge.textContent = objStatus.personDanger ? "🚨 ВНИМАНИЕ! ПЕШЕХОД!" : "🚨 ОПАСНОЕ СБЛИЖЕНИЕ!";
      ui.badge.className = "badge badge-danger";
      adasAudio.triggerCollision(beepOn, voiceOn, objStatus.personDanger);
    } else if (laneStatus.departure) {
      ui.badge.textContent = "⚠️ СМЕЩЕНИЕ С ПОЛОСЫ!";
      ui.badge.className = "badge badge-warn";
      adasAudio.triggerLaneDeparture(beepOn, voiceOn);
    } else if (objStatus.trafficState === "GO") {
      ui.badge.textContent = "🟢 ВПЕРЕДИ ПОЕХАЛИ!";
      ui.badge.className = "badge badge-safe";
      adasAudio.triggerTrafficGo(beepOn, voiceOn);
    } else {
      if (objStatus.detectedSign) {
        adasAudio.triggerSign(objStatus.detectedSign, voiceOn);
      }
      ui.badge.textContent = "✅ Дорога под контролем";
      ui.badge.className = "badge badge-safe";
    }
  }

  requestAnimationFrame(loop);
}

(async function init() {
  await objectDetector.init();
  ui.badge.textContent = "Готов к поездке";
  ui.startBtn.disabled = false;
})();
