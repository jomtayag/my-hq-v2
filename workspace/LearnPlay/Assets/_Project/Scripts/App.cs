using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace LearnPlay
{
    /// <summary>
    /// Entire app: main menu + one generic "tap the match" activity driven by lesson JSON.
    /// Creates itself at startup, so any scene (or an empty one) works.
    /// </summary>
    public class App : MonoBehaviour
    {
        static readonly Color Background = new Color(1f, 0.97f, 0.88f);
        static readonly Color Gold = new Color(1f, 0.78f, 0.1f);

        RectTransform root;
        string[] activities = { "letters", "numbers", "shapes", "colors" };
        Color[] themes =
        {
            new Color(1f, 0.55f, 0.45f), new Color(0.4f, 0.75f, 1f),
            new Color(0.55f, 0.85f, 0.5f), new Color(0.75f, 0.6f, 1f)
        };

        // Game state
        LessonSet set;
        string mode;
        List<LessonItem> order;
        int round, wrongThisRound;
        bool locked;
        LessonItem target;
        RectTransform promptArea, choiceArea, correctButton;
        Image[] stars;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Boot()
        {
            if (FindObjectOfType<App>() == null) new GameObject("LearnPlay").AddComponent<App>();
        }

        void Awake()
        {
            Ui.Font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            Sfx.Init(gameObject);

            if (Camera.allCamerasCount == 0)
            {
                var cam = new GameObject("Camera").AddComponent<Camera>();
                cam.clearFlags = CameraClearFlags.SolidColor;
                cam.backgroundColor = Background;
                cam.tag = "MainCamera";
            }

            var cgo = new GameObject("Canvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            cgo.transform.SetParent(transform, false);
            var canvas = cgo.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            var scaler = cgo.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1920, 1080);
            scaler.matchWidthOrHeight = 0.5f;
            root = cgo.GetComponent<RectTransform>();

            if (FindObjectOfType<EventSystem>() == null)
                new GameObject("EventSystem", typeof(EventSystem), typeof(StandaloneInputModule));

            ShowMenu();
        }

        void Clear()
        {
            StopAllCoroutines();
            for (int i = root.childCount - 1; i >= 0; i--) Destroy(root.GetChild(i).gameObject);
        }

        void Backdrop(Color tint)
        {
            var bg = Ui.Rect(root, "Backdrop", 0, 0, 1, 1);
            Ui.Img(bg, null, Color.Lerp(Background, tint, 0.25f));
            bg.GetComponent<Image>().preserveAspect = false;
        }

        // ---------------------------------------------------------------- Menu

        void ShowMenu()
        {
            Clear();
            Backdrop(Color.white);
            for (int i = 0; i < 4; i++)
            {
                int col = i % 2, row = i / 2;
                float x0 = col == 0 ? 0.05f : 0.52f, y0 = row == 0 ? 0.52f : 0.05f;
                string act = activities[i];
                var b = Ui.Button(root, act, x0, y0, x0 + 0.43f, y0 + 0.43f, themes[i], () => StartGame(act));
                MenuIcon(b, act);
            }
        }

        void MenuIcon(RectTransform b, string act)
        {
            switch (act)
            {
                case "letters":
                    Ui.Label(Ui.Inset(b, 0.15f), "Aa", Color.white);
                    break;
                case "numbers":
                    Ui.Label(Ui.Inset(b, 0.15f), "123", Color.white);
                    break;
                case "shapes":
                    {
                        string[] s = { "circle", "square", "triangle" };
                        for (int i = 0; i < 3; i++)
                            Ui.Img(Ui.Rect(b, "s", 0.08f + i * 0.29f, 0.3f, 0.36f + i * 0.29f, 0.7f), Sprites.Get(s[i]), Color.white);
                        break;
                    }
                default:
                    {
                        Color[] c = { new Color(0.9f, 0.2f, 0.2f), new Color(1f, 0.85f, 0.2f), new Color(0.2f, 0.45f, 0.95f) };
                        for (int i = 0; i < 3; i++)
                            Ui.Img(Ui.Rect(b, "c", 0.08f + i * 0.29f, 0.3f, 0.36f + i * 0.29f, 0.7f), Sprites.Get("circle"), c[i]);
                        break;
                    }
            }
        }

        // ---------------------------------------------------------------- Activity

        void StartGame(string activity)
        {
            set = LessonLoader.Load(activity);
            if (set == null || set.items == null || set.items.Length < 3)
            {
                Debug.LogWarning("LearnPlay: activity '" + activity + "' needs at least 3 items.");
                return;
            }
            mode = activity;
            int idx = System.Array.IndexOf(activities, activity);
            Clear();
            Backdrop(idx >= 0 ? themes[idx] : Color.white);

            Ui.Button(root, "Home", 0.02f, 0.84f, 0.13f, 0.98f, Color.white, ShowMenu);
            Ui.Img(Ui.Inset(root.Find("Home"), 0.15f), Sprites.Get("home"), Ui.Ink);

            int total = Mathf.Max(1, set.rounds);
            var starRow = Ui.Rect(root, "Stars", 0.5f, 0.86f, 0.98f, 0.98f);
            stars = new Image[total];
            for (int i = 0; i < total; i++)
            {
                var s = Ui.Rect(starRow, "Star", (float)i / total, 0, (i + 1f) / total, 1);
                stars[i] = Ui.Img(s, Sprites.Get("star"), new Color(0, 0, 0, 0.12f));
            }

            promptArea = Ui.Rect(root, "Prompt", 0.22f, 0.45f, 0.78f, 0.86f);
            choiceArea = Ui.Rect(root, "Choices", 0f, 0.04f, 1f, 0.42f);

            order = new List<LessonItem>(set.items);
            Shuffle(order);
            round = 0;
            NextRound();
        }

        string Key(LessonItem it)
        {
            switch (mode)
            {
                case "letters": return it.label;
                case "numbers": return it.count.ToString();
                case "shapes": return it.shape;
                default: return it.color;
            }
        }

        void NextRound()
        {
            if (round >= stars.Length) { Finish(); return; }
            foreach (Transform t in promptArea) Destroy(t.gameObject);
            foreach (Transform t in choiceArea) Destroy(t.gameObject);

            target = order[round % order.Count];
            wrongThisRound = 0;
            locked = false;

            var options = new List<LessonItem> { target };
            var pool = new List<LessonItem>(set.items);
            Shuffle(pool);
            foreach (var it in pool)
            {
                if (options.Count == 3) break;
                if (it == target || Key(it) == Key(target)) continue;
                bool dup = false;
                foreach (var o in options) if (Key(o) == Key(it)) dup = true;
                if (!dup) options.Add(it);
            }
            foreach (var it in pool) if (options.Count < 3 && !options.Contains(it)) options.Add(it);
            Shuffle(options);

            // Prompt (tap to hear again)
            var pb = Ui.Button(promptArea, "PromptButton", 0, 0, 1, 1, new Color(1, 1, 1, 0.75f), () => Sfx.Say(target));
            RenderPrompt(Ui.Inset(pb, 0.08f), target);

            for (int i = 0; i < 3; i++)
            {
                var item = options[i];
                RectTransform btn = null;
                btn = Ui.Button(choiceArea, "Choice", 0.04f + i * 0.32f, 0, 0.32f + i * 0.32f, 1, Color.white,
                    () => Choose(item, btn));
                RenderChoice(Ui.Inset(btn, 0.15f), item);
                if (item == target) correctButton = btn;
            }
            Sfx.Say(target);
            StartCoroutine(Pop(pb));
        }

        void RenderPrompt(RectTransform area, LessonItem it)
        {
            switch (mode)
            {
                case "letters": Ui.Label(area, it.label, it.Color); break;
                case "shapes": Ui.Img(area, Sprites.Get(it.shape), new Color(0.35f, 0.38f, 0.5f)); break;
                case "colors": Ui.Img(area, Sprites.Get("circle"), it.Color); break;
                case "numbers":
                    {
                        int n = Mathf.Clamp(it.count, 1, 20);
                        int cols = n <= 5 ? n : Mathf.CeilToInt(n / 2f);
                        int rows = n <= 5 ? 1 : 2;
                        for (int i = 0; i < n; i++)
                        {
                            int r = i / cols, c = i % cols;
                            float w = 1f / cols, h = 1f / rows;
                            var d = Ui.Rect(area, "Dot", c * w + 0.01f, 1f - (r + 1) * h + 0.01f, (c + 1) * w - 0.01f, 1f - r * h - 0.01f);
                            Ui.Img(d, Sprites.Get("circle"), it.Color);
                        }
                        break;
                    }
            }
        }

        void RenderChoice(RectTransform area, LessonItem it)
        {
            switch (mode)
            {
                case "letters": Ui.Label(area, it.label, it.Color); break;
                case "numbers": Ui.Label(area, it.count.ToString(), it.Color); break;
                case "shapes": Ui.Img(area, Sprites.Get(it.shape), it.Color); break;
                default: Ui.Img(area, Sprites.Get("circle"), it.Color); break;
            }
        }

        void Choose(LessonItem item, RectTransform btn)
        {
            if (locked) return;
            if (item == target)
            {
                locked = true;
                Sfx.Chime();
                stars[round].color = Gold;
                StartCoroutine(Pop(stars[round].rectTransform));
                StartCoroutine(Pop(btn));
                round++;
                StartCoroutine(After(1.4f, NextRound));
            }
            else
            {
                // Gentle nudge only: no penalty, no fail state.
                Sfx.Boop();
                StartCoroutine(Wobble(btn));
                wrongThisRound++;
                if (wrongThisRound >= 2) StartCoroutine(Pulse(correctButton));
            }
        }

        void Finish()
        {
            foreach (Transform t in promptArea) Destroy(t.gameObject);
            foreach (Transform t in choiceArea) Destroy(t.gameObject);
            Sfx.Chime();
            var big = Ui.Rect(promptArea, "BigStar", 0, 0, 1, 1);
            Ui.Img(big, Sprites.Get("star"), Gold);
            StartCoroutine(Pop(big));
            Ui.Img(Ui.Inset(Ui.Button(choiceArea, "Again", 0.08f, 0.05f, 0.46f, 0.95f, new Color(0.55f, 0.85f, 0.5f),
                () => StartGame(mode)), 0.2f), Sprites.Get("play"), Color.white);
            Ui.Img(Ui.Inset(Ui.Button(choiceArea, "Home", 0.54f, 0.05f, 0.92f, 0.95f, Color.white, ShowMenu), 0.2f),
                Sprites.Get("home"), Ui.Ink);
        }

        // ---------------------------------------------------------------- Helpers

        static void Shuffle<T>(IList<T> list)
        {
            for (int i = list.Count - 1; i > 0; i--)
            {
                int j = Random.Range(0, i + 1);
                var t = list[i]; list[i] = list[j]; list[j] = t;
            }
        }

        IEnumerator After(float seconds, System.Action act)
        {
            yield return new WaitForSeconds(seconds);
            act();
        }

        IEnumerator Pop(RectTransform r)
        {
            for (float t = 0; t < 0.35f && r != null; t += Time.deltaTime)
            {
                r.localScale = Vector3.one * (1f + 0.25f * Mathf.Sin(t / 0.35f * Mathf.PI));
                yield return null;
            }
            if (r != null) r.localScale = Vector3.one;
        }

        IEnumerator Wobble(RectTransform r)
        {
            for (float t = 0; t < 0.4f && r != null; t += Time.deltaTime)
            {
                r.localEulerAngles = new Vector3(0, 0, Mathf.Sin(t * 40f) * 6f * (1f - t / 0.4f));
                yield return null;
            }
            if (r != null) r.localEulerAngles = Vector3.zero;
        }

        IEnumerator Pulse(RectTransform r)
        {
            for (int k = 0; k < 2 && r != null; k++) yield return Pop(r);
        }
    }
}
