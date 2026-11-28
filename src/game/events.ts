/**
 * 最小事件总线：把「击杀 / 命中 / 受伤 / 渡劫 / 升级 / 拾取 / 进货 / 购买」这些
 * 触发点从主循环里抽出来，道具与道体特性挂在上面，而不是继续往 world 里塞 if。
 *
 * 设计刻意保持极简：同步派发、无优先级、无一次性消费；订阅时带 tag，换局时按 tag 整组摘掉。
 */
export type GameEventName =
  | "waveStart"
  | "waveEnd"
  | "levelUp"
  | "kill"
  | "hit"
  | "takeDamage"
  | "pickup"
  | "shopRefresh"
  | "buy";

export type GameEventHandler = (payload: any) => void;

interface Sub {
  id: number;
  fn: GameEventHandler;
  tag?: string;
}

export class EventBus {
  private subs = new Map<GameEventName, Sub[]>();
  private nextId = 1;

  on(name: GameEventName, fn: GameEventHandler, tag?: string): number {
    const id = this.nextId++;
    const list = this.subs.get(name) ?? [];
    list.push({ id, fn, tag });
    this.subs.set(name, list);
    return id;
  }

  off(id: number): void {
    for (const [name, list] of this.subs) {
      const i = list.findIndex((s) => s.id === id);
      if (i >= 0) {
        list.splice(i, 1);
        if (!list.length) this.subs.delete(name);
      }
    }
  }

  /** 按 tag 整组摘除（换局 / 道具被移除时用） */
  offTag(tag: string): void {
    for (const [name, list] of this.subs) {
      const keep = list.filter((s) => s.tag !== tag);
      if (keep.length) this.subs.set(name, keep);
      else this.subs.delete(name);
    }
  }

  emit(name: GameEventName, payload: any = {}): void {
    const list = this.subs.get(name);
    if (!list) return;
    // 复制一份再派发：处理器里注册/注销订阅不会打断本次派发
    for (const s of [...list]) s.fn(payload);
  }

  count(name: GameEventName): number {
    return this.subs.get(name)?.length ?? 0;
  }

  clear(): void {
    this.subs.clear();
  }
}
