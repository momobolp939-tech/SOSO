# Soso

A curious little white robot that watches what you show him, listens to what you say,
does his own thinking, keeps his own memory, goes out to the internet on his own, and
files income ideas he thinks are worth your time.

The whole interface is the **Neon2** look: deep teal room, cyan neon, floating dollar
signs, and a white robot with glowing cyan eyes. He is rendered live in 3D — he walks,
looks up and down, lies down, sleeps, thinks, listens and talks.

```
SOSO/
├── server/          Node + Express brain (memory, vision, research, ideas, live events)
├── web/             React + TypeScript + Three.js body (the robot and the neon room)
└── data/soso.db     SQLite memory bank (survives restarts)
```

---

## Quick start

```bash
cd SOSO
npm install          # installs server + web workspaces

# optional: give Soso a brain (see "Giving Soso a brain" below)
copy .env.example server\.env

npm run dev          # server on :4010, web on :5174  → open http://localhost:5174
```

Or run it as one process:

```bash
npm run build        # builds the frontend into web/dist
npm start            # serves the API + the UI together on http://localhost:4010
```

**It works with zero keys.** Out of the box Soso runs an offline brain: he still
captures frames, writes records to his memory bank, searches the live web
(DuckDuckGo / Wikipedia), and files income ideas from templates. Add one API key and
he becomes genuinely smart.

---

## Soso on your phone

The layout is built for a phone as well as a desktop: the robot sits on top, the
panel scrolls below, the controls become a strip of icons, and the camera pulls
back so he still fits beside his photograph.

The camera and the microphone need a **secure** connection — a browser will not
open them on a plain `http://` address. So put Soso behind a tunnel:

```bash
npm run phone
```

It starts the server, opens a secure tunnel, and prints the link to open on your
phone:

```
  Cloudflare is up. Open this on your phone:

    https://something-trycloudflare.com
```

Open it, then tap **Add to Home Screen** and Soso becomes an app on your phone with
his own icon.

If you do not want a tunnel, `http://192.168.0.169:4010` works on the same wifi —
everything works except the camera and the microphone, which the browser blocks.

> **One tap, first time.** Phones only open the microphone after you have touched
> the page. If Soso cannot start by himself he shows a big **Tap to talk to Soso**
> button — one tap and he is listening.

> **Nobody else on the wifi can reach him** unless you keep the tunnel open, and
> the tunnel only carries your traffic.

---

## Giving Soso a brain

Put the key in **`server/.env`** (not `.env.example` — that is the template and is
kept key-free on purpose). `LLM_PROVIDER=auto` picks the first one it finds.

| Provider | Needs vision? | Variable | Default model |
|---|---|---|---|
| Anthropic | yes | `ANTHROPIC_API_KEY` | `claude-sonnet-4-5` |
| OpenAI | yes | `OPENAI_API_KEY` | `gpt-4o-mini` |
| OpenRouter | yes | `OPENROUTER_API_KEY` | auto-picks free models |
| Gemini | yes | `GEMINI_API_KEY` | `gemini-3.5-flash-lite`, then a chain of fallbacks |
| Ollama | yes (llava) | `OLLAMA_URL` | `llava` |
| Offline brain | no | — | — |

**OpenRouter is worth adding as a second brain.** It hosts dozens of free models
(ids ending in `:free`), including vision ones, and the free tier is separate from
your Gemini allowance. Get a key at <https://openrouter.ai/keys> and Soso will
auto-discover the free models that can actually look at images — no configuration
needed. To pin specific models, list them comma-separated:

```
OPENROUTER_MODEL=meta-llama/llama-3.2-11b-vision-instruct:free,qwen/qwen-2.5-vl-7b-instruct:free
```

Force one provider with `LLM_PROVIDER=anthropic`, or `LLM_PROVIDER=local` to stay
offline. With `auto`, Soso works down the chain and skips anything that is failing.

