import Peer, { type DataConnection } from "peerjs";
import { peerIdForCode, randomRoomCode } from "./protocol";

/** A connection between the host and one joiner, carrying JSON messages. */
export interface Link<Out, In> {
  /** Reliable and in order: lobby changes, starting a round. */
  send(message: Out): void;
  /** Unordered and may arrive late, for things the next message replaces anyway (snapshots, inputs). */
  sendFast(message: Out): void;
  onMessage: (message: In) => void;
  /** The other side went away, or close() was called. Fires once. */
  onClose: () => void;
  close(): void;
}

/** The host's side of a room: a code for others to join with, and a link for each who does. */
export interface Room<Out, In> {
  readonly code: string;
  onLink: (link: Link<Out, In>) => void;
  close(): void;
}

/** Give up joining if the host hasn't answered by then. */
const CONNECT_TIMEOUT_MS = 15000;
/** Codes tried before giving up on opening a room (each is very unlikely to be taken). */
const CODE_ATTEMPTS = 5;
const RELIABLE = "reliable";
const FAST = "fast";

class PeerLink<Out, In> implements Link<Out, In> {
  onMessage: (message: In) => void = () => {};
  onClose: () => void = () => {};
  private fast: DataConnection | null = null;
  private closed = false;

  constructor(
    private readonly reliable: DataConnection,
    /** Closed along with the link (a joiner's own Peer). */
    private readonly owned: Peer | null = null,
  ) {
    reliable.on("data", (data) => this.onMessage(data as In));
    reliable.on("close", () => this.shut());
    reliable.on("error", () => this.shut());
  }

  attachFast(fast: DataConnection): void {
    this.fast = fast;
    fast.on("data", (data) => this.onMessage(data as In));
  }

  send(message: Out): void {
    if (!this.closed && this.reliable.open) void this.reliable.send(message);
  }

  sendFast(message: Out): void {
    if (this.closed) return;
    // Until the fast channel is up, the reliable one will do.
    if (this.fast?.open) void this.fast.send(message);
    else this.send(message);
  }

  close(): void {
    this.shut();
  }

  private shut(): void {
    if (this.closed) return;
    this.closed = true;
    this.reliable.close();
    this.fast?.close();
    this.owned?.destroy();
    this.onClose();
  }
}

function openPeer(id?: string): Promise<Peer> {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, { debug: 1 }) : new Peer({ debug: 1 });
    peer.once("open", () => resolve(peer));
    peer.once("error", (err) => {
      peer.destroy();
      reject(err);
    });
  });
}

/** Open a room on the public PeerJS signalling server under a fresh code. */
export async function openRoom<Out, In>(): Promise<Room<Out, In>> {
  let peer: Peer | null = null;
  let code = "";
  for (let attempt = 0; !peer; attempt++) {
    code = randomRoomCode();
    try {
      peer = await openPeer(peerIdForCode(code));
    } catch (err) {
      const taken = (err as { type?: string }).type === "unavailable-id";
      if (!taken || attempt + 1 >= CODE_ATTEMPTS) throw new Error(describePeerError(err));
    }
  }
  const host = peer;

  const room: Room<Out, In> = {
    code,
    onLink: () => {},
    close: () => host.destroy(),
  };
  // Each joiner opens two connections; pair them up by the joiner's peer id.
  const links = new Map<string, PeerLink<Out, In>>();
  const waitingFast = new Map<string, DataConnection>();
  host.on("connection", (conn) => {
    conn.once("open", () => {
      if (conn.label === FAST) {
        const link = links.get(conn.peer);
        if (link) link.attachFast(conn);
        else waitingFast.set(conn.peer, conn);
        return;
      }
      const link = new PeerLink<Out, In>(conn);
      links.set(conn.peer, link);
      const fast = waitingFast.get(conn.peer);
      if (fast) {
        waitingFast.delete(conn.peer);
        link.attachFast(fast);
      }
      conn.on("close", () => links.delete(conn.peer));
      room.onLink(link);
    });
  });
  // Losing the signalling server only stops new people joining; get it back.
  host.on("disconnected", () => {
    if (!host.destroyed) host.reconnect();
  });
  return room;
}

/** Join the room with this code. Rejects with a readable message if it can't. */
export async function joinRoom<Out, In>(code: string): Promise<Link<Out, In>> {
  const peer = await openPeer().catch((err) => {
    throw new Error(describePeerError(err));
  });
  const hostId = peerIdForCode(code);
  return new Promise((resolve, reject) => {
    const fail = (message: string) => {
      clearTimeout(timer);
      peer.destroy();
      reject(new Error(message));
    };
    const timer = setTimeout(() => fail("The host didn't answer. Check the code, or try again."), CONNECT_TIMEOUT_MS);
    peer.once("error", (err) => fail(describePeerError(err)));

    const reliable = peer.connect(hostId, { label: RELIABLE, reliable: true, serialization: "json" });
    const fast = peer.connect(hostId, { label: FAST, reliable: false, serialization: "json" });
    reliable.once("open", () => {
      clearTimeout(timer);
      const link = new PeerLink<Out, In>(reliable, peer);
      if (fast.open) link.attachFast(fast);
      else fast.once("open", () => link.attachFast(fast));
      resolve(link);
    });
  });
}

function describePeerError(err: unknown): string {
  switch ((err as { type?: string }).type) {
    case "peer-unavailable":
      return "No game found with that code.";
    case "unavailable-id":
      return "Couldn't get a free room code. Try again.";
    case "network":
    case "server-error":
    case "socket-error":
    case "socket-closed":
      return "Couldn't reach the matchmaking server. Check your internet connection.";
    case "browser-incompatible":
      return "This browser can't do peer-to-peer connections.";
    default:
      return (err as Error)?.message || "Something went wrong connecting.";
  }
}
