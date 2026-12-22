# opencode-kokoro-speak

Hear a short spoken summary of each reply in [OpenCode](https://opencode.ai). Speech is generated **on your machine** with [Kokoro](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) through [`kokoro-js`](https://www.npmjs.com/package/kokoro-js). There is no TTS server, API key or per-word cost, and your text is not sent anywhere to be spoken.

- **Short summaries, not read-alouds.** The model writes a sentence or three meant for the ear, then answers in text as usual.
- **A menu in the terminal.** Type `/kokoro` to turn speech on or off, choose a voice or play a test.
- **Stays out of the way.** Playback runs in the background and stops when you send your next message.
- **28 voices**, American and British English.

## Requirements

- OpenCode V2 (tested on 2.6.3)
- About 500 MB of disk space: dependencies plus a model of about 100 MB
- An audio player: `afplay` (built into macOS), or `mpv`, `ffplay` or `aplay` on Linux and WSL

Developed on macOS with Apple silicon. CI runs the tests on macOS and Linux, but nobody has listened to it on Linux or WSL yet, so reports are welcome.

## Install

Add the package to `~/.config/opencode/opencode.json`:

```jsonc
{ "plugins": ["opencode-kokoro-speak"] }
```

Then restart the background service so it picks up the new plugin. This stops running sessions.

```bash
opencode service restart
```

Open OpenCode, type `/kokoro`, turn **Spoken summaries** on and choose **Play a test**. The first time takes longer, because the model is downloaded from Hugging Face.

OpenCode V1 is not supported by the npm package.

## Update

Restarting OpenCode does not update an installed plugin. Run:

```bash
opencode plugin update opencode-kokoro-speak
```

## Use

Speech is off by default. In the terminal UI, `/kokoro` opens a menu that stays open until you press Escape. You can also type the arguments directly:

| Command | Effect |
| --- | --- |
| `/kokoro` | Open the menu |
| `/kokoro status` | Show the current settings |
| `/kokoro on`, `/kokoro off` | Turn spoken summaries on or off |
| `/kokoro stop` | Stop the current playback |
| `/kokoro voices [en-us\|en-gb]` | List voices |
| `/kokoro voice <name>` | Choose a voice |
| `/kokoro lang <en-us\|en-gb>` | Choose a language |
| `/kokoro test [text]` | Play a sample |

## Good to know

- **The model decides to speak.** While speech is on, it is asked to call the `speak` tool before writing its answer. Most replies are spoken, but a model can skip it. Tried with Claude and with Gemma 4 on Ollama.
- **Desktop and web apps** can play summaries, but `/kokoro` exists only in the terminal UI.
- **Autocomplete also lists `/kokoro-set`.** It is what receives typed arguments.
- **One-off `opencode run`** can cut audio short, because playback stops when OpenCode exits.
- Settings are stored in `~/.cache/opencode-kokoro.json`, and the model and error log in `~/.cache/opencode-kokoro/`.
- **Audio is not kept.** Speech is generated in memory. On Linux and WSL it is piped to the player. macOS's `afplay` needs a file, so one is written to a folder only you can open and deleted before playback starts.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| `/kokoro` is missing | Run `opencode service restart`, then reopen OpenCode |
| Test plays, but replies are silent | Check `/kokoro status`, then try a new session |
| Nothing plays | Check that an audio player is installed |
| Anything else | Look in `~/.cache/opencode-kokoro/plugin.log` |

To uninstall, remove the plugin from `opencode.json`, then delete `~/.cache/opencode-kokoro.json` and `~/.cache/opencode-kokoro/`.

## How it works

| File | Role |
| --- | --- |
| `index.ts`, `src/server.ts` | The server part: tool, prompt and interruption |
| `src/tui.ts`, `src/menu.ts` | The V2 `/kokoro` menu |
| `src/rpc.ts` | Calls from the menu to the server |
| `src/core.ts` | Commands, tool behaviour and system prompt |
| `src/instructions.ts` | Adds the prompt, including for `claude-agent` models |
| `src/tts.ts`, `src/tts-worker.ts` | Speech generation |
| `src/player.ts` | Background playback and interruption |
| `src/state.ts` | Saved settings |

The model runs in a child process that starts on first use. `onnxruntime-node` aborts when a Bun process that loaded a model exits, so loading it inside OpenCode would crash OpenCode on exit.

## Develop

To run a local copy, clone the repository, run `bun install` and put its full path in `plugins` instead of the package name. This needs [Bun](https://bun.com).

```bash
bun test     # includes real synthesis, so the first run downloads the model
bun check
```

## License

[MIT](LICENSE). The Kokoro model and `kokoro-js` are Apache-2.0 and are downloaded separately, not included here.
