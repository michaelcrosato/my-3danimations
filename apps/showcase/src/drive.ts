// The demo graph driven live by the page's buttons (WP-F.24): graph.sim's own stepper (@m3a/tools sim.SimStepper, the
// same fixed 60 Hz steps, root and Animator graph.sim runs) with no script, its parameters set as a game sets them:
// speed eased toward the slider's value at 2 a second (the demo's script eases 0.9 in 0.4 s), each button a trigger. It lists what
// happens as it happens: each state a layer enters (the Animator's enter events), the clip a blend state comes to play
// mostly (walk or run, by speed), any event a clip carries, and a clip's measured strike (its facts) as its playhead
// passes it. Reset starts the graph again from its start state: a
// fade from lying dead back to standing would sink a foot into the floor (map-best-clips).
import { graph as G, type AnimatorEvent, type AnimClip } from "@m3a/core";
import { attach, type Attached, type ThreeBound } from "@m3a/three";
import { sim } from "@m3a/tools";
import type { RootPose } from "../../gallery/src/stage.ts";

/** One thing that happened: when (s since the start), on which layer, and what. */
export interface Happened {
  t: number;
  layer: string;
  what: "enter" | "plays" | "event" | "strike";
  name: string;
}

/** How fast speed eases toward the slider's value, a second. */
export const RAMP = 2;
/** The most things kept in the list. */
export const KEEP = 40;

/** The graph playing live on a bound character. */
export class LiveGraph {
  readonly kind = "graph";
  readonly graph: G.Graph;
  readonly bound: ThreeBound;
  readonly clips: (id: string) => AnimClip | undefined;
  /** Where speed is going (the slider's value). */
  target = 0;
  /** What happened, newest last. */
  happened: Happened[] = [];
  #st!: sim.SimStepper;
  #att!: Attached;
  #carry = 0;
  #speed = 0;
  /** The clip each layer's blend state played most at the last step. */
  #most = new Map<string, string>();

  constructor(bound: ThreeBound, graph: G.Graph, clips: (id: string) => AnimClip | undefined) {
    [this.bound, this.graph, this.clips] = [bound, graph, clips];
    this.reset();
  }

  /** The graph from its start state again, standing where the character stood. */
  reset(): void {
    const script: sim.SimScript = { format: "2.0", id: "SIMS/Showcase_Live", graph: this.graph.id, dur: 1, input: [] };
    this.#st = new sim.SimStepper({ graph: this.graph, script, body: this.bound.core, clips: this.clips });
    this.#att = attach(this.#st.animator, this.bound);
    [this.#carry, this.#speed, this.target, this.happened] = [0, 0, 0, G.layersOf(this.graph).map((L) => ({ t: 0, layer: L.name, what: "enter", name: L.start }))];
    this.#most.clear();
    this.#st.animator.on("*", (e: AnimatorEvent) => this.#log(e.layer, e.name === "enter" ? "enter" : "event", e.name === "enter" ? String(e.event.state) : e.name));
  }

  #log(layer: string, what: Happened["what"], name: string): void {
    const at = /^@([^/]+)\//.exec(layer)?.[1] ?? layer;
    this.happened.push({ t: Math.round(this.time * 1000) / 1000, layer: at, what, name });
    if (this.happened.length > KEEP) this.happened.splice(0, this.happened.length - KEEP);
  }

  /** The Animator playing the graph. */
  get animator(): sim.SimStepper["animator"] {
    return this.#st.animator;
  }
  /** Seconds since the graph started. */
  get time(): number {
    return this.#st.step * this.#st.h;
  }
  /** Each layer's state now ("idle", "upper: jab"), the base layer first. */
  states(): { layer: string; state: string }[] {
    return (this.#st.animator.graph?.states ?? []).map((s) => ({ layer: s.layer, state: s.state }));
  }
  /** The speed parameter now. */
  get speed(): number {
    return this.#speed;
  }

  /** Presses trigger `name` (jump, punch, wave, hit, die). */
  trigger(name: string): void {
    this.#st.animator.trigger(name);
  }

  /** Plays on by dt seconds, one fixed step at a time: speed eased toward its target, then the step. */
  advance(dt: number): void {
    this.#carry += dt;
    const h = this.#st.h, most = RAMP * h;
    while (this.#carry + h * 1e-9 >= h) {
      this.#carry -= h;
      if (this.#speed !== this.target) {
        const d = this.target - this.#speed;
        this.#speed = Math.abs(d) <= most ? this.target : this.#speed + Math.sign(d) * most;
        this.#st.animator.set("speed", this.#speed);
      }
      const before = this.#st.animator.layers.map((L) => ({ name: L.name, clip: L.clip, time: L.time }));
      this.#st.tick();
      this.#strikes(before);
      this.#blends();
    }
  }

  /** The clips playing now, each with its layer and its weight (those over 1%), the heaviest first in each layer. */
  playing(): { layer: string; clip: string; weight: number }[] {
    const out = this.#st.animator.layers.filter((L) => L.clip && L.weight > 0.01).map((L) => ({ layer: /^@([^/]+)\//.exec(L.name)?.[1] ?? L.name, clip: L.clip!, weight: Math.round(L.weight * 100) / 100 }));
    return out.sort((a, b) => (a.layer === b.layer ? b.weight - a.weight : 0));
  }

  /** A blend state's clip that plays most, logged when it changes (walk to run and back). */
  #blends(): void {
    const layers = G.layersOf(this.graph);
    for (const s of this.states()) {
      const L = layers.find((x) => x.name === s.layer), blend = L?.states[s.state]?.blend;
      if (!blend) {
        this.#most.delete(s.layer);
        continue;
      }
      const points = new Set(blend.points.map((p) => p.clip)), top = this.playing().find((p) => p.layer === s.layer && points.has(p.clip));
      if (top && top.weight >= 0.5 && this.#most.get(s.layer) !== top.clip) {
        this.#most.set(s.layer, top.clip);
        this.#log(s.layer, "plays", top.clip);
      }
    }
  }

  /** A strike a playing clip's facts measure, as its playhead passes it this step. */
  #strikes(before: { name: string; clip: string | null; time: number }[]): void {
    for (const L of this.#st.animator.layers) {
      const was = before.find((b) => b.name === L.name && b.clip === L.clip), c = L.clip ? this.clips(L.clip) : undefined;
      const strike = (c as { facts?: { strike?: number[] } } | undefined)?.facts?.strike ?? [];
      for (const s of strike) if (was && L.weight > 0 && was.time < s && L.time >= s) this.#log(L.name, "strike", L.clip!);
    }
  }

  /** Where the root stands in the world now. */
  root(): RootPose {
    return { ...this.#st.world };
  }
  /** The graph's pose carries all of its turn (attach writes it), so the stage turns it no further. */
  turn(): number {
    return 0;
  }
  /** Writes the bones as posed now. */
  apply(): void {
    this.#att.apply();
  }
  /** What plays: the base state, and the upper layer's when it isn't "none". */
  label(): string {
    return this.states().filter((s) => s.layer === "base" || s.state !== "none").map((s) => (s.layer === "base" ? s.state : `${s.layer}: ${s.state}`)).join(" + ");
  }
}
