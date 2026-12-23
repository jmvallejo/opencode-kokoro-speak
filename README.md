# opencode-kokoro-speak

[![npm](https://img.shields.io/npm/v/opencode-kokoro-speak)](https://www.npmjs.com/package/opencode-kokoro-speak)
[![CI](https://github.com/jmvallejo/opencode-kokoro-speak/actions/workflows/ci.yml/badge.svg)](https://github.com/jmvallejo/opencode-kokoro-speak/actions/workflows/ci.yml)

Hear a short spoken summary of each reply in [OpenCode](https://opencode.ai). Speech is generated **on your machine** with [Kokoro](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) through [`kokoro-js`](https://www.npmjs.com/package/kokoro-js). There is no TTS server, speech API or extra API key. Summaries of longer replies are written by the model you are already using, which [costs a few tokens](#good-to-know).

- **Short summaries, not read-alouds.** When a reply finishes, you hear a sentence or three meant for the ear. The text streams as usual.
- **One voice at a time.** With several sessions open, the first to speak is left to finish.
- **A menu in the terminal.** Type `/kokoro` to turn speech on or off, choose a voice or play a test.
- **Stays out of the way.** Playback runs in the background and stops when you send your next message. Headless runs such as `opencode run` are silent.
- **28 voices**, American and British English.

## Requirements

- OpenCode V2 (tested on 2.6.3 and 2.6.7)
- About 500 MB of disk space: dependencies plus a model of about 100 MB
- An audio player: `afplay` (built into macOS), or `mpv`, `ffplay` or `aplay` on Linux and WSL

Developed on macOS with Apple silicon. It is tested on macOS and Linux, including installing it through OpenCode in a Linux container, but nobody has listened to it on real Linux or WSL hardware yet, so reports are welcome.

## Install

```bash
opencode plugin add opencode-kokoro-speak
```

This installs the plugin and adds it to your global OpenCode configuration.

Then, in OpenCode, type `/kokoro`, turn **Spoken summaries** on and choose **Play a test**. The first time takes longer, because the model is downloaded from Hugging Face.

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
| `/kokoro stop` | Stop the current playback, whichever session it came from |
| `/kokoro voices [en-us\|en-gb]` | List voices |
| `/kokoro voice <name>` | Choose a voice |
| `/kokoro lang <en-us\|en-gb>` | Choose a language |
| `/kokoro test [text]` | Play a sample |

## Good to know

- **What gets spoken.** The reply in the session on your screen, when it finishes. Short replies are read as they are.
- **First one wins.** If a reply finishes while another is being summarized or spoken, in any session, it is not spoken, then or later. A newer reply from the same session replaces its own.
- **Summaries cost a little.** A longer reply is sent to the model that wrote it in one extra request, without tools or history, to be summarized. If that fails or takes more than 15 seconds, the start of the reply is read. Expect speech a few seconds after the text, and longer with a slow local model.
- **Terminal UI only.** Desktop, web and headless runs do not speak.
- **Autocomplete also lists `/kokoro-set`.** It is what receives typed arguments.
- Settings are stored in `~/.cache/opencode-kokoro.json`, and the model and error log in `~/.cache/opencode-kokoro/`.
- **Audio is not kept.** Speech is generated in memory. On Linux and WSL it is piped to the player. macOS's `afplay` needs a file, so one is written to a folder only you can open and deleted before playback starts.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| `/kokoro` is missing | Reopen OpenCode. If it is still missing, run `opencode service restart`, which stops running sessions |
| Test plays, but replies are silent | Check `/kokoro status`, and keep the session on screen until the reply finishes |
| Nothing plays | Check that an audio player is installed |
| Anything else | Look in `~/.cache/opencode-kokoro/plugin.log` |

To uninstall, run `opencode plugin remove opencode-kokoro-speak`, then delete `~/.cache/opencode-kokoro.json` and `~/.cache/opencode-kokoro/`.

## How it works

| File | Role |
| --- | --- |
| `index.ts`, `src/server.ts` | The server part: speaking replies and interruption |
| `src/tui.ts`, `src/menu.ts` | The terminal part: the `/kokoro` menu and asking for replies to be spoken |
| `src/rpc.ts` | Calls from the menu to the server |
| `src/core.ts` | Commands and what gets spoken |
| `src/reply.ts` | Finds the finished reply and words the summary request |
| `src/tts.ts`, `src/tts-worker.ts` | Speech generation |
| `src/floor.ts` | One voice at a time across processes, and stopping it |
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

This plugin's code is [MIT](LICENSE) licensed. Its dependencies and the Kokoro model keep their own licenses and are downloaded separately, not included here. The model and `kokoro-js` are Apache-2.0.

`kokoro-js` uses `phonemizer`, which is labelled Apache-2.0 but includes [eSpeak NG](https://github.com/espeak-ng/espeak-ng), licensed under GPL-3.0-or-later. If you redistribute the plugin together with its dependencies, check what that requires of you.
