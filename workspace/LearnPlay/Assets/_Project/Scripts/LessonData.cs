using System;
using UnityEngine;

namespace LearnPlay
{
    /// <summary>One thing to learn (a letter, number, shape or color). Filled from JSON.</summary>
    [Serializable]
    public class LessonItem
    {
        public string id;
        public string label;   // letters: the glyph shown
        public string shape;   // shapes: circle, square, triangle, star, heart, diamond, rectangle, oval
        public string color;   // hex, e.g. #E53935
        public int count;      // numbers: how many dots / the numeral
        public string voice;   // optional AudioClip path under Resources/, e.g. Voice/letter_A

        public Color Color
        {
            get { return ColorUtility.TryParseHtmlString(color, out var c) ? c : new Color(0.3f, 0.5f, 0.9f); }
        }
    }

    /// <summary>A set of items for one activity, loaded from Resources/Lessons/{activity}.json.</summary>
    [Serializable]
    public class LessonSet
    {
        public string activity;
        public int rounds = 5;
        public LessonItem[] items;
    }

    public static class LessonLoader
    {
        public static LessonSet Load(string activity)
        {
            var asset = Resources.Load<TextAsset>("Lessons/" + activity);
            if (asset == null)
            {
                Debug.LogWarning("LearnPlay: missing lesson file Resources/Lessons/" + activity + ".json");
                return null;
            }
            try
            {
                var set = JsonUtility.FromJson<LessonSet>(asset.text);
                if (string.IsNullOrEmpty(set.activity)) set.activity = activity;
                return set;
            }
            catch (Exception e)
            {
                Debug.LogWarning("LearnPlay: bad lesson file " + activity + ": " + e.Message);
                return null;
            }
        }
    }
}
