using UnityEngine;
using UnityEngine.Events;
using UnityEngine.UI;

namespace LearnPlay
{
    /// <summary>Tiny helpers for building anchor-based uGUI in code.</summary>
    public static class Ui
    {
        public static Font Font;
        public static readonly Color Ink = new Color(0.2f, 0.22f, 0.42f);

        public static RectTransform Rect(Transform parent, string name, float x0, float y0, float x1, float y1)
        {
            var go = new GameObject(name, typeof(RectTransform));
            var r = go.GetComponent<RectTransform>();
            r.SetParent(parent, false);
            r.anchorMin = new Vector2(x0, y0);
            r.anchorMax = new Vector2(x1, y1);
            r.offsetMin = r.offsetMax = Vector2.zero;
            return r;
        }

        public static Image Img(RectTransform r, Sprite sprite, Color color, bool sliced = false)
        {
            var i = r.gameObject.AddComponent<Image>();
            i.sprite = sprite;
            i.color = color;
            i.raycastTarget = false;
            if (sliced) i.type = Image.Type.Sliced; else i.preserveAspect = true;
            return i;
        }

        public static Text Label(RectTransform r, string text, Color color)
        {
            var t = r.gameObject.AddComponent<Text>();
            t.font = Font;
            t.text = text;
            t.color = color;
            t.fontStyle = FontStyle.Bold;
            t.alignment = TextAnchor.MiddleCenter;
            t.resizeTextForBestFit = true;
            t.resizeTextMinSize = 20;
            t.resizeTextMaxSize = 500;
            t.raycastTarget = false;
            return t;
        }

        /// <summary>Big rounded button. Add content as children of the returned rect.</summary>
        public static RectTransform Button(Transform parent, string name, float x0, float y0, float x1, float y1,
            Color bg, UnityAction onClick)
        {
            var r = Rect(parent, name, x0, y0, x1, y1);
            var img = Img(r, Sprites.Rounded, bg, true);
            img.raycastTarget = true;
            var b = r.gameObject.AddComponent<Button>();
            b.targetGraphic = img;
            var cb = b.colors;
            cb.highlightedColor = new Color(1f, 1f, 1f, 1f);
            cb.pressedColor = new Color(0.85f, 0.85f, 0.85f, 1f);
            b.colors = cb;
            b.onClick.AddListener(() => Sfx.Tap());
            b.onClick.AddListener(onClick);
            return r;
        }

        public static RectTransform Inset(Transform parent, float m = 0.12f)
        {
            return Rect(parent, "Content", m, m, 1f - m, 1f - m);
        }
    }
}
