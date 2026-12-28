import { PROFILES, loadAdasSettings, saveAdasSettings } from "./config.js";

import { adasAudio } from "./audio.js";
import { LaneDetector } from "./lane.js";
import { RoadObjectDetector } from "./objects.js";
import { SpeedSignReader } from "./speedSign.js";
import { ObdClient } from "./obd.js";
const obdClient = new ObdClient();


const ui = {
  video: document.getElementById("webcam"),
  canvas: document.getElementById("overlay"),
  ctx: document.getElementById("overlay").getContext("2d"),
  speedVal: document.getElementById("speed-val"),
  speedLimitSign: document.getElementById("speed-limit-sign"),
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
  saveClipBtn: document.getElementById("save-clip-btn"),
  chkDvr: document.getElementById("chk-dvr"),
  cameraWrapper: document.querySelector(".camera-wrapper"),
  chkVideo: document.getElementById("chk-video"),
  toggleSettingsBtn: document.getElementById("toggle-settings-btn"),
  collapsibleSettings: document.getElementById("collapsible-settings"),
  chkGpsLock: document.getElementById("chk-gps-lock"),
  minSpeedSlider: document.getElementById("min-speed-slider"),
  minSpeedVal: document.getElementById("min-speed-val"),
  obdBtn: document.getElementById("obd-btn"),
  chkObdHud: document.getElementById("chk-obd-hud"),
  obdSpeedBox: document.getElementById("obd-speed-box"),
  obdSpeedVal: document.getElementById("obd-speed-val"),
  obdFuelBox: document.getElementById("obd-fuel-box"),
  obdFuelVal: document.getElementById("obd-fuel-val"),
  obdFuelUnit: document.getElementById("obd-fuel-unit"),
};

const state = {
  isRunning: false,
  stream: null,
  lastTime: 0,
  recorder: null,
  videoChunks: [],
  currentSpeedKmh: null,
  gpsWatchId: null
};

function saveCurrentUI() {
  saveAdasSettings({
    lane: ui.chkLane.checked,
    vehicles: ui.chkVehicles.checked,
    traffic: ui.chkTraffic.checked,
    signs: ui.chkSigns.checked,
    sound: ui.chkSound.checked,
    voice: ui.chkVoice.checked,
    dvr: ui.chkDvr.checked,
    video: ui.chkVideo.checked,
    gpsLock: ui.chkGpsLock.checked,
    minSpeed: ui.minSpeedSlider.value,
    dist: ui.distSlider.value,
    profile: ui.profileSelect.value,
    collapsed: ui.collapsibleSettings.classList.contains("collapsed")
  });
}

function restoreSavedUI() {
  const s = loadAdasSettings();
  if (Object.keys(s).length === 0) return;

  if (typeof s.lane === "boolean") ui.chkLane.checked = s.lane;
  if (typeof s.vehicles === "boolean") ui.chkVehicles.checked = s.vehicles;
  if (typeof s.traffic === "boolean") ui.chkTraffic.checked = s.traffic;
  if (typeof s.signs === "boolean") ui.chkSigns.checked = s.signs;
  if (typeof s.sound === "boolean") ui.chkSound.checked = s.sound;
  if (typeof s.voice === "boolean") ui.chkVoice.checked = s.voice;
  if (typeof s.dvr === "boolean") ui.chkDvr.checked = s.dvr;
  if (typeof s.video === "boolean") {
    ui.chkVideo.checked = s.video;
    ui.cameraWrapper.classList.toggle("video-hidden", !s.video);
  }
  if (typeof s.gpsLock === "boolean") ui.chkGpsLock.checked = s.gpsLock;

  if (s.minSpeed !== undefined) {
    ui.minSpeedSlider.value = s.minSpeed;
    ui.minSpeedVal.textContent = s.minSpeed;
  }
  if (s.dist !== undefined) {
    ui.distSlider.value = s.dist;
    ui.distVal.textContent = s.dist;
  }
  if (s.profile && PROFILES[s.profile]) {
    ui.profileSelect.value = s.profile;
  }
  if (s.collapsed) {
    ui.collapsibleSettings.classList.add("collapsed");
    ui.toggleSettingsBtn.textContent = "🔼 Настройки";
  }
}

function updateObdBoxesVisibility() {
  const show = obdClient.isConnected && ui.chkObdHud.checked;
  ui.obdSpeedBox.classList.toggle("hidden", !show);
  ui.obdFuelBox.classList.toggle("hidden", !show);
}

ui.chkObdHud.addEventListener("change", () => {
  updateObdBoxesVisibility();
  saveCurrentUI();
});

ui.obdBtn.onclick = async () => {
  if (obdClient.isConnected) {
    obdClient.disconnect();
    return;
  }
  try {
    ui.obdBtn.textContent = "⏳ Поиск...";
    await obdClient.connect((connected) => {
      ui.obdBtn.textContent = connected ? "✅ OBD ОК" : "🔌 OBD-II";
      updateObdBoxesVisibility();
    });
  } catch (err) {
    alert("Ошибка OBD: " + err.message);
    ui.obdBtn.textContent = "🔌 OBD-II";
  }
};

