// What the showcase's stage plays (WP-F.24): one Stage and one thing on it at a time, a library clip, a clip a recipe
// compiled (both through the gallery's ClipPlayer: posed by time, placed by their root path) or the demo graph driven
// live (drive.ts), on the character the visitor picked; play and pause, and the rate. The latest open wins: one still
// loading when another comes is dropped. Whoever listens is told when what plays changes (the panel beside the stage,
// the cards, the HUD). Every pose is the one Node gives at the same time (`hash`, @m3a/three's poseHash).
import { playable, type AnimClip, type Clip, type graph as G, type Rest } from "@m3a/core";
import type { ThreeBound } from "@m3a/three";
import { loadSets, setsIn } from "../../gallery/src/library.ts";
import { bonesHash, ClipPlayer } from "../../gallery/src/player.ts";
import type { Readback, Stage } from "../../gallery/src/stage.ts";
import { LiveGraph } from "./drive.ts";
import { showcaseLibrary } from "./library.ts";

/** What plays: a library clip, a recipe's compiled clip (by the file the tools wrote), or the live graph. */
export type Playing = { kind: "clip"; id: string } | { kind: "recipe"; id: string; path: string } | { kind: "graph"; id: string };

/** The stage's controller. */
export class Show {
  readonly stage: Stage;
  readonly graph: G.Graph;
  player: ClipPlayer | LiveGraph | null = null;
  playing: Playing | null = null;
  paused = false;
  rate = 1;
  /** The last thing that failed to open, said plainly, or null. */
  error: string | null = null;
  /** Told after what plays, the character, play or the rate changed. */
  readonly listeners: (() => void)[] = [];
  #asked = 0;
  #clips = new Map<string, AnimClip | undefined>();
  /** The clip text a recipe compiled, kept to play again on another character. */
  #made: { clip: Clip; rest: Rest } | null = null;

  constructor(stage: Stage, graph: G.Graph) {
    [this.stage, this.graph] = [stage, graph];
  }

  #changed(): void {
    for (const f of this.listeners) f();
  }

  /** Runs `load` as the newest open: false when a newer open came while it loaded; an error is kept and said. */
  async #open(what: Playing, load: (bound: ThreeBound) => Promise<ClipPlayer | LiveGraph | null>): Promise<boolean> {
    const mine = ++this.#asked;
    try {
      const bound = this.stage.bound ?? (await this.stage.setCharacter("gen-1"));
      if (!bound || mine !== this.#asked) return false;
      const player = await load(bound);
      if (!player || mine !== this.#asked) return false;
      [this.player, this.playing, this.error] = [player, what, null];
      this.show();
      this.#changed();
      return true;
    } catch (err) {
      if (mine === this.#asked) {
        this.error = (err as Error).message;
        this.#changed();
      }
      return false;
    }
  }

  /** Plays library clip `id` from its start (held at `t` when given: paused there). */
  async open(id: string, t?: number): Promise<boolean> {
    const ok = await this.#open({ kind: "clip", id }, async (bound) => {
      await loadSets([id.split("/")[0]!]);
      const { clip, rest } = showcaseLibrary().clip(id);
      return new ClipPlayer(bound, clip, rest);
    });
    if (ok && t !== undefined) this.hold(t);
    else if (ok && this.paused) this.pause(false);
    return ok;
  }

  /** Plays the clip a recipe compiled (`path`, the file the tools wrote), from its start. */
  async openMade(id: string, path: string, made: { clip: Clip; rest: Rest }): Promise<boolean> {
    this.#made = made;
    const ok = await this.#open({ kind: "recipe", id, path }, async (bound) => new ClipPlayer(bound, made.clip, made.rest));
    if (ok && this.paused) this.pause(false);
    return ok;
  }

  /** Plays the demo graph live (the one playing kept, unless `fresh`), and gives it. */
  async drive(fresh = false): Promise<LiveGraph | null> {
    if (!fresh && this.player instanceof LiveGraph && this.player.bound === this.stage.bound) {
      if (this.paused) this.pause(false);
      return this.player;
    }
    await this.#open({ kind: "graph", id: this.graph.id }, async (bound) => {
      await loadSets(setsIn(this.graph));
      return new LiveGraph(bound, this.graph, (id) => this.#clip(id));
    });
    if (this.paused) this.pause(false);
    return this.player instanceof LiveGraph ? this.player : null;
  }

  /** A library clip ready for the graph's states, once per id. */
  #clip(id: string): AnimClip | undefined {
    if (!this.#clips.has(id)) {
      try {
        const { clip, rest } = showcaseLibrary().clip(id);
        this.#clips.set(id, playable(clip, rest));
      } catch {
        this.#clips.set(id, undefined);
      }
    }
    return this.#clips.get(id);
  }

  /** Puts character `id` on the stage and plays what played on it, from its start (the graph's speed kept). */
  async character(id: string): Promise<void> {
    const was = this.playing, target = this.player instanceof LiveGraph ? this.player.target : 0;
    const bound = await this.stage.setCharacter(id);
    if (!bound || !was) return this.#changed();
    if (was.kind === "clip") await this.open(was.id);
    else if (was.kind === "recipe" && this.#made) await this.openMade(was.id, was.path, this.#made);
    else if (was.kind === "graph") {
      const g = await this.drive(true);
      if (g) g.target = target;
    }
  }

  /** Poses the character at the time now and places it. */
  show(): void {
    if (!this.player) return;
    this.player.apply();
    this.stage.place(this.player.root(), this.player.turn());
  }

  /** Plays on by `dt` wall seconds at the rate, unless paused. */
  tick(dt: number): void {
    if (!this.player || this.paused) return;
    this.player.advance(dt * this.rate);
    this.show();
  }

  /** Pauses (`on`) or plays. */
  pause(on = true): void {
    this.paused = on;
    this.#changed();
  }

  /** Sets the rate (0.25 to 2). */
  setRate(rate: number): void {
    this.rate = Math.min(2, Math.max(0.25, rate));
    this.#changed();
  }

  /** Holds a clip at time `t` (seconds), paused there; a graph can't go back, so it only pauses. */
  hold(t: number): void {
    if (this.player instanceof ClipPlayer) this.player.seek(t);
    this.show();
    this.pause(true);
  }

  /** The proof hash of the bones as posed now (null with no character). */
  hash(): string | null {
    return this.stage.bound ? bonesHash(this.stage.bound) : null;
  }

  /** A frame drawn and read back (how many pixels the character changed). */
  frame(width?: number, height?: number): Promise<Readback> {
    return this.stage.readback(width, height);
  }

  /** What plays, as plain JSON. */
  state(): Record<string, unknown> {
    const p = this.player;
    return {
      playing: this.playing && p ? { ...this.playing, label: p.label(), time: Math.round(p.time * 1e6) / 1e6, ...(p instanceof ClipPlayer ? { dur: p.dur, loop: p.loop } : {}) } : null,
      paused: this.paused,
      rate: this.rate,
      character: this.stage.char,
      error: this.error,
      backend: this.stage.backend,
      camera: this.stage.look(),
      // where the character stands and the floor under it (scene metres): the floor follows in whole metres
      at: { x: this.stage.carrier.position.x, z: this.stage.carrier.position.z, floor: [this.stage.floor.position.x, this.stage.floor.position.z], grid: [this.stage.grid.position.x, this.stage.grid.position.z] },
      drive: p instanceof LiveGraph ? { states: p.states(), playing: p.playing(), speed: Math.round(p.speed * 1000) / 1000, target: p.target, time: Math.round(p.time * 1000) / 1000, happened: p.happened.map((x) => ({ ...x })) } : null,
    };
  }
}