**Web research** needs no key (DuckDuckGo HTML + Wikipedia). For better results add
`TAVILY_API_KEY`, `BRAVE_API_KEY` or `SERPER_API_KEY` — they are used automatically.

### Notes on model choice

Google retires model names without warning and the newest flash models regularly
return *"high demand"*. Soso handles this for you:

- `gemini-3.5-flash-lite` is the configured model, but Soso does not stop there. He
  works down a chain — `gemini-3.1-flash-lite` → `gemini-flash-lite-latest` → the
  bigger flash models — and uses the first one that answers.
- **Google meters each model separately.** A model that has run out of quota
  says nothing about its neighbours, so one exhausted model does not stop
  Soso. The chain is ordered quickest-first because the free tier is slow to
  first byte: the `flash-lite` models answer text in about 8 seconds and
  pictures in about a minute.
- A model that answers *"daily quota exhausted"* is remembered and skipped
  until Google says it is worth trying again. A model Google has retired is
  skipped for good. **The list is saved in the database**, so a restart does not
  walk straight back into a dead model.
- If a model 404s (retired) or 503s (busy), the request falls through to the
  next one in the chain and retries once.
- The whole attempt is time-boxed, so Soso can never hang. Each attempt may
  use most of the remaining budget to produce its first byte, because the free
  tier is slow.
- A provider whose key is **out of credits** is put aside for a day — it needs
  money, not time. A provider that is merely out of daily quota waits an hour.
- Several free models think out loud before answering, and can spend their
  whole allowance thinking. Soso reads their answer from the thinking too, and
  gives them room to finish.

The top bar only says **brain resting** when *nothing* can answer. One provider
being on cooldown while another is working is not a resting brain.

---

## API quota — read this if Soso starts answering from the offline brain

Free API tiers are stingy. Gemini's free tier allows **20 requests per day per
model** and a *per-minute* rate limit on top. Soso runs on his own, so he can
burn that quota in minutes if you let him.

The app guards itself three ways:

| Guard | What it does |
|---|---|
| **Daily budget** (`LLM_DAILY_BUDGET`, default 60) | Counts the answers Soso gives per UTC day and stops before the API cuts you off. Shown in the top bar as `X/60 calls`. **It counts answers, not attempts** — a provider that fails is put on cooldown instead of spending your budget. |
| **Autonomy interval** (`AUTONOMY_INTERVAL_MIN`, default 360) | How often he goes off researching on his own. The default is 6 hours, not 15 minutes — 15 minutes is 96 runs a day and the quota dies in one afternoon. |
| **Provider cooldown** | If a provider fails it is skipped for 3 minutes (timeout), 5 minutes (bad reply), 1 hour (daily quota) or a whole day (no credits). The list is saved in the database, so a restart does not ask it again. |

On top of that, each **model** keeps its own memory of being out of quota, so a
single exhausted model never eats the whole request — the chain moves straight
to the next one.

When the brain is resting, the top bar says **brain resting** and Soso tells you
exactly why: *"I could not reach my brain, so I am answering from the offline one
— Gemini: daily quota exhausted — resets in about 10h."*

> **A note on keys.** A provider key with no credit on the account (`You have no
> credits remaining`) cannot answer at all — that is a billing problem, not a
> quota one, so Soso stops asking it for a day and says so plainly. Add credit
> at the provider's billing page and he picks it straight back up.

**If you want Soso to be sharp around the clock, the answer is a local model.**

```bash
# install Ollama (free, unlimited, no quota)
winget install Ollama.Ollama
ollama pull llama3.2-vision      # or: ollama pull llava
```
Then set in `server/.env`:

```
OLLAMA_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2-vision
LLM_PROVIDER=ollama
```

Ollama is picked up automatically — it is checked on every request, so if it is
running it takes over from a throttled cloud provider.

Check what your own key can reach:

```bash
node server/tools/gemini-models.mjs   # list the models your key can use
node server/tools/gemini-bench.mjs    # time to first token for each
```

---

## His voice

