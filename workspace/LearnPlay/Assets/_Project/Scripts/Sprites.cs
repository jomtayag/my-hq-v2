using System;
using System.Collections.Generic;
using UnityEngine;

namespace LearnPlay
{
    /// <summary>Generates white shape sprites at runtime so the project needs no art assets.</summary>
    public static class Sprites
    {
        const int N = 256;
        static readonly Dictionary<string, Sprite> cache = new Dictionary<string, Sprite>();
        static Sprite rounded;

        /// <summary>9-sliced rounded rectangle for buttons and panels.</summary>
        public static Sprite Rounded
        {
            get
            {
                if (rounded != null) return rounded;
                const int s = 128;
                const float r = 44f;
                var tex = NewTexture(s);
                var px = new Color32[s * s];
                for (int y = 0; y < s; y++)
                    for (int x = 0; x < s; x++)
                    {
                        float cx = Mathf.Clamp(x + 0.5f, r, s - r);
                        float cy = Mathf.Clamp(y + 0.5f, r, s - r);
                        float d = Vector2.Distance(new Vector2(x + 0.5f, y + 0.5f), new Vector2(cx, cy));
                        float a = Mathf.Clamp01(r - d + 0.5f);
                        px[y * s + x] = new Color32(255, 255, 255, (byte)(a * 255));
                    }
                tex.SetPixels32(px);
                tex.Apply();
                rounded = Sprite.Create(tex, new Rect(0, 0, s, s), new Vector2(0.5f, 0.5f), 100f, 0,
                    SpriteMeshType.FullRect, new Vector4(48, 48, 48, 48));
                return rounded;
            }
        }

        public static Sprite Get(string shape)
        {
            if (string.IsNullOrEmpty(shape)) shape = "circle";
            if (cache.TryGetValue(shape, out var sp)) return sp;
            Func<float, float, bool> inside;
            switch (shape)
            {
                case "square": inside = (x, y) => Mathf.Abs(x) <= 0.78f && Mathf.Abs(y) <= 0.78f; break;
                case "rectangle": inside = (x, y) => Mathf.Abs(x) <= 0.92f && Mathf.Abs(y) <= 0.55f; break;
                case "oval": inside = (x, y) => (x * x) / 0.81f + (y * y) / 0.36f <= 1f; break;
                case "diamond": inside = (x, y) => Mathf.Abs(x) + Mathf.Abs(y) <= 0.92f; break;
                case "triangle":
                    inside = Poly(new[] { new Vector2(0, 0.85f), new Vector2(-0.9f, -0.7f), new Vector2(0.9f, -0.7f) });
                    break;
                case "play":
                    inside = Poly(new[] { new Vector2(-0.6f, 0.8f), new Vector2(0.8f, 0), new Vector2(-0.6f, -0.8f) });
                    break;
                case "star": inside = Poly(StarPoints()); break;
                case "heart":
                    inside = (x, y) =>
                    {
                        float a = x * 1.25f, b = y * 1.25f + 0.15f;
                        float v = a * a + b * b - 1f;
                        return v * v * v - a * a * b * b * b <= 0f;
                    };
                    break;
                case "home":
                    {
                        var roof = Poly(new[] { new Vector2(0, 0.9f), new Vector2(-0.95f, 0.1f), new Vector2(0.95f, 0.1f) });
                        inside = (x, y) => roof(x, y) || (Mathf.Abs(x) <= 0.6f && y >= -0.8f && y <= 0.15f);
                        break;
                    }
                default: inside = (x, y) => x * x + y * y <= 0.85f * 0.85f; break;
            }
            sp = Make(inside);
            cache[shape] = sp;
            return sp;
        }

        static Vector2[] StarPoints()
        {
            var pts = new Vector2[10];
            for (int i = 0; i < 10; i++)
            {
                float ang = Mathf.PI / 2f + i * Mathf.PI / 5f;
                float r = i % 2 == 0 ? 0.95f : 0.4f;
                pts[i] = new Vector2(Mathf.Cos(ang) * r, Mathf.Sin(ang) * r - 0.05f);
            }
            return pts;
        }

        static Func<float, float, bool> Poly(Vector2[] p)
        {
            return (x, y) =>
            {
                bool c = false;
                for (int i = 0, j = p.Length - 1; i < p.Length; j = i++)
                    if ((p[i].y > y) != (p[j].y > y) &&
                        x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x)
                        c = !c;
                return c;
            };
        }

        static Texture2D NewTexture(int size)
        {
            return new Texture2D(size, size, TextureFormat.RGBA32, false)
            {
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear
            };
        }

        static Sprite Make(Func<float, float, bool> inside)
        {
            var tex = NewTexture(N);
            var px = new Color32[N * N];
            for (int j = 0; j < N; j++)
                for (int i = 0; i < N; i++)
                {
                    int hit = 0;
                    for (int sy = 0; sy < 2; sy++)
                        for (int sx = 0; sx < 2; sx++)
                        {
                            float x = (i + 0.25f + sx * 0.5f) / N * 2f - 1f;
                            float y = (j + 0.25f + sy * 0.5f) / N * 2f - 1f;
                            if (inside(x, y)) hit++;
                        }
                    px[j * N + i] = new Color32(255, 255, 255, (byte)(hit * 255 / 4));
                }
            tex.SetPixels32(px);
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, N, N), new Vector2(0.5f, 0.5f), 100f);
        }
    }
}
