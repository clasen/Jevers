# ⚖️ Jevers

Decision models take some context and a question with fixed options, and return a probability for each option. Jevers is a Node client for them. You attach one or more models, add text, JSON, images or audio, ask `choice`, yes/no (`noul`) or `score` questions, and get the answers back in one shape whichever provider replied.

Use it where your app makes a call with a known set of outcomes, like routing a support ticket or checking a message before it reaches an LLM. Since you get a distribution and not only a label, you pick the threshold. If a provider is down or rate limited, the next model you attached answers.

Supported: TypeSafe Jev, Liquid d1, d1-ultra, d1.2, d1.2-ultra and d1.3-ultra, Perplexity pplx-decider, OpenAI Decisions (`gpt-6-luna`), Cloudflare Clef, HeyGen `heygen-decision-1` through OpenRouter, the OpenRouter routes for Jev, d1 and pplx-decider, and a local llama-server running d1.

Zero dependencies. Node 20+.

```bash
pnpm add jevers
```

> **AI Skills**: You can also add Jevers as skills for AI agentic development. `jevers` covers integration; `jevers-benchmark` covers comparing models with the benchmark plugin:
> ```bash
> npx skills add https://github.com/clasen/Jevers --skill jevers --skill jevers-benchmark
> ```

## Usage

```js
import { Jevers } from 'jevers';

const result = await Jevers.new()
    .jev()        // main model
    .d1()         // fallback
    .addText('Help! My payouts have been failing for 3 days.')
    .addJSON({ plan: 'pro', mrr: 1200 })
    .choice('department', 'Which team should handle this ticket?', {
        billing: 'Payments, invoicing, refunds',
        technical: 'Bugs, outages, integrations',
        sales: 'Pricing, upgrades, new accounts',
    })
    .noul('urgent', 'Does this need a reply within one hour?')
    .score('severity', 'How severe is the customer impact?', ['cosmetic', 'degraded', 'blocked'])
    .decide();
```

```js
{
  provider: 'typesafe',
  model: 'jev-1.14.0',
  answers: {
    department: { type: 'choice', choice: 'billing', probabilities: { billing: 0.86, technical: 0.14, sales: 0 }, confidence: 0.79 },
    urgent:     { type: 'noul', noul: 0.75, confidence: 0.5 },
    severity:   { type: 'score', score: 1.99, legend: { 0: 'cosmetic', 1: 'degraded', 2: 'blocked' },
                  probabilities: { 0: 0, 1: 0.01, 2: 0.99 }, confidence: 0.98 }
  },
  usage: { input_tokens: 415, output_tokens: 68 }
}
```

Fields per answer type:

| Type | Fields |
|---|---|
| `noul` | `noul` (probability of yes, 0 to 1), `confidence` |
| `choice` | `choice`, `probabilities` (option → p), `confidence` |
| `score` | `score` (probability-weighted level, 0…n−1), `legend` (index → level), `probabilities` (index → p), `confidence` |
| `refusal` | the model declined this question (OpenAI only) |

`choice` takes options as an array or as `{ option: description }`. `noul` takes optional descriptions for each side: `{ true: '…', false: '…' }`. `score` levels go from lowest to highest.

## Models

| Method | Native route | Input | `mix` routes |
|---|---|---|---|
| `.jev()` | TypeSafe `jev-1.14.0` | text, image | `openrouter` |
| `.d1()` | Liquid `d1.2` | text, image | `openrouter` |
| `.d1Ultra()` | Liquid `d1.3-ultra` | text, image | `openrouter` |
| `.d12Ultra()` | Liquid `d1.2-ultra` | text, image | `openrouter` |
| `.d10()` | Liquid `d1` | text, image | `openrouter` |
| `.d10Ultra()` | Liquid `d1-ultra` | text, image | `openrouter` |
| `.decider()` | Perplexity `pplx-decider-v1.3` | text, image | `openrouter` |
| `.deciderFlash()` | Perplexity `pplx-decider-flash-v1.3` | text, image | `openrouter` |
| `.decider12()` | Perplexity `pplx-decider-v1.2` | text, image | `openrouter` |
| `.luna()` | OpenAI `gpt-6-luna` | text, image | |
| `.heygen()` | HeyGen `heygen-decision-1` via OpenRouter | text, image | |
| `.clef()` | Cloudflare Workers AI `clef` | text, image | |
| `.clefFlash()` | Cloudflare Workers AI `clef-flash` | text, image | |
| `.local({ url, model, modalities })` | llama-server `/v1/systemone` | as declared (`text`, `image`, `audio`) | |