Soso talks with the **Web Speech API** in your browser. That is the voice your
computer has installed — free, instant, and unlimited. It is also the reason he
could fall silent before: browsers drop an utterance that is queued in the same
moment as a cancel, and Windows machines with no speech pack installed have no
voice at all. Both are handled now, and if there is genuinely no voice the
panel says so instead of pretending.

With a key in `server/.env` he can also **generate** a voice of his own:

| Provider | Variable | Model | Free allowance |
|---|---|---|---|
| Gemini | `GEMINI_API_KEY` | `gemini-2.5-flash-preview-tts` | 10 voices a day |
| OpenAI | `OPENAI_API_KEY` | `gpt-4o-mini-tts` | needs credit on the account |

```
GEMINI_TTS_MODEL=gemini-2.5-flash-preview-tts
SOSO_TTS_VOICE=Kore          # Kore, Puck, Charon, Fenrir, Aoede, Callirrhoe…
OPENAI_TTS_MODEL=gpt-4o-mini-tts
SOSO_VOICE=marin             # alloy, ash, ballad, cedar, coral, echo, fable, marin…
VOICE_DAILY_BUDGET=10
```

The **Voice** tab has a three-way switch:

- **auto** — the computer's voice, and his own voice only if the computer has none
- **own voice** — always the generated voice (better, but it costs quota)
- **computer** — always the installed voice

Whichever you pick, Soso still falls back to the other one if it fails, so he is
never mute. The panel shows which voice is in use and how many generated voices
are left today.

---

## What Soso can do

**Sees.** Point the camera at anything. He identifies objects, brands, models and text,
files the observation, and writes it into memory as facts he owns.

**Hears and speaks.** Click the mic and talk (Chrome or Edge). He answers in his own
voice — Web Speech for the ears, a real model for the mind.

**Has a voice you can choose.** He talks with the voice your computer has installed,
or with a voice he generates himself (Gemini TTS free, OpenAI TTS better). The **Voice**
tab shows which one is in use, how many of the day's generated voices are left, and —
folded away behind a small arrow so it takes no room — the switch between
**auto / own voice / computer**. If one voice fails he falls back to the other, so he is
never mute.

**Takes the call.** Voice mode turns him into a phone call. Flip **Voice mode** on in
the **Voice** tab, press **Start a call**, and he opens the conversation in his own
voice, listens, thinks, answers out loud, and listens again — for as long as you keep
talking. Say *"hang up"*, *"that's all"* or *"goodbye"* and he ends the call politely.
The panel shows what he is doing right now (speaking / listening / thinking), the live
transcript, and the last thing he heard. Voice mode is remembered between sessions.

**Talks with you hands-free.** Press the headphones button in the Talk tab and the
microphone stays open. You talk, he listens; the moment you stop talking he thinks
about it and answers **out loud**, then opens the microphone again for whatever you
say next. The microphone closes while he is talking so he never answers himself.

**Learns from what you say.** After a spoken exchange he works out what is actually
durable — your preferences, your projects, your decisions — and files it as facts, so
it is part of his memory next time rather than a line in a transcript.

**Shows you a photograph.** Say his name — *"Soso"*, *"Hi"*, *"Hey"*, *"Hello"* — and a
photograph of you appears beside him, on one side or the other, for a moment. When he
goes on his break and talks his ideas through, the break photograph comes up and
stays for as long as you are talking.

**Greets you properly.** He has several ways of saying hello and works through them
instead of repeating one line, so he never sounds like a recording. Every greeting
carries the same four things: *master*, your name, *sir*, and *"I'm with you"*. Edit
or add your own in **Memory → You**.

**Turns around.** Drag him — with the mouse or your finger — and he spins all the way
round, 360°, the way a real body would. **Turn to front** in the control dock puts him
back facing you.

**Reacts only by looking to one side.** That is his whole reaction — a glance left or
right. It is a movement of the head, not a change of job: he keeps walking, keeps
thinking, keeps working while he glances.

