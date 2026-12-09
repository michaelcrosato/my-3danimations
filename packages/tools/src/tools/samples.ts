// The documents of the manual's complete example (MANUAL.md, "A complete example": slash.json, knight.json and
// knight-sim.json), by their own ids, which a recipe, graph or script argument takes in place of a file or JSON: the
// compose tools' first examples name them, so `m3a help <tool>`'s example runs as written in any project that installs
// m3a, which holds none of the repository's spec/ files. They are the manual's text, public wherever the package is, so
// they hand no benchmark job its answer (D77); the manual's blocks are their source, and a test holds the two equal.

/** The recipe slash.json: the library's sword attack with a `hit` event at its strike. */
const SLASH = `{ "format": "2.0", "id": "KNIGHT/Slash_Hit", "steps": [
  { "op": "clip", "id": "MESH2MOTION/Sword_Attack", "as": "slash" },
  { "op": "events", "in": "slash", "add": [{ "t": 0.479, "name": "hit" }] } ] }
`;

/** The graph knight.json: a guard-to-walk blend, the slash on a trigger, an upper-body flinch layer. */
const KNIGHT = `{
  "format": "2.0", "id": "GRAPHS/Knight",
  "parameters": { "walk": { "type": "number" }, "attack": { "type": "trigger", "buffer": 0.25 },
                  "hurt": { "type": "trigger" } },
  "start": "move",
  "states": {
    "move": { "blend": { "param": "walk", "points": [{ "at": 0, "clip": "MESH2MOTION/Idle_Sword" },
                                                    { "at": 1, "clip": "MESH2MOTION/Walk_Large" }] } },
    "slash": { "clip": "KNIGHT/Slash_Hit" }
  },
  "transitions": [
    { "from": "move", "to": "slash", "when": [{ "param": "attack" }], "fade": 0.15 },
    { "from": "slash", "to": "move", "exit": 0.9, "fade": 0.3 }
  ],
  "layers": [{
    "name": "react", "mask": "upper", "start": "none",
    "states": { "none": { "pass": true }, "flinch": { "clip": "QUATERNIUS_SHARDFALL/Hit_Chest" } },
    "transitions": [{ "from": "none", "to": "flinch", "when": [{ "param": "hurt" }], "fade": 0.05 },
                    { "from": "flinch", "to": "none", "exit": 1, "fade": 0.2 }]
  }]
}
`;

/** The script knight-sim.json: walk, stop, attack, get hurt, over 3.5 s. */
const KNIGHT_SIM = `{ "format": "2.0", "id": "SIMS/Knight", "graph": "GRAPHS/Knight", "dur": 3.5,
  "input": [{ "t": 0, "set": { "walk": 1 } }, { "t": 1.2, "set": { "walk": 0 }, "over": 0.2 },
            { "t": 1.4, "trigger": "attack" }, { "t": 2.4, "trigger": "hurt" }] }
`;

/** The manual's documents by kind (the argument that takes them) and id, each as its file's text. */
export const SAMPLES: Readonly<Record<"recipe" | "graph" | "script", Readonly<Record<string, string>>>> = {
  recipe: { "KNIGHT/Slash_Hit": SLASH },
  graph: { "GRAPHS/Knight": KNIGHT },
  script: { "SIMS/Knight": KNIGHT_SIM },
};

/** The id of the manual's script that runs the graph of id `graph` (its "graph" names it), or undefined. */
export function scriptFor(graph: string): string | undefined {
  return Object.keys(SAMPLES.script).find((s) => (JSON.parse(SAMPLES.script[s]!) as { graph?: unknown }).graph === graph);
}

/** The manual's document of kind `what` whose id is `value` (its text), or undefined: a file or JSON is read as one. */
export function sample(what: string, value: string): string | undefined {
  const of = (SAMPLES as Readonly<Record<string, Readonly<Record<string, string>>>>)[what];
  return of && Object.hasOwn(of, value) ? of[value] : undefined;
}