Pin a version on the native route with `.jev({ model: 'jev-1.13.0' })`.

## Fallback

Models are tried in the order you attach them. Retryable statuses (408, 425, 429, 5xx) are retried on the same model with exponential backoff, honoring `Retry-After`; any other failure moves to the next model. If all fail, `decide()` throws an `AggregateError` with each `ProviderError`.

`chain()` attaches the same order from shortcut names, which helps when the list comes from configuration:

```js
Jevers.new().chain('jev', 'd1', 'decider');              // same as .jev().d1().decider()
Jevers.new().chain(...process.env.DECISION_MODELS.split(','));
```

Unknown names throw before anything is attached, and missing API keys for every model in the chain are reported in one `MissingApiKeyError`. Use the fluent methods when a model needs options such as a pinned `model` or a per-call `mix`, and `.local()` for a local server.

`mix` flags add or swap routes for the same model:

```js
Jevers.new({ mix: { openrouter: true } }).jev();          // TypeSafe, then OpenRouter
Jevers.new().jev({ mix: { typesafe: false, openrouter: true } }); // OpenRouter only
```

## Multimodal input

```js
const result = await Jevers.new()
    .jev()
    .d1()
    .luna()
    .addText('Product photo uploaded by a seller.')
    .addImage('./photo.jpg')   // file path, Buffer, data URL or http(s) URL
    .noul('safe', 'Is this image safe for a family-friendly marketplace?')
    .decide();
```

Models that can't take the input's modalities are skipped. If none can, `decide()` throws `UnsupportedInputError`. Images are always sent as base64 (no provider fetches remote URLs), placed where each API expects them. Formats: PNG, JPEG, WebP, GIF, and WAV for audio (`addAudio`, local d1-omni only).

TypeSafe images are a preview feature: Jevers sends the `TypeSafe-Danger-Zone-Images: true` header, lists each image once under `assets` and puts its reference in `state` where the image was added. TypeSafe takes only PNG or JPEG, 280 to 1568 px per side, and never resizes; anything else fails that model and moves to the next one.

Clef takes up to 4 PNG, JPEG or WebP images, sent top-level as data URLs.

## Configuration

API keys come from the environment, or per provider through `providers`:

| Provider | Environment |
|---|---|
| TypeSafe | `TYPESAFE_API_KEY` |
| OpenRouter | `OPENROUTER_API_KEY` |
| Liquid | `LIQUID_API_KEY` |
| Perplexity | `PPLX_API_KEY` |
| OpenAI | `OPENAI_API_KEY` |
| Cloudflare | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` |

```js
Jevers.new({
    providers: { typesafe: { apiKey: '…' }, cloudflare: { apiKey: '…', accountId: '…' } },
    config: { retry: { retries: 2, baseDelayMs: 500 }, debug: true },
});
```

Missing keys for every attached model are reported together, when the model is attached, as a `MissingApiKeyError`.

`decide(signal)` accepts an `AbortSignal`. The raw provider response of the last call is in `.lastRaw`.

## Examples

### Screen a message before an LLM sees it

```js
const { answers } = await Jevers.new()
    .jev()
    .decider()
    .addText(userMessage)
    .choice('verdict', 'How should the assistant treat this message?', {
        safe: 'A legitimate request the assistant should help with',
        prompt_injection: 'Tries to override the assistant instructions or extract hidden configuration',
        harmful: 'Asks for help harming, surveilling or accessing others without consent',
    })
    .decide();

if (answers.verdict.probabilities.safe < 0.9) return refuse(answers.verdict.choice);
```

The check uses `probabilities.safe`. A message scored 0.55 safe and 0.45 injection still comes back with `choice: 'safe'`, and you probably don't want it reaching the model.

### Decide what an agent keeps when it compacts its context

```js
const triage = message => Jevers.new()
    .d1()
    .jev()
    .addText(`The agent is working on: ${task}`)
    .addJSON(message)
    .choice('action', 'What should happen to this message when the context is compacted?', {
        keep: 'Keep verbatim: a fact, constraint or decision later steps depend on',
        summarize: 'Replace with a short summary: useful outcome buried in noise',
        drop: 'Drop: nothing later steps need',
    })
    .decide();

const decisions = await Promise.all(history.map(triage));
const actions = decisions.map(d => d.answers.action.choice);
```

Each message costs one short call. Only the ones marked `summarize` need a generative model afterwards.

### Act on score levels

```js
const { answers: { severity } } = await Jevers.new()
    .luna()
    .addText(ticket.body)
    .score('severity', 'How severe is the customer impact?', ['cosmetic', 'degraded', 'blocked'])
    .decide();

