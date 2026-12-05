export class SaveTracker {
  private change = 0;
  private persisted = -1;
  private connection = 0;
  private pending = new Map<string, { change: number; connection: number }>();
  get saved() {
    return this.persisted === this.change;
  }
  edit() {
    this.change++;
  }
  reconnect() {
    this.connection++;
    this.persisted = -1;
    this.pending.clear();
  }
  request() {
    const id = crypto.randomUUID();
    this.pending.set(id, { change: this.change, connection: this.connection });
    return id;
  }
  acknowledge(id: string) {
    const request = this.pending.get(id);
    this.pending.delete(id);
    if (request?.connection === this.connection)
      this.persisted = Math.max(this.persisted, request.change);
  }
}
