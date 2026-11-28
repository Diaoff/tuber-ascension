/**
 * 键盘 + 触摸虚拟摇杆。
 * 鼠标不触发摇杆，避免桌面端误触。
 */
export class Input {
  private keys = new Set<string>();
  private stick = { active: false, ox: 0, oy: 0, dx: 0, dy: 0 };
  private pointerId = -1;

  /** 供渲染层读取的摇杆视觉状态 */
  readonly stickVisual = { active: false, ox: 0, oy: 0, dx: 0, dy: 0 };

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", this.onKeyDown, { passive: false });
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (
      k === "arrowup" ||
      k === "arrowdown" ||
      k === "arrowleft" ||
      k === "arrowright" ||
      k === " "
    ) {
      e.preventDefault();
    }
    this.keys.add(k);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private onBlur = () => {
    this.keys.clear();
    this.stick.active = false;
    this.stickVisual.active = false;
  };

  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return;
    if (this.pointerId !== -1) return;
    this.pointerId = e.pointerId;
    this.stick.active = true;
    this.stick.ox = e.clientX;
    this.stick.oy = e.clientY;
    this.stick.dx = 0;
    this.stick.dy = 0;
    // 合成事件（测试脚本）与个别浏览器会拒绝 capture，不让它打断摇杆
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* 忽略 */
    }
    Object.assign(this.stickVisual, this.stick);
  };

  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) return;
    const MAX = 58;
    let dx = e.clientX - this.stick.ox;
    let dy = e.clientY - this.stick.oy;
    const len = Math.hypot(dx, dy);
    if (len > MAX) {
      dx = (dx / len) * MAX;
      dy = (dy / len) * MAX;
    }
    this.stick.dx = dx;
    this.stick.dy = dy;
    Object.assign(this.stickVisual, this.stick);
  };

  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = -1;
    this.stick.active = false;
    this.stick.dx = 0;
    this.stick.dy = 0;
    this.stickVisual.active = false;
  };

  /** 归一化后的移动方向，长度不超过 1。 */
  dir(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.keys.has("a") || this.keys.has("arrowleft")) x -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) x += 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) y -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) y += 1;

    if (this.stick.active) {
      const MAX = 58;
      const dead = 0.16;
      const nx = this.stick.dx / MAX;
      const ny = this.stick.dy / MAX;
      const mag = Math.hypot(nx, ny);
      if (mag > dead) {
        x += nx / mag * Math.min(1, mag);
        y += ny / mag * Math.min(1, mag);
      }
    }

    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }
}