// Вешаем автосохранение на все элементы управления
function bindSettingsAutoSave() {
  const checkboxes = [
    ui.chkLane, ui.chkVehicles, ui.chkTraffic, ui.chkSigns,
    ui.chkSound, ui.chkVoice, ui.chkDvr, ui.chkVideo, ui.chkGpsLock
  ];
  checkboxes.forEach((el) => {
    if (el) el.addEventListener("change", saveCurrentUI);
  });

  ui.minSpeedSlider.addEventListener("input", () => {
    ui.minSpeedVal.textContent = ui.minSpeedSlider.value;
    saveCurrentUI();
  });

  ui.distSlider.addEventListener("input", () => {
    ui.distVal.textContent = ui.distSlider.value;
    saveCurrentUI();
  });

  ui.profileSelect.addEventListener("change", saveCurrentUI);

  ui.toggleSettingsBtn.onclick = () => {
    const isCollapsed = ui.collapsibleSettings.classList.toggle("collapsed");
    ui.toggleSettingsBtn.textContent = isCollapsed ? "🔼 Настройки" : "🔽 Свернуть настройки";
    saveCurrentUI();
  };
}

// Запускаем восстановление и автосохранение сразу при загрузке страницы
restoreSavedUI();
bindSettingsAutoSave();


ui.toggleSettingsBtn.onclick = () => {
  const isCollapsed = ui.collapsibleSettings.classList.toggle("collapsed");
  ui.toggleSettingsBtn.textContent = isCollapsed ? "🔼 Настройки" : "🔽 Свернуть настройки";
};

ui.minSpeedSlider.oninput = (e) => {
  ui.minSpeedVal.textContent = e.target.value;
};

const laneDetector = new LaneDetector();
const objectDetector = new RoadObjectDetector();
const speedSignReader = new SpeedSignReader();

ui.distSlider.oninput = (e) => {
  ui.distVal.textContent = e.target.value;
};

// Сброс текущего знака ограничения скорости по нажатию на него на экране
ui.speedLimitSign.onclick = () => {
  speedSignReader.currentLimit = null;
  ui.speedLimitSign.textContent = "--";
  ui.speedLimitSign.classList.add("hidden");
};

ui.chkVideo.onchange = () => {
  ui.cameraWrapper.classList.toggle("video-hidden", !ui.chkVideo.checked);
};


// --- GPS-СПИДОМЕТР ---
function startGpsTracker() {
  if (!("geolocation" in navigator)) return;
  state.gpsWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      if (pos.coords.speed !== null && !Number.isNaN(pos.coords.speed)) {
        const kmh = Math.round(pos.coords.speed * 3.6);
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

// --- ВИДЕОРЕГИСТРАТОР (DVR-БУФЕР НА 30 СЕК) ---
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
  } catch (err) {
     console.warn("DVR не поддерживается:", err);
  }
}

function stopDvrBuffer() {
  if (state.recorder && state.recorder.state !== "inactive") {
    state.recorder.stop();
  }
  state.recorder = null;
  state.videoChunks = [];
  ui.saveClipBtn.disabled = true;
}

// Переключение тумблера "Регистратор" прямо во время работы
ui.chkDvr.onchange = () => {
  if (!state.isRunning || !state.stream) return;
  if (ui.chkDvr.checked) {
    startDvrBuffer(state.stream);
  } else {
    stopDvrBuffer();
  }
};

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

// --- ГЛАВНАЯ КНОПКА СТАРТ / СТОП ---
ui.startBtn.onclick = async () => {
  // Если система уже работает — останавливаем всё
  if (state.isRunning) {
    state.isRunning = false;
    stopGpsTracker();
    stopDvrBuffer();

    if (state.stream) {
      state.stream.getTracks().forEach((t) => t.stop());
      state.stream = null;
    }

    ui.ctx.clearRect(0, 0, ui.canvas.width, ui.canvas.height);
    ui.startBtn.textContent = "▶ Старт ADAS";
    ui.startBtn.classList.replace("btn-danger", "btn-primary");
    ui.badge.textContent = "⏸ На паузе";
    ui.badge.className = "badge badge-init";
    return;
  }

  // Если на паузе — запускаем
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

    // Запускаем запись видео только если включен тумблер DVR
    if (ui.chkDvr.checked) {
      startDvrBuffer(stream);
    }

    loop();
  };
};