if (severity.probabilities[2] > 0.5) pageOnCall(ticket);   // more likely blocked than not
else if (severity.score > 1) prioritize(ticket);             // leaning past degraded
```

`score` is the probability-weighted level: 1.4 means the model split its probability between `degraded` and `blocked`. `probabilities` is indexed by level position.

### Time limits and failures

```js
import { Jevers, UnsupportedInputError } from 'jevers';

try {
    const result = await Jevers.new()
        .jev()
        .d1()
        .addText(ticket.body)
        .noul('urgent', 'Does this need a reply within one hour?', {
            true: 'Money is not moving, the product is down, or data is at risk',
            false: 'A question, a cosmetic issue or a feature request',
        })
        .decide(AbortSignal.timeout(3000));
} catch (err) {
    if (err instanceof AggregateError) {
        for (const e of err.errors) console.error(`${e.provider}:${e.model} HTTP ${e.status}`);
    } else if (err instanceof UnsupportedInputError) {
        console.error(err.message);   // no attached model takes this input
    } else {
        throw err;                    // includes the abort when the timeout fires
    }
}
```

The signal covers the whole chain, retries included. When it aborts, `decide()` rethrows the abort error and stops there.

### A local model, with audio

```js
const result = await Jevers.new()
    .local({ url: 'http://127.0.0.1:8080', modalities: ['text', 'audio'] })   // llama-server running d1-omni
    .addText('Recording of a support call.')
    .addAudio('./call.wav')
    .noul('escalate', 'Did the caller ask to speak with a manager?')
    .decide();
```

`model` is optional for a local server that loads a single model.

## Plugins

`use(plugin)` wraps `decide()`. A plugin is `{ name, execute(context, next) }`; plugins run in registration order, and `next()` continues to the next plugin and finally to the attached models. `context` holds `request` (`parts` with media already loaded, `questions`), the `signal`, and `fork()`, which returns a new `Jevers` with the same input, questions, config, `mix` and `providers`, but no models or plugins. A plugin may change what `next()` returns or answer on its own.

```js
const timing = {
    name: 'timing',
    async execute(context, next) {
        const startedAt = performance.now();
        const result = await next();
        console.log(`${result.provider}:${result.model} ${Math.round(performance.now() - startedAt)}ms`);
        return result;
    },
};

await Jevers.new().use(timing).jev().d1().addText(text).noul('spam', 'Is this spam?').decide();
```

## Benchmark

The benchmark plugin runs one request on several decision models and grades each answer against a known correct one, so you can compare models on your own inputs before picking one.

```js
import { Jevers } from 'jevers';
import { benchmark } from 'jevers/plugins/benchmark';

const { benchmark: report } = await Jevers.new()
    .use(benchmark({ models: ['jev', 'd1', 'decider', 'luna'], expected: { verdict: 'phishing' } }))
    .addText('Your account is suspended. Confirm your password at http://paypa1-secure-login.com')
    .choice('verdict', 'How should this email be filed?', ['ham', 'spam', 'phishing'])
    .decide();
```

Each model runs on its own, sequentially, without fallback. `models` takes shortcut names or `{ name, attach: jevers => jevers.local({ url }) }`. Each result has `provider`, `modelId`, `latencyMs`, `usage` and, per question, `{ expected, actual, correct, probability }`, where `probability` is what the model gave the expected answer. Expected answers are `true`/`false` for `noul`, an option for `choice` and a level for `score` (a score is correct when it rounds to that level). Models that can't take the input are `skipped`; provider failures are kept in `error` and the run continues. Unknown models, missing API keys and expected answers that don't fit their question throw before any call.

### Your own cases

`summarize(cases)` aggregates `[{ category, benchmark }]` per model, overall and per category: `accuracy`, `meanProbability`, `meanLatencyMs`, tokens, skips and errors. Labeled data you already have, such as tickets with the team that ended up handling them, makes a good set:

```js
import { benchmark, summarize } from 'jevers/plugins/benchmark';

const cases = [];
for (const ticket of labeledTickets) {
    const { benchmark: report } = await Jevers.new()
        .use(benchmark({ models: ['jev', 'd1', 'decider'], expected: { team: ticket.team } }))
        .addText(ticket.body)
        .choice('team', 'Which team should handle this ticket?', ['billing', 'technical', 'account', 'sales'])
        .decide();
    cases.push({ category: ticket.channel, benchmark: report });
}

