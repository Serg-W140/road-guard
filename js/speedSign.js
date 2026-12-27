const VALID_LIMITS = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130];

export class SpeedSignReader {
  constructor() {
    this.worker = null;
    this.isBusy = false;
    this.lastScanTime = 0;
    this.currentLimit = null;
    this.offCanvas = document.createElement("canvas");
    this.offCtx = this.offCanvas.getContext("2d", { willReadFrequently: true });
  }

  async init() {
    if (!window.Tesseract) return;
    this.worker = await window.Tesseract.createWorker("eng", 1, {
      workerPath: "./vendor/worker.min.js",
      corePath: "./vendor/tesseract-core.wasm.js",
      langPath: "./vendor",
      cacheMethod: "none"
    });
    // Разрешаем распознавать только цифры — это ускоряет работу в 5 раз!
    await this.worker.setParameters({
      tessedit_char_whitelist: "0123456789"
    });
  }

  // Ищем область с красной окантовкой знака в правой и верхней части кадра
  findRedSignRegion(video) {
    const w = 160;
    const h = 120;
    this.offCanvas.width = w;
    this.offCanvas.height = h;
    this.offCtx.drawImage(video, 0, 0, w, h);

    const data = this.offCtx.getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = 0, maxY = 0, redPixels = 0;

    // Сканируем верхнюю половину кадра (где висят знаки)
    for (let y = 5; y < h * 0.65; y++) {
      for (let x = w * 0.35; x < w - 5; x++) {
        const i = (y * w + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];

        // Ярко-красный цвет каймы знака
        if (r > 150 && g < 75 && b < 75 && r > g * 2) {
          redPixels++;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    const boxW = maxX - minX;
    const boxH = maxY - minY;
    // Проверяем, что пятно похоже на круг/квадрат разумного размера
    if (redPixels > 18 && boxW > 10 && boxH > 10 && Math.abs(boxW - boxH) < 15) {
      const scaleX = video.videoWidth / w;
      const scaleY = video.videoHeight / h;
      return {
        x: minX * scaleX,
        y: minY * scaleY,
        w: boxW * scaleX,
        h: boxH * scaleY
      };
    }
    return null;
  }

  async scan(video, ctx, now) {
    if (!this.worker || this.isBusy || now - this.lastScanTime < 1200) return this.currentLimit;

    const region = this.findRedSignRegion(video);
    if (!region) return this.currentLimit;

    // Рисуем рамку вокруг найденного красного знака
    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 3;
    ctx.strokeRect(region.x, region.y, region.w, region.h);

    this.isBusy = true;
    this.lastScanTime = now;

    try {
      // Вырезаем внутреннюю часть знака (без красной каймы, чтобы она не мешала OCR)
      const padX = region.w * 0.18;
      const padY = region.h * 0.18;
      const cropCanvas = document.createElement("canvas");
      cropCanvas.width = 100;
      cropCanvas.height = 100;
      const cropCtx = cropCanvas.getContext("2d");

      // Повышаем контраст для четкого чтения цифр
      cropCtx.filter = "grayscale(100%) contrast(200%)";
      cropCtx.drawImage(
        video,
        region.x + padX, region.y + padY, region.w - padX * 2, region.h - padY * 2,
        0, 0, 100, 100
      );

      const { data: { text } } = await this.worker.recognize(cropCanvas);
      const parsed = parseInt(text.replace(/\D/g, ""), 10);

      if (VALID_LIMITS.includes(parsed)) {
        this.currentLimit = parsed;
      }
    } catch (e) {
      // Игнорируем ошибки единичного кадра
    } finally {
      this.isBusy = false;
    }

    return this.currentLimit;
  }
}
