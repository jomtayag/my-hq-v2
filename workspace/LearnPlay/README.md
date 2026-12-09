# LearnPlay

A calm, picture-first learning game for children aged 3-7. Four short mini-games (about 1-2 minutes each): **letters, numbers, shapes, colors**. No ads, no purchases, no data collection, no network, no saved data. No text is needed to navigate, and there are no fail states: a wrong tap just wobbles and plays a soft sound, and after two wrong taps the right answer pulses.

Unity version: **2022.3 LTS** (project file says 2022.3.62f1; any 2022.3.x opens it, newer editors will offer an upgrade). Only built-in packages are used (uGUI, audio).

## Run it
1. Unity Hub -> Add -> select this `LearnPlay` folder -> open with 2022.3 LTS.
2. On first open, `Assets/Editor/ProjectSetup.cs` creates `Assets/_Project/Scenes/Main.unity` and adds it to Build Settings. (Or use menu **LearnPlay > Create Main Scene**.)
3. Press Play. Tap/click a big tile in the menu. In an activity, tap the top card to hear the prompt again, tap the matching answer below. Five stars = done; then replay or go home.

The UI is generated in code at startup (`App.cs`), so any scene works, even an empty one.

## How a round works
Each activity shows a prompt (a letter, a group of dots, a gray shape silhouette, or a color) and 3 big answers. Prompt sound plays automatically; tap the prompt to replay.

## Add or change lessons (no code)
Lessons are JSON in `Assets/_Project/Resources/Lessons/` (`letters.json`, `numbers.json`, `shapes.json`, `colors.json`). Add an entry to `items` (at least 3 per file):

```json
{ "id": "I", "label": "I", "color": "#3949AB", "voice": "Voice/letter_I" }
```

| Field   | Used by | Meaning |
|---------|---------|---------|
| `id`    | all     | unique name |
| `label` | letters | glyph shown |
| `count` | numbers | numeral and number of dots (1-20) |
| `shape` | shapes  | `circle square triangle star heart diamond rectangle oval` |
| `color` | all     | hex color |
| `voice` | all     | optional audio path under `Resources/` without extension |

`rounds` (default 5) sets how many questions (stars) per play.

## Add voice prompts
Drop audio clips (wav/ogg) in `Assets/_Project/Resources/Voice/` named to match `voice`, e.g. `letter_A.wav`, `shape_star.wav`, `color_red.wav`. If a clip is missing, a short friendly tone plays instead, so the game still works without recordings.

## Layout
- `Assets/_Project/Scripts/` - `App` (menu + activity), `LessonData` (JSON loading), `Sprites` (generated shapes), `Sfx` (sounds), `Ui` (helpers)
- `Assets/_Project/Resources/Lessons/` - lesson data
- `Assets/Editor/ProjectSetup.cs` - scene + settings bootstrap

## Not included yet
Recorded voice clips, character art, music, a parent gate, localization, and playtesting with children aged 3-7.