// --- ГЛАВНЫЙ ЦИКЛ ADAS ---
async function loop() {
  if (!state.isRunning) return;

  const now = performance.now();
  const prof = PROFILES[ui.profileSelect.value];

  if (now - state.lastTime >= prof.FRAME_INTERVAL_MS) {
    const fps = Math.round(1000 / (now - state.lastTime));
    state.lastTime = now;
    ui.fpsText.textContent = `FPS: ${fps}`;

    // Очищаем канвас только если включено отображение видео
    const showGraphics = ui.chkVideo.checked;
    if (showGraphics) {
      ui.canvas.width = ui.video.videoWidth;
      ui.canvas.height = ui.video.videoHeight;
      ui.ctx.clearRect(0, 0, ui.canvas.width, ui.canvas.height);
    }

    // 1. Обновляем виджеты OBD-II и определяем главную скорость для логики ADAS
    if (obdClient.isConnected) {
      ui.obdSpeedVal.textContent = obdClient.speedKmh !== null ? obdClient.speedKmh : "--";
      ui.obdFuelVal.textContent = obdClient.fuelRate !== null ? obdClient.fuelRate : "--";
      ui.obdFuelUnit.textContent = obdClient.fuelUnit;
    }

    // Если OBD подключён — берём точную скорость с колёс, иначе используем GPS
    const effectiveSpeed = (obdClient.isConnected && obdClient.speedKmh !== null)
      ? obdClient.speedKmh
      : state.currentSpeedKmh;

    let laneStatus = { detected: false, departure: false };
    let objStatus = { count: 0, collisionDanger: false, personDanger: false, detectedSign: null, trafficState: "OFF" };
    let signLimit = null;

    // 2. Контроль полосы и калибровочный прицел
    const minLaneSpeed = parseInt(ui.minSpeedSlider.value, 10);
    const useGpsLock = ui.chkGpsLock.checked;
    const speedAllowsLane = !useGpsLock || effectiveSpeed === null || effectiveSpeed >= minLaneSpeed;

    if (!ui.chkLane.checked) {
      ui.laneText.textContent = "Полоса: Выкл";
    } else {
      if (showGraphics) {
        laneDetector.drawCalibrationGrid(ui.ctx, ui.canvas.width, ui.canvas.height);
      }
      if (!speedAllowsLane) {
        ui.laneText.textContent = `Полоса: Ожид. (<${minLaneSpeed} км/ч)`;
      } else {
        laneStatus = laneDetector.detect(ui.video, ui.ctx, ui.canvas.width, ui.canvas.height);
        ui.laneText.textContent = laneStatus.departure
          ? "Полоса: ⚠️ УХОД!"
          : laneStatus.detected ? "Полоса: ✅ ОК" : "Полоса: Поиск...";
      }
    }

    // 3. Детекция машин, пешеходов, светофоров и пробки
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

    // 4. Чтение знаков ограничения скорости (OCR)
    if (ui.chkSigns.checked) {
      signLimit = await speedSignReader.scan(ui.video, ui.ctx, now);
      if (signLimit) {
        ui.speedLimitSign.textContent = signLimit;
        ui.speedLimitSign.classList.remove("hidden");
      }
    } else {
      ui.speedLimitSign.classList.add("hidden");
    }

    const tMap = {
      OFF: "Пробка: Выкл",
      NONE: "Пробка: Свободно",
      TRACKING: "Пробка: Слежение...",
      STOPPED: "Пробка: 🛑 Стоим",
      GO: "Пробка: 🟢 ПОЕХАЛИ!"
    };
    ui.trafficText.textContent = tMap[objStatus.trafficState] || "Пробка: --";

    // 5. Приоритеты звуковых и голосовых оповещений
    const beepOn = ui.chkSound.checked;
    const voiceOn = ui.chkVoice.checked;
    const isSpeeding = ui.chkSigns.checked && signLimit && effectiveSpeed !== null && effectiveSpeed > (signLimit + 5);

    if (objStatus.collisionDanger) {
      ui.badge.textContent = objStatus.personDanger ? "🚨 ВНИМАНИЕ! ПЕШЕХОД!" : "🚨 ОПАСНОЕ СБЛИЖЕНИЕ!";
      ui.badge.className = "badge badge-danger";
      adasAudio.triggerCollision(beepOn, voiceOn, objStatus.personDanger);
    } else if (isSpeeding) {
      ui.badge.textContent = `🚨 ПРЕВЫШЕНИЕ! ЛИМИТ ${signLimit}`;
      ui.badge.className = "badge badge-danger";
      adasAudio.triggerSpeeding(signLimit, beepOn, voiceOn);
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


// function stopDvrBuffer() {
//   if (state.recorder && state.recorder.state !== "inactive") {
//     state.recorder.stop();
//   }
//   state.recorder = null;
//   state.videoChunks = [];
//   ui.saveClipBtn.disabled = true;
// }

// Включение / выключение регистратора прямо во время работы
ui.chkDvr.onchange = () => {
  if (!state.isRunning || !state.stream) return;
  if (ui.chkDvr.checked) {
    startDvrBuffer(state.stream);
  } else {
    stopDvrBuffer();
  }
};


// --- ИНИЦИАЛИЗАЦИЯ ВСЕХ ДВИЖКОВ ИИ ---
(async function init() {
  await Promise.all([
    objectDetector.init(),
    speedSignReader.init()
  ]);
  ui.badge.textContent = "Готов к поездке";
  ui.startBtn.disabled = false;
})();
