import { ADAS_URLS, CATEGORIES, LABELS_RU } from "./config.js";

export class RoadObjectDetector {
  constructor() {
    this.detector = null;
    // Переменные для трекинга пробки (Stop & Go)
    this.leadCarHistory = [];
    this.isStoppedBehindCar = false;
    this.lockedCarHeight = 0;
    this.goAlertActiveUntil = 0;
  }

  async init() {
    const { ObjectDetector, FilesetResolver } = await import(ADAS_URLS.MODULE);
    const vision = await FilesetResolver.forVisionTasks(ADAS_URLS.WASM);

    this.detector = await ObjectDetector.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: ADAS_URLS.MODEL,
        delegate: "GPU"
      },
      scoreThreshold: 0.55,
      maxResults: 5,
      runningMode: "VIDEO"
    });
  }

  detect(video, timestamp) {
    if (!this.detector) return [];
    const result = this.detector.detectForVideo(video, timestamp);
    return result.detections || [];
  }

  // Логика пробки (Stop & Go)
  updateTrafficTracker(leadCarHeightPct, now) {
    if (!leadCarHeightPct) {
      // Если машина пропала из кадра после стоянки — она точно уехала!
      if (this.isStoppedBehindCar) {
        this.isStoppedBehindCar = false;
        this.goAlertActiveUntil = now + 2500;
      }
      this.leadCarHistory = [];
      return now < this.goAlertActiveUntil ? "GO" : "NONE";
    }

    this.leadCarHistory.push({ t: now, h: leadCarHeightPct });
    // Храним историю за последние 3 секунды
    this.leadCarHistory = this.leadCarHistory.filter((item) => now - item.t <= 3000);

    if (!this.isStoppedBehindCar) {
      // Проверяем, стоит ли машина перед нами неподвижно хотя бы 2.2 секунды
      if (this.leadCarHistory.length >= 6) {
        const oldest = this.leadCarHistory[0];
        if (now - oldest.t >= 2200) {
          const heights = this.leadCarHistory.map((i) => i.h);
          const diff = Math.max(...heights) - Math.min(...heights);
          // Если размер почти не менялся (< 2.5%) и машина близко (> 22% экрана)
          if (diff < 2.5 && leadCarHeightPct > 22) {
            this.isStoppedBehindCar = true;
            this.lockedCarHeight = leadCarHeightPct;
          }
        }
      }
      return "TRACKING";
    } else {
      // Мы стоим в пробке за машиной. Проверяем, не отъехала ли она вперед (уменьшилась на 22% от своего размера)
      if (leadCarHeightPct < this.lockedCarHeight * 0.78) {
        this.isStoppedBehindCar = false;
        this.leadCarHistory = [];
        this.goAlertActiveUntil = now + 2500;
        return "GO";
      }
      return "STOPPED";
    }
  }

  drawAndEvaluate(detections, ctx, videoW, videoH, options, now) {
    let collisionDanger = false;
    let personDanger = false;
    let detectedSign = null;
    let count = 0;
    let centerLeadCarHeight = null;

    detections.forEach((det) => {
      const cat = det.categories[0];
      const name = cat.categoryName;

      const isVehicle = CATEGORIES.VEHICLES.includes(name);
      const isPerson = CATEGORIES.PEDESTRIANS.includes(name);
      const isVehicleOrPerson = isVehicle || isPerson;
      const isSign = CATEGORIES.SIGNS.includes(name);

      if (isVehicleOrPerson && !options.detectVehicles && !options.detectTraffic) return;
      if (isSign && !options.detectSigns) return;
      if (!isVehicleOrPerson && !isSign) return;

      count++;
      const box = det.boundingBox;
      const centerX = (box.originX + box.width / 2) / videoW;
      const heightRatio = (box.height / videoH) * 100;

      // Запоминаем самую крупную машину строго по центру для трекера пробки
      if (isVehicle && centerX > 0.35 && centerX < 0.65) {
        if (!centerLeadCarHeight || heightRatio > centerLeadCarHeight) {
          centerLeadCarHeight = heightRatio;
        }
      }

      const inCenterLane = centerX > 0.25 && centerX < 0.75;
      const isTooClose = options.detectVehicles && isVehicleOrPerson && inCenterLane && heightRatio >= options.dangerThresholdPct;

      if (isTooClose) {
        collisionDanger = true;
        if (isPerson) personDanger = true;
      }

      if (isSign && options.detectSigns && heightRatio > 6) {
        detectedSign = LABELS_RU[name] || name;
      }

      let color = "#3b82f6";
      if (isVehicleOrPerson) color = isTooClose ? "#ef4444" : "#10b981";
      if (isPerson) color = isTooClose ? "#ef4444" : "#f59e0b";

      ctx.strokeStyle = color;
      ctx.lineWidth = isTooClose ? 4 : 2;
      ctx.strokeRect(box.originX, box.originY, box.width, box.height);

      const label = `${LABELS_RU[name] || name} ${Math.round(cat.score * 100)}%`;
      ctx.fillStyle = color;
      ctx.fillRect(box.originX, box.originY - 22, ctx.measureText(label).width + 10, 22);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 13px sans-serif";
      ctx.fillText(label, box.originX + 5, box.originY - 6);
    });

    const trafficState = options.detectTraffic
      ? this.updateTrafficTracker(centerLeadCarHeight, now)
      : "OFF";

    return { count, collisionDanger, personDanger, detectedSign, trafficState };
  }
}
