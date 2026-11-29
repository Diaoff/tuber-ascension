const FIXED_DT = 1 / 60;
const MAX_STEPS = 5;
/** 连续炸这么多帧才认定是真的坏了；偶发一帧异常不该把整局打死 */
const MAX_ERRORS = 90;

/**
 * 固定步长逻辑 + 可变帧率渲染。
 * 逻辑永远以 1/60 秒推进，避免不同刷新率下数值漂移。
 *
 * 早前 `requestAnimationFrame(frame)` 写在 render 后面：render 抛一次异常，
 * 后面那行就永远不执行，整条 rAF 链断掉，画面停在最后一帧 ——
 * 表现就是「玩着玩着黑屏，切后台再回来也不动」。现在调度放进 finally，
 * 异常先交给 onError 报出去，循环继续跑，玩家至少不会卡死在黑屏上。
 */
export function createLoop(
  step: (dt: number) => void,
  render: (alpha: number) => void,
  opts: { onError?: (err: unknown) => void } = {},
): { stop: () => void; revive: () => void; isRunning: () => boolean } {
  let last = performance.now();
  let acc = 0;
  let running = true;
  let errors = 0;

  const schedule = () => {
    if (running) requestAnimationFrame(frame);
  };

  const frame = (now: number) => {
    if (!running) return;
    let delta = (now - last) / 1000;
    last = now;
    if (delta > 0.25) delta = 0.25; // 切后台回来不补帧
    if (!(delta >= 0)) delta = 0; // 时钟倒跳 / NaN 也别污染积分器

    acc += delta;
    let steps = 0;
    try {
      while (acc >= FIXED_DT && steps < MAX_STEPS) {
        step(FIXED_DT);
        acc -= FIXED_DT;
        steps += 1;
      }
      if (steps === MAX_STEPS) acc = 0;

      render(acc / FIXED_DT);
      errors = 0;
    } catch (err) {
      errors += 1;
      acc = 0;
      opts.onError?.(err);
      if (errors >= MAX_ERRORS) {
        running = false;
        return;
      }
    } finally {
      schedule();
    }
  };

  requestAnimationFrame(frame);
  return {
    stop: () => {
      running = false;
    },
    /** 自愈：rAF 链意外断掉（异常、页面被挂起）后重新起搏 */
    revive: () => {
      if (running) return;
      running = true;
      errors = 0;
      acc = 0;
      last = performance.now();
      requestAnimationFrame(frame);
    },
    isRunning: () => running,
  };
}