**Never puts himself to sleep.** He used to doze off in the middle of his own loop.
Now he stays awake. The only way he sleeps is when you switch him off.

**Thinks it over and reports.** The **Reflect** tab is where he stops and works out
what he actually holds — what he has seen, what you have told him, the ideas he has
filed — and tells you what he understands, what pattern he can see, where his
knowledge is thin, and what only you can answer. Every reflection is kept.

**Looks through social media.** He can read the places where the conversations
actually happen. In **Memory → Research** he looks through them for a topic and
shows you what people are saying, and the same material is fed into his research and
into the ideas he files for you — so an idea is grounded in what is really happening
rather than in his imagination.

| Place | Needs | Notes |
|---|---|---|
| Reddit | nothing | Open |
| Hacker News | nothing | Open |
| Lemmy | nothing | Open |
| Mastodon | nothing | Open — he reads the public timeline of an open instance |
| Google News | nothing | Open — and it covers what is trending everywhere |
| Bluesky | nothing | Open — but some networks block outside readers |
| YouTube | nothing | Open through public mirrors, which come and go |
| TikTok | `TIKTOK_COOKIE` | Closed to outside readers |
| Instagram | `INSTAGRAM_SESSION` | Closed to outside readers |
| Facebook | `FACEBOOK_COOKIE` | Closed to outside readers |
| X / Twitter | `X_BEARER_TOKEN` | Closed to outside readers |

Every place is tried on its own, and the panel says exactly what happened at each
one — which opened, which found nothing, which needs a key, and which failed. He
never pretends a closed platform came back empty.

**Knows your background and your goals.** He is told what you have done, what you
are good at, where you are, and what you are trying to achieve — and that is in
every prompt he answers, so his answers are about *you*, not in general. Right now
he knows that you have over six years in crypto and Web3, that you work in data
analysis, AI tools, technical support and international charcoal supply and export,
that you are in Nigeria, that you are looking for remote work, and that you want
practical opportunities needing little or no money to start. He is told to be honest
about the risks, the costs and the odds.

**Lets you manage what he remembers.** **Memory → Manage** shows everything he is
holding — facts, things he has seen, ideas, research and your conversations — with
what each one is. Tick what he should forget and press **Remove selected**, or clear
the lot. Hiding is the gentler option: it stays on disk, out of his working memory,
and can be brought back.

**Tells you when something goes wrong.** Every error is shown as a notification
*and* written to the **Logs** tab, where it stays until you clear it. Each entry
has what caused it, the details, and a plain note on what to do about it — "the key
has no credit left on the account, add credit at the provider's billing page"
rather than "HTTP 429". Nothing fails silently, and the live connection to the
server reports itself if it drops.

