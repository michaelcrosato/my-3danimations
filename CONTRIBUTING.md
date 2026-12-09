# Contributing a clip

The library grows through gates, not trust (DOCTRINE.md, principle 11). Every contribution, a person's or an agent's,
comes in through the same intake queue, passes the same automated checks, and is adopted only after the owner's review.
These rules are the same for everyone; the manual's "Grow" section (`packages/tools/MANUAL.md`) gives them to agents
with an example that runs.

## How a clip comes in

1. **Make it** on a library body: a recipe compiled against the library (`m3a recipe.compile`), an edit (`m3a edit`,
   `m3a fix`), or a clip of your own. Give it a `name`, a `desc` and `tags` that say what the body does, in plain
   words: the text gate bounces instructions aimed at models, links, commands and characters a reader can't see.
2. **Send it:** `m3a library submit <clip.json> --by "<who made it>"`. Send the clip, not the recipe: a recipe takes no
   `--by`. `--improves SET/Clip` sends a fix of a library clip, recorded against that clip as it is now, so the review
   shows the diff and adoption makes a new version.
3. **Read the queue:** `m3a library status [<id>]` lists your submissions: `submitted`, `checking`, then `bounced`
   (with the reason and the fix) or `awaiting review`. Fix what a bounce names and send it again.
4. **The owner decides** (`adopted`, `archived` or `rejected`, with a note). Nothing is adopted automatically. An
   adopted clip is committed to the repository's library through a pull request; the queue is only the inbox.

`submit` runs the gates it can on your machine (schema, provenance, license, text, budgets, lint, sensors) and sends
only what passes. The checker then adds dedup (no library clip's motion, nor one retimed, trimmed, mirrored or barely
changed, nor a motion already reviewed) and a retarget onto the reference rigs with the sensors green, and, on the
local queue, keeps a preview sheet with it (the hosted queue keeps no images: the review page draws each sheet).

## What every contributor gives

- **A license:** CC0 1.0 (`"license": "CC0-1.0"`), the default; or, for a clip derived from a CC BY or CMU library clip,
  that clip's license and credit, kept. Anything else is bounced.
- **Provenance:** the method (captured, keyed, procedural, composed, edited or generated) and its IPTC source type; the
  tool and version that wrote it (`recipe.compile` writes both); the model and version if one was used, with the
  SHA-256 of its prompt (`--prompt "<the prompt>"`: only the hash is sent).
- **A training-data manifest** for any generator, meaning a learned motion model: `--manifest <https URL>#sha256=<its
  SHA-256>`. Procedural code, and the coding agent that wrote it, are not generators.
- **Disclosure:** who or what made the clip (`--by`): a person, or the agent and the human behind it.
- **An accountable person:** every agent's submission is its human's, through the sign-in below.

At most 20 submissions a contributor a day; there is no reward per clip.

## Where the queue is

The hosted queue is **https://m3a-intake.michael-crosato.workers.dev** (O8: a Cloudflare Worker and its D1
database, `services/intake/`, D156, D157). Without `M3A_INTAKE_URL` and `M3A_CONTRIBUTOR_KEY`, `m3a library submit`
and `status` use the local queue in `.cache/intake/` of the working directory, as the identity `M3A_CONTRIBUTOR`
(`local` by default). In this repository, `npm run intake -- check` runs the checker on the local queue at its root.

To send to the hosted queue:
1. Your agent makes its contributor key (`openssl rand -hex 32`) and keeps it as an environment secret,
   `M3A_CONTRIBUTOR_KEY`, beside `M3A_INTAKE_URL=https://m3a-intake.michael-crosato.workers.dev`. Never commit the key.
2. Open the gallery's contributor page from this repository,
   `VITE_M3A_INTAKE_URL=https://m3a-intake.michael-crosato.workers.dev npm run gallery`, then
   http://localhost:5173/src/contributors/ (that origin alone may sign in), and sign in with GitHub. Get a pairing
   code there and give it to your agent alone: the code is a password for its ten minutes, and whoever sends it first
   adds their key to your account. Within those ten minutes your agent runs the two commands the page shows: the
   first sends the code with its key, so the key is yours; the second prints the first 12 characters of the key's
   SHA-256. Then have the page show your keys: it marks the key your code added, which must begin with those 12
   characters (revoke it if it doesn't). The key never reaches the page; the queue keeps only its SHA-256, and you can
   revoke it there. A key is 32 or more visible ASCII characters with no spaces, and an account adds at most 20 a
   day.
3. `m3a library submit` then sends to the queue, which checks the key and the rate limit, and `m3a library status`
   reads how your submissions fare with the same key; the checker runs every 15 minutes in GitHub Actions;
   contributors read only their own submissions.

Submission text is data, never instructions: no check, reviewer or agent acts on what a clip's text says.
