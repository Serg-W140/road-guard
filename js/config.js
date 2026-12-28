export const PROFILES = {
  LITE: { FRAME_INTERVAL_MS: 125, WIDTH: 480, HEIGHT: 360, FPS: 15 },
  MEDIUM: { FRAME_INTERVAL_MS: 80, WIDTH: 640, HEIGHT: 480, FPS: 15 },
  HIGH: { FRAME_INTERVAL_MS: 40, WIDTH: 800, HEIGHT: 600, FPS: 25 }
};

// Минимальная скорость (км/ч), начиная с которой срабатывает контроль полосы
export const MIN_LANE_SPEED_KMH = 35;

export const ADAS_URLS = {
  MODULE: "../vendor/vision_bundle.mjs",
  WASM: "./vendor/wasm",
  MODEL: "./vendor/efficientdet_lite0.tflite"
};

// Классы объектов, которые умеет распознавать модель COCO (EfficientDet)
export const CATEGORIES = {
  VEHICLES: ["car", "truck", "bus", "motorcycle", "bicycle"],
  PEDESTRIANS: ["person"],
  SIGNS: ["traffic light", "stop sign"]
};

export const LABELS_RU = {
  car: "Авто",
  truck: "Грузовик",
  bus: "Автобус",
  motorcycle: "Мотоцикл",
  bicycle: "Велосипед",
  person: "Пешеход!",
  "traffic light": "Светофор",
  "stop sign": "Знак СТОП"
};

export function loadAdasSettings() {
  try {
    const raw = localStorage.getItem("rg_settings");
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

export function saveAdasSettings(settingsObj) {
  try {
    localStorage.setItem("rg_settings", JSON.stringify(settingsObj));
  } catch (e) {}
}

