using UnityEngine;

namespace LearnPlay
{
    /// <summary>Plays voice clips (if present) and gentle synthesized sounds. No audio assets required.</summary>
    public class Sfx : MonoBehaviour
    {
        static Sfx inst;
        AudioSource src;
        AudioClip tap, chime, boop;

        // Pentatonic notes for the fallback "prompt" sound.
        static readonly float[] Scale = { 523.25f, 587.33f, 659.25f, 783.99f, 880f };

        public static void Init(GameObject host)
        {
            inst = host.AddComponent<Sfx>();
            inst.src = host.AddComponent<AudioSource>();
            inst.src.playOnAwake = false;
            inst.src.volume = 0.8f;
            inst.tap = Tone(0.08f, 660f);
            inst.chime = Tone(0.14f, 523.25f, 659.25f, 783.99f, 1046.5f);
            inst.boop = Tone(0.18f, 330f, 294f);
        }

        public static void Tap() { Play(inst.tap); }
        public static void Chime() { Play(inst.chime); }
        public static void Boop() { Play(inst.boop); }

        /// <summary>Speak the item: its voice clip if one exists, otherwise a friendly note.</summary>
        public static void Say(LessonItem item)
        {
            if (inst == null || item == null) return;
            if (!string.IsNullOrEmpty(item.voice))
            {
                var clip = Resources.Load<AudioClip>(item.voice);
                if (clip != null) { Play(clip); return; }
            }
            int h = Mathf.Abs((item.id ?? "").GetHashCode()) % Scale.Length;
            Play(Tone(0.25f, Scale[h]));
        }

        static void Play(AudioClip c)
        {
            if (inst == null || c == null) return;
            inst.src.Stop();
            inst.src.PlayOneShot(c);
        }

        static AudioClip Tone(float noteSeconds, params float[] freqs)
        {
            const int rate = 44100;
            int per = (int)(noteSeconds * rate);
            var data = new float[per * freqs.Length];
            for (int n = 0; n < freqs.Length; n++)
                for (int i = 0; i < per; i++)
                {
                    float t = (float)i / per;
                    float env = Mathf.Min(t * 20f, 1f) * (1f - t);
                    data[n * per + i] = Mathf.Sin(2f * Mathf.PI * freqs[n] * i / rate) * env * 0.4f;
                }
            var clip = AudioClip.Create("tone", data.Length, 1, rate, false);
            clip.SetData(data, 0);
            return clip;
        }
    }
}
