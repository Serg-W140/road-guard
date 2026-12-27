export class LaneDetector {
  constructor() {
    this.offCanvas = document.createElement("canvas");
    this.offCtx = this.offCanvas.getContext("2d", { willReadFrequently: true });
  }

  // Визуальный прицел для ровной установки телефона на стекле
  drawCalibrationGrid(ctx, drawWidth, drawHeight) {
    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);

    // 1. Центральная вертикальная ось (центр автомобиля)
    const centerX = drawWidth / 2;
    ctx.beginPath();
    ctx.moveTo(centerX, drawHeight * 0.45);
    ctx.lineTo(centerX, drawHeight * 0.90);
    ctx.stroke();

    // 2. Линия горизонта (совместить с горизонтом дороги)
    const horizonY = drawHeight * 0.58;
    ctx.beginPath();
    ctx.moveTo(drawWidth * 0.15, horizonY);
    ctx.lineTo(drawWidth * 0.85, horizonY);
    ctx.stroke();

    // 3. Зона сканирования разметки (трапеция перед капотом)
    const zoneTop = drawHeight * 0.65;
    const zoneBottom = drawHeight * 0.85;
    ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
    ctx.setLineDash([]);
    ctx.beginPath();
    // Верхняя граница зоны
    ctx.moveTo(drawWidth * 0.25, zoneTop);
    ctx.lineTo(drawWidth * 0.75, zoneTop);
    // Правый край коридора
    ctx.lineTo(drawWidth * 0.92, zoneBottom);
    // Нижняя граница (край капота должен быть ниже этой линии!)
    ctx.lineTo(drawWidth * 0.08, zoneBottom);
    ctx.closePath();
    ctx.stroke();

    // Подсказка мелким шрифтом у нижней границы
    ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
    ctx.font = "11px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("▲ Капот должен быть ниже этой линии ▲", centerX, zoneBottom + 14);

    ctx.restore();
  }

  detect(video, ctx, drawWidth, drawHeight) {
    const w = 160;
    const h = 40;
    this.offCanvas.width = w;
    this.offCanvas.height = h;

    const srcY = video.videoHeight * 0.65;
    const srcH = video.videoHeight * 0.20;
    this.offCtx.drawImage(video, 0, srcY, video.videoWidth, srcH, 0, 0, w, h);

    const imgData = this.offCtx.getImageData(0, 0, w, h).data;
    let leftPoints = [];
    let rightPoints = [];

    for (let y = 0; y < h; y += 2) {
      for (let x = 10; x < w - 10; x++) {
        const idx = (y * w + x) * 4;
        const r = imgData[idx];
        const g = imgData[idx + 1];
        const b = imgData[idx + 2];

        const isWhite = r > 195 && g > 195 && b > 195;
        const isYellow = r > 185 && g > 175 && b < 125;

        if (isWhite || isYellow) {
          if (x < w * 0.45) leftPoints.push(x);
          else if (x > w * 0.55) rightPoints.push(x);
        }
      }
    }

    const leftX = leftPoints.length > 8 ? leftPoints.reduce((a, b) => a + b, 0) / leftPoints.length : null;
    const rightX = rightPoints.length > 8 ? rightPoints.reduce((a, b) => a + b, 0) / rightPoints.length : null;

    let departure = false;

    const zoneTop = drawHeight * 0.65;
    const zoneBottom = drawHeight * 0.85;
    ctx.lineWidth = 4;

    if (leftX !== null) {
      const screenLeftX = (leftX / w) * drawWidth;
      if (leftX > w * 0.34) departure = true;
      ctx.strokeStyle = departure ? "#ef4444" : "#10b981";
      ctx.beginPath();
      ctx.moveTo(screenLeftX, zoneBottom);
      ctx.lineTo(screenLeftX + drawWidth * 0.08, zoneTop);
      ctx.stroke();
    }

    if (rightX !== null) {
      const screenRightX = (rightX / w) * drawWidth;
      if (rightX < w * 0.66) departure = true;
      ctx.strokeStyle = departure ? "#ef4444" : "#10b981";
      ctx.beginPath();
      ctx.moveTo(screenRightX, zoneBottom);
      ctx.lineTo(screenRightX - drawWidth * 0.08, zoneTop);
      ctx.stroke();
    }

    return {
      detected: leftX !== null || rightX !== null,
      departure
    };
  }
}