**Keeps working when the camera will not start.** If the camera is blocked, missing,
or held by another app, Soso says exactly what went wrong ("the camera would not start
— it is probably already in use"), offers **Try again**, and lets you **Upload a photo**
instead so the vision still works.

**Remembers.** Every observation, fact, research note, idea and conversation lands in
`data/soso.db`. Nothing is ever destroyed — when you hide something it is archived,
not deleted, and it can be brought back. The **Memory** tab gives you an overview of
everything he holds (what he knows you by, his subjects, what he has seen most, the
ideas on the pile) and lets you correct any fact with the pencil icon.

**Knows who you are.** He has a profile for you — your name, what he calls you, who
made him and what you look like. Edit it in **Memory → You**. When he sees a face
through the camera he checks it against that description and remembers you by name.

**Runs his own loop.** You do not have to drive him. Left alone he cycles through
behaviours on his own: say something, walk to the left of the stage, wait a minute,
cross over to the right, glance to one side, glance to the other, think, take his
break, walk back to the middle, then start over. He never walks out of frame — he
stays inside an arc near the middle of the stage, and he never falls asleep. Press
**Let him run** in the control dock to pause him and take over.

**Talks hands-free.** The **Voice** tab is a conversation, not a control panel.
Open it and he starts listening by himself — nothing to press. You talk, he listens;
about **seven seconds** after you stop talking he thinks about it and answers **out
loud**, then goes back to listening. The microphone closes while he is talking so he
never answers himself, and a long pause is never a reason for him to hang up.

**The Talk tab is for typing.** Text in, text out — with a sound toggle if you want
to hear his reply read out as well. Nothing else lives there, so the two never fight
over the microphone.

**Takes breaks — for an hour, after ten hours of work.** His schedule is now: **ten
hours working, then one hour off**, then back to work. During the break he reads back
an idea he has already filed and brings it to you: what does he think about it, how
would you bring it to life with what you have now, what is he missing — and he
explains the part that is easy to misunderstand in plain language, with one thing you
could try in under an hour. With voice mode on he says it out loud, listens for your
answer, and then **keeps the conversation going** — as long as an hour if you want
it. Every few turns he goes off to research what you are talking about and brings
back what he found. The break photograph is up for the whole time, and it goes away
when you are done.

You are in charge of it: **Take a break** in the control dock sends him off
immediately, and **End his break** brings him back.

**Goes out on his own.** Left alone, Soso picks something he noticed, searches the web
for it, reads the pages, works out whether there is money in it, files the idea, takes
a break to talk it through with you, and pings you. Tune with `AUTONOMY_INTERVAL_MIN`
(0 disables it), or hit **Go research** to send him out now.

**Thinks about income.** Every idea comes with the thesis, the revenue lines, the first
steps, effort, risk and a 1–5 potential score. Keep it, build it, or drop it.

**Goes online when you send a link.** Paste a page or a YouTube link into the chat and
he reads it — including a video's spoken transcript where it is published — then tells
you what it actually is, what matters in it, what it could be worth, what is easy to
misread, and asks you what only you can answer.

---

## Voice and text commands

Say or type any of these — they are matched before the brain is called, so they take
effect instantly:

| Say | He does |
|---|---|
| "Hello", "Hi", "Hey", "Soso" | Greets you as master, by name — a different greeting each time, and a photograph of you comes up beside him |
| "Introduce yourself" | Says who he is, how he works, and who made him |
| "What do you know about me?" | Reads back his memory of you |
| "Stop generating new ideas" | Pauses idea filing (saved ideas stay) |
| "Resume ideas" | Starts filing again |
| "Power off" / "Power on" | The master switch — stops or starts all his work |
| "Go research <topic>" | Sends him out on that topic |
| "Sleep" | Lies down and rests |
| "Hang up", "That's all", "Goodbye" | Ends a voice call |
| A URL | Reads the link or video and asks you questions back |

The **power button** in the top bar does the same thing as "power off" and "power on" —
he goes completely still until you switch him back on.

---

## Controls

You do not need them — Soso drives himself. These just nudge him.

| Action | Keys |
|---|---|
| Walk left / right | `←` `→` or `A` `D` |
| Look up / down | `↑` `↓` or `W` `S` |
| Lie down / get up | `L` |
| Open the camera | `V` |
| Spin him around | drag him with the mouse or your finger |
| Turn him back to face you | **Turn to front** in the control dock |
| Make him glance to one side | the two arrow buttons in the control dock |
| Talk hands-free | the headphones button in the Talk tab |
| Have him think it over | the **Reflect** tab |

He does not sleep on his own — the power button in the top bar is the only way to put
him down.

---

## API

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/status` | Brain provider, autonomy timer, quota, profile, power |
| `GET` | `/api/events` | Server-sent events: ideas, notifications, research, status |
| `POST` | `/api/chat` | Talk to Soso `{ text, mode }` |
| `POST` | `/api/chat/stream` | Same, but the reply streams back token by token |
| `POST` | `/api/vision` | Analyse a frame `{ image (data URL), prompt }` |
| `GET` | `/api/profile` · `PATCH` `/api/profile` | Who he works for |
| `GET` | `/api/memory` | Full snapshot: facts, observations, ideas, research, chats |
| `GET` | `/api/memory/overview` | Everything he thinks he knows, grouped |
| `PATCH` | `/api/memory/facts/:id` | Correct a fact |
| `POST` | `/api/memory/archive` | Hide something without deleting it |
| `GET` | `/api/memory/archived` | What has been hidden |
| `GET` | `/api/memory/search?q=` | Search his memory |
| `DELETE` | `/api/memory` | Hide everything (nothing destroyed) |
| `POST` | `/api/break` | Take a break: read back an idea and ask you about it |
| `POST` | `/api/reflect` | Have him think over everything he holds and report back |
| `GET` | `/api/reflections` | Every reflection he has written |
| `GET` | `/api/voice` | Which voice he is using, and how many are left today |
| `POST` | `/api/speak` | Turn a sentence into audio `{ text }` |
| `GET` | `/api/social/sources` | Which social places are open, and which need a key |
| `POST` | `/api/social` | Look through the social places `{ topic }` |
| `GET` | `/api/memory/inventory` | Everything he is holding, for managing it |
| `POST` | `/api/memory/delete` | Delete specific memories for good `{ table, ids }` |
| `POST` | `/api/memory/clear` | Clear everything, or one kind of it `{ table }` |
| `GET` | `/api/errors` | Everything that has gone wrong |
| `POST` | `/api/errors` | Report something that went wrong on this side |
| `DELETE` | `/api/errors` | Clear the error history |
| `POST` | `/api/open` | Read a link or video `{ url }` |
| `POST` | `/api/research` | Go online `{ topic, observationId, note }` |
| `GET` | `/api/ideas` · `POST` `/api/ideas/generate` · `PATCH` `/api/ideas/:id` | Income ideas |
| `GET`/`POST` | `/api/power` | The master switch |
| `POST` | `/api/autonomy/run` | Send him out now `{ topic? }` |

---

## Performance notes

- The 3D body reads a plain mutable runtime object, so React never re-renders
  the canvas while he moves. `web/src/lib/botRuntime.ts` is the contract.
- Device pixel ratio is capped at 1.5, the floor is a single textured plane
  rather than a shader grid, and the scene runs five lights.
- Chat replies stream (`/api/chat/stream`) so you read Soso while he thinks.
- The memory context builder runs one search pass per message, not three.

---

## Notes

- Camera and microphone need a secure context — `localhost` works, `http://` on a LAN IP does not.
- Voice mode needs a browser that can listen: Chrome or Edge.
- The ideas Soso files are business analysis, not financial advice.
- His memory is a plain SQLite file. Back up `server/data/soso.db` to back up his brain.
- The photographs live in `web/public/`. `photo1.jpg` is the break photograph,
  `photo2.jpg` and `photo3.jpg` are the greeting photographs.

### Check tools

```bash
node server/tools/screenshot.mjs              # render the app headless, write a PNG
node server/tools/screenshot.mjs <url> <out.png> 7000 - drag   # ...and spin him with a drag
node server/tools/screenshot.mjs <url> <out.png> 7000 - break  # ...and catch him on a break
node server/tools/screenshot.mjs <url> <out.png> 7000 - "Soso" # ...and make him greet you
node server/tools/vision-check.mjs <img.png>  # send an image, print what Soso sees
node server/tools/feature-check.mjs           # check greeting, commands, power, editing
node server/tools/drag-check.mjs              # check that dragging really spins him
node server/tools/patrol-check.mjs            # check that he really walks his round
node server/tools/voice-check.mjs             # check that Soso can actually speak
node server/tools/photo-check.mjs             # check the photographs, the break and the glance
node server/tools/break-check.mjs             # check break time and link reading
node server/tools/stream-check.mjs             # check the streaming chat endpoint
node server/tools/sse-check.mjs                # check the live event stream
node server/tools/brain-fail-check.mjs         # check the brain fails honestly
node server/tools/gemini-models.mjs            # models your Gemini key can reach
node server/tools/gemini-bench.mjs             # time to first token for each
```
