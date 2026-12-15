import type { Link, Room } from "./transport";

/*
 * An in-memory stand-in for the PeerJS transport, for tests: messages are delivered straight away (fast
 * ones too) after a JSON round trip, the same as the real thing serializes them.
 */

class LoopbackLink<Out, In> implements Link<Out, In> {
  onMessage: (message: In) => void = () => {};
  onClose: () => void = () => {};
  other: LoopbackLink<In, Out> | null = null;
  private closed = false;

  send(message: Out): void {
    if (!this.closed) this.other?.onMessage(JSON.parse(JSON.stringify(message)) as Out);
  }

  sendFast(message: Out): void {
    this.send(message);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose();
    this.other?.close();
  }
}

export class LoopbackRoom<Out, In> implements Room<Out, In> {
  onLink: (link: Link<Out, In>) => void = () => {};
  closed = false;

  constructor(readonly code = "TEST") {}

  /** A joiner connects: returns the joiner's end, and hands the host its end. */
  connect(): Link<In, Out> {
    const hostEnd = new LoopbackLink<Out, In>();
    const joinerEnd = new LoopbackLink<In, Out>();
    hostEnd.other = joinerEnd;
    joinerEnd.other = hostEnd;
    this.onLink(hostEnd);
    return joinerEnd;
  }

  close(): void {
    this.closed = true;
  }
}
