# Completion flow

## Generation flow

The chat UI now uses `lib/engine/generation` for local and remote replies, summaries and titles.
Continuation preferences live in `lib/state/generationSettingsStore.ts`.

```text
action.ts
  reserve operation → create/select reply → background execution → finally release

fields.ts
  obtainFields: participants, connection, formatting, samplers, preferences and token caches

flow/completion.ts
  completion loaders and callbacks
  optional summary → build context → execute → save → optional title

flow/summary.ts
  selected range/background or consolidation inputs
  summary loaders and callbacks → build context → execute → accept or retain draft

flow/title.ts
  committed conversation and title source
  title loaders and callbacks → build context → execute → rename
```

Each flow is independently callable and receives ordinary fields. Completion passes its
selected configuration to composed summary/title flows. Request overrides are local to
each flow. There is no universal request dispatcher or flow state machine.

`request.ts` selects remote or native execution. `local.ts` selects/loads the model and
handles native streaming, reasoning, timings and the existing KV policy. `Local/format.ts`
formats built-in templates and continuations, or accepts the builder's custom text prompt.
Local execution does not construct a dummy API configuration or call the old generation pipeline.

The store tracks operations by chat. Concurrent remote mode has no numeric cap; disabled
concurrency permits one operation. One operation per chat is enforced. Cancellation holds
capacity until execution settles. Local mode permits one operation. Model loading/unloading
blocks local admission. Mode switching shows a busy toast until generations and model
operations finish.

Local replies and manual summaries share model selection: reuse the loaded model, otherwise
use a character link, then the autoload/recent-model preference. The loaded session determines
context capacity. Summaries and titles use the same native session but do not restore or save
persisted chat KV files. Replies preserve the existing mismatch-warning and save preferences.

`contextBuilder.ts` receives separate metadata and message-loading callbacks. The storage
queries return metadata or message content; the builder merges replacements and fits the
context. Stored token counts guide body retrieval and context budgeting; formatting overhead
is estimated without retokenizing history. No loader uses a metadata-mode flag.
Recursive compression has a configurable threshold based on summary tokens as a percentage
of prompt capacity, in addition to the ordinary automatic-summary threshold.

Request sources use the existing token reservation and `retrieve` mechanism. `before_system`
prepends to the existing system prompt. Summary coverage includes only uncovered messages
actually sent; prior summaries supply background. Draft continuation supplies an assistant
prefix and retains the configured `endWithUserTurn` fallback. Its conservative reservation
can leave a little unused context space. An oversized system prompt is warned about; source
content retains ordinary fitting behavior. No separate overflow policy is applied to title requests.
Summary instructions come from the configured prompt without appended flow-specific text.
Basic and recursive summaries have separate editable prompts in the summary settings store.
Text completion rendering uses the collected token budget without retokenizing the final prompt.

`APIBuilder.executeRequest` normalizes structured reasoning and inline think tags and awaits
flow callbacks. Each flow owns its output accumulation. Failed completions discard output;
cancelled completions save partial output. Chat actions publish persistence before the
operation is released. Summary-only cancellation retains the draft and allows automatic
composition to continue with available history. Titles do not alter reply output or stats.
Stop during saving aborts the controller without interrupting persistence; the next request's
signal check prevents it from starting. Completion callbacks run outside request error handling,
so a save failure cannot trigger a cancellation callback or a second save attempt.

Tool execution remains deferred.
