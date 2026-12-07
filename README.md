# Jungle Coder 🐒🍌

A coding game for kids. Write little programs that steer a monkey across the
jungle, collect every banana and reach the door. Over 100 levels the game
introduces real programming ideas one world at a time, in **English, Kazakh and
Russian**.

Free and open source: all 100 levels are unlocked, with no ads, no accounts and
no internet needed.

![Jungle Coder](docs/screenshots/1.png)

## The 10 worlds

| # | World | You learn |
|---|---|---|
| 1 | First Steps | `step(n)`, `turnLeft()`, `turnRight()` |
| 2 | Jungle Loops | `repeat(n) { ... }` |
| 3 | Nested Trails | loops inside loops |
| 4 | River Crossing | `jump()` over water and rocks |
| 5 | Smart Monkey | `if (waterAhead()) { ... }` |
| 6 | Fork in the Road | `if ... else` |
| 7 | Until the Goal | `while (!atGoal()) { ... }` |
| 8 | Custom Tricks | your own commands with `def name() { ... }` |
| 9 | Maze Master | `while` together with `if/else` |
| 10 | Grand Master | everything combined |

- **Concept-based stars.** You get 3 stars only if your solution actually uses
  the world's idea; a long chain of `step(1)` won't do it.
- **Tap-to-build editor** for tablets: command chips, block templates, undo, and
  no on-screen keyboard getting in the way.
- **Kid-friendly errors.** Syntax errors point to the line. Programs that never
  stop are halted safely, and the line being run is highlighted.
- **A new door spot each time.** The exit door moves to a random reachable tile
  on every load, so solutions can't simply be memorised.
- **Language from the device** (kk / ru / en), switchable in Settings.
- **Grown-up gate** (a times-table question) in front of "Unlock all levels".

## Install

Download `JungleCoder.apk` from the [latest release](../../releases/latest),
open it on an Android tablet (Android 7+), and allow "Install unknown apps" when
asked. It runs full screen in landscape.

The game is a single web page (`app/assets/index.html`), so it also runs in any
browser: open that file, or serve the `app/assets` folder.

## Build it yourself

No Gradle and no Android Studio: `build.sh` calls the Android SDK tools directly.
Before every build it runs `tests/verify.mjs`, which uses the game's own
interpreter to check all 100 levels:
- every level is solvable from every possible door position;
- the reference solution uses the world's concept;
- no two layouts are the same;
- runaway programs stop;
- error messages point to the right line.

Requirements: JDK 17, Node.js, and the Android SDK with `build-tools;36.0.0` and
`platforms;android-36`. On macOS with Homebrew:

```bash
brew install openjdk@17 node android-commandlinetools
sdkmanager "build-tools;36.0.0" "platforms;android-36"
node tests/verify.mjs        # level checks only
VC=5 VN=3.1 ./build.sh       # → JungleCoder.apk
```

Elsewhere, set `JAVA_HOME` and `ANDROID_HOME` first.

The first build makes your own signing key (`jungle-coder.jks` plus
`signing.pass`). Neither is committed. Keep them: Android only installs an update
over an app signed with the same key. To sign with a key you already have, pass
`KS_FILE=... KS_PASS_FILE=...`.

## How it's made

- `app/assets/index.html`: the whole game, including the levels, the
  interpreter for the mini-language, the editor and the translations.
- `app/java/.../MainActivity.java`: a small full-screen WebView wrapper.
- `tests/verify.mjs`: loads the real `index.html` and checks every level.

The first prototype was generated with Google Gemini from my prompts. It was then
fixed, extended to 100 verified levels, and packaged with
[Claude Code](https://claude.com/claude-code).

## License

[MIT](LICENSE)