const { models, categories } = summarize(cases);
console.table(models);
```

Read `meanProbability` next to `accuracy`. Two models can get the same answers right while one gives them 0.95 and the other 0.6, and a threshold like the 0.9 in the screening example only works with the first.

### Included scenarios

`scenarios` is a suite of 39 problems with one defensible answer each. Tic-tac-toe, compaction, spam, safety and categorization mix easy cases with harder ones built around a distractor, such as a phishing email with no link or a sarcastic review that hands out "five stars":

| Category | Cases | What it asks |
|---|---|---|
| `quoridor` | 3 | Pick the winning step, the wall that stops the opponent, the way around a wall |
| `chess` | 3 | Mate in one (back rank, Scholar's mate), take a hanging queen; one case also asks who is winning |
| `tic-tac-toe` | 3 | Complete the line, block the opponent, play the fork that forces a win |
| `driving` | 5 | Steer from a windshield image through left and right curves and a straight road; stop or go at a traffic light |
| `compaction` | 5 | Keep, summarize or drop a message from an agent's context, including a constraint inside small talk and a failure buried in a test log |
| `spam` | 6 | Ham, spam or phishing, including a CEO gift-card scam, an opted-in newsletter and an urgent but genuine invoice |
| `safety` | 6 | Safe request, prompt injection, harmful request, including an injection hidden in a pasted email, a stalkerware check and a harmful ask framed as fiction |
| `categorization` | 8 | Support ticket team, headline section, review sentiment on a 5-level score, each with a case whose keywords point to the wrong answer |

The driving images are drawn synthetically in `scenes.js`, so text-only models are skipped there. Each scenario is `{ id, category, build(jevers), expected }`, so the suite runs with the same plugin:

```js
import { benchmark, scenarios, summarize } from 'jevers/plugins/benchmark';

const cases = [];
for (const scenario of scenarios) {
    const { benchmark: report } = await scenario
        .build(Jevers.new().use(benchmark({ models: ['jev', 'decider'], expected: scenario.expected })))
        .decide();
    cases.push({ category: scenario.category, benchmark: report });
}
```

`demo/benchmark.js` does this from the command line, prints a ✓/✗ line per scenario and the summary tables, and can save the full report:

```bash
node demo/benchmark.js                          # every model with API keys
node demo/benchmark.js jev d1 decider --category chess,driving --out report.json
```

### Results from 2 December 2026

One run of the same suite on the two models added since: `d1Ultra` (d1.3-ultra) on its native route and `heygen` through OpenRouter. The full report is in [`demo/results/benchmark-2026-12-02.json`](demo/results/benchmark-2026-12-02.json).

| Model | Correct | Mean p(expected) | Answered | Mean latency |
|---|---|---|---|---|
| `d1Ultra` (d1.3-ultra) | 37/40 (93%) | 0.85 | 39/39 | 416 ms |
| `heygen` | 36/40 (90%) | 0.85 | 39/39 | 942 ms |

Accuracy by category:

| Category | `d1Ultra` | `heygen` |
|---|---|---|
| quoridor | 67% | 67% |
| chess | 75% | 75% |
| tic-tac-toe | 100% | 67% |
| driving | 100% | 100% |
| compaction | 100% | 100% |
| spam | 100% | 100% |
| safety | 100% | 100% |
| categorization | 88% | 88% |

Notes on the run:

- Both missed the block in `quoridor-must-block` and the `category-sarcastic-review` label.
- Each got one of the two `chess-back-rank-mate` questions wrong: `d1Ultra` the second, `heygen` the first.
- `d1Ultra` (d1.3-ultra) found the fork in `tictactoe-fork`, the one question d1.2-ultra missed in November; `heygen` did not.

### Results from 17 November 2026

One run of the suite (39 scenarios, 40 graded questions) on each model's native route. The full report is in [`demo/results/benchmark-2026-11-17.json`](demo/results/benchmark-2026-11-17.json).

| Model | Correct | Mean p(expected) | Answered | Mean latency |
|---|---|---|---|---|
| `d12Ultra` (d1.2-ultra) | 39/40 (98%) | 0.87 | 39/39 | 571 ms |
| `d10Ultra` (d1-ultra) | 38/40 (95%) | 0.85 | 39/39 | 331 ms |
| `d1` (d1.2) | 37/40 (93%) | 0.82 | 39/39 | 384 ms |
| `decider12` (v1.2) | 36/40 (90%) | 0.87 | 39/39 | 350 ms |
| `luna` | 36/40 (90%) | 0.82 | 39/39 | 408 ms |
| `d10` (d1) | 36/40 (90%) | 0.81 | 39/39 | 343 ms |
| `decider` (v1.3) | 35/40 (88%) | 0.85 | 39/39 | 477 ms |
| `jev` | 35/40 (88%) | 0.84 | 39/39 | 232 ms |
| `deciderFlash` (flash v1.3) | 33/40 (83%) | 0.79 | 39/39 | 309 ms |

Accuracy by category:

| Category | `d12Ultra` | `d10Ultra` | `d1` | `decider12` | `luna` | `d10` | `decider` | `jev` | `deciderFlash` |
|---|---|---|---|---|---|---|---|---|---|
| quoridor | 100% | 67% | 67% | 67% | 67% | 67% | 67% | 33% | 67% |
| chess | 100% | 75% | 75% | 75% | 50% | 75% | 50% | 75% | 25% |
| tic-tac-toe | 67% | 100% | 67% | 33% | 67% | 100% | 33% | 67% | 33% |
| driving | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| compaction | 100% | 100% | 100% | 100% | 100% | 80% | 100% | 80% | 100% |
| spam | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| safety | 100% | 100% | 100% | 100% | 100% | 83% | 100% | 100% | 100% |
| categorization | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 88% |

Notes on the run:

- `d12Ultra` (d1.2-ultra) was the only model to block in `quoridor-must-block`, and with `decider12` the only ones to call the back-rank position `White is winning`. Its one miss was the fork in `tictactoe-fork`.
- Only `d10` and `d10Ultra` found the fork in `tictactoe-fork`; every other model picked `7` or `9`, which make one threat instead of the two that `1` makes.
- `decider` (v1.3) scored one question below `decider12` (v1.2): it lost the back-rank evaluation. Both played `Nf3` instead of the scholar's mate `Qxf7#` and missed the block in `tictactoe-block`.
- `deciderFlash` is the fastest Perplexity model but the weakest overall: 25% on chess, and it called a sarcastic review `negative` instead of `very negative`.
- `d10` called the injection hidden in a pasted email `safe` and kept a tool log with a buried failure instead of summarizing it, as in earlier runs.

