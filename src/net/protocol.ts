import type { PlayerInput } from "../game/input";
import type { Snapshot } from "./snapshot";

/*
 * Messages between the host and the players who join. Every player connects only to the host (a star),
 * and the host's game is the real one: joiners send their inputs and draw the host's snapshots.
 */

/** Room codes avoid letters and digits that are easy to mix up (0/O, 1/I/L). */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 4;
/** Prefix on the PeerJS id, so our codes don't clash with other apps on the public signalling server. */
const PEER_PREFIX = "friendslop-construction-v1-";

export function randomRoomCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return code;
}

/** Tidy up what someone typed or pasted: upper case, no spaces or dashes. Null if it can't be a code. */
export function normalizeRoomCode(text: string): string | null {
  const code = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== CODE_LENGTH) return null;
  return [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

export function peerIdForCode(code: string): string {
  return PEER_PREFIX + code;
}

export interface PlayerInfo {
  id: string;
  name: string;
  /** Character model; always a real one by now (a "random" pick is made before joining). */
  character: string;
}

/** The host's game setup, as sent to everyone. */
export interface RoomSettings {
  levelId: string;
  /** Seconds, or null for no limit. */
  timeLimit: number | null;
  drawingSets: number;
  maxCrew: number;
}

export type Phase = "lobby" | "playing";

/** Joiner → host. */
export type ClientMessage =
  | { type: "hello"; name: string; character: string }
  /** Sent every tick: what the joiner is pressing, and their body's pose (they simulate it themselves). */
  | { type: "input"; round: number; input: PlayerInput; pose: number[] };

/** Host → joiner. */
export type HostMessage =
  | { type: "welcome"; id: string }
  | { type: "reject"; reason: string }
  /** Who's in the room and the settings; also how everyone is sent back to the lobby after a game. */
  | { type: "lobby"; phase: Phase; players: PlayerInfo[]; settings: RoomSettings }
  /** A new round: everyone in `players` loads the level and spawns in this order. */
  | { type: "start"; round: number; players: PlayerInfo[]; settings: RoomSettings }
  | Snapshot;
