const FIXED_DT = 1 / 60;
const MAX_STEPS = 5;

/**
 * 固定步长逻辑 + 可变帧率渲染。
 * 逻辑永远以 1/60 秒推进，避免不同刷新率下数值漂移。
 */
export function createLoop(
  step: (dt: number) => void,
  render: (alpha: number) => void,
): { stop: () => void } {
  let last = performance.now();
  let acc = 0;
  let running = true;

  const frame = (now: number) => {
    if (!running) return;
    let delta = (now - last) / 1000;
    last = now;
    if (delta > 0.25) delta = 0.25; // 切后台回来不补帧

    acc += delta;
    let steps = 0;
    while (acc >= FIXED_DT && steps < MAX_STEPS) {
      step(FIXED_DT);
      acc -= FIXED_DT;
      steps += 1;
    }
    if (steps === MAX_STEPS) acc = 0;

    render(acc / FIXED_DT);
    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
  return {
    stop: () => {
      running = false;
    },
  };
}