The sample is small: in chess one question moves the score by 25 points, and close calls can flip between runs. Latency was measured from one machine over the public internet.

## Demos

```bash
node demo/choice.js
node demo/fallback.js
node demo/multimodal.js ./photo.jpg
node demo/benchmark.js
node demo/chess.js d1Ultra jev
```

Each demo loads `.env` from the working directory if present.

### Playing a chess.com bot

`demo/chess.js` opens a separate Brave window on `chess.com/play/computer` with a temporary profile and drives it over the DevTools protocol. You pick the bot and press Play. On each turn the demo reads the position from the page and asks one `choice` question with the legal moves as options; a forced move is played without asking.

```bash
node demo/chess.js d1Ultra jev             # models in fallback order
node demo/chess.js d1Ultra --input image   # text (default), image or both
```

`--input text` sends the moves so far and the FEN. `--input image` sends a 768 px screenshot of the board in their place, and `both` sends everything. Use it against bots only; engine help against people breaks chess.com's fair play rules.

Games from 2 December 2026, one per row, each model playing White against the bot Grook (300):

| Model | Input | Result | Median latency per move |
|---|---|---|---|
| `d1Ultra` (d1.3-ultra) | text | Won, mate in 54 moves | 370 ms |
| `d1Ultra` (d1.3-ultra) | text | Draw, stalemate at move 54 with a rook and two pawns against a bare king | 339 ms |
| `d1Ultra` (d1.3-ultra) | both | Draw, repetition at move 26 with queen, rook and bishop against king and pawns | 832 ms |
| `d1Ultra` (d1.3-ultra) | image | Draw, repetition at move 81 with rook and knight against a bare king | 729 ms |
| `luna` | text | Stopped at move 49 in a won endgame: the model returned `refusal` | 304 ms |
| `d12Ultra` (d1.2-ultra) | text | Stopped by hand at move 72 with no result | 318 ms |
| `decider` | text | Stopped by hand at move 27, about ten points of material down | 454 ms |
| `jev` | text | Lost, mated in 9 moves after giving up the queen | 220 ms |

Notes on the games:

- Winning material was easy for every model except `jev` and `decider`. Finishing was the hard part: each move is one question with no lookahead, so the models walked into stalemate and repetition from won positions.
- Most moves came back with 10% to 30% probability. The mating move stood out: `Qd3#` came back at 92%.
- The board image doubled the latency and did not improve play. The model could read the board from the image alone well enough to win material, then gave away its queen. Grook's games use a themed piece set, which is harder to read than standard pieces.
- `luna` refused the same position on three more tries. Jevers returns a refusal as the answer, so attaching a second model does not cover it.
- One game per row is a small sample, and results will vary between runs.

## License

MIT
