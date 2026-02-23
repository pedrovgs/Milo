import { MiloMessage } from "./types.ts";

export class MessageQueue {
  private queue: MiloMessage[] = [];
  private listeners: Array<(msg: MiloMessage) => void> = [];

  push(msg: MiloMessage): void {
    this.queue.push(msg);
    for (const listener of this.listeners) {
      listener(msg);
    }
  }

  onMessage(listener: (msg: MiloMessage) => void): void {
    this.listeners.push(listener);
  }

  get length(): number {
    return this.queue.length;
  }

  shift(): MiloMessage | undefined {
    return this.queue.shift();
  }
}
