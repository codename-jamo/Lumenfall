using System.Collections.Generic;

namespace Lumenfall.UI
{
    public enum Hint
    {
        HearthPressure,
        TrapsNeedLight,
        ClearNest,
        DriveHearth,
    }

    /// <summary>
    /// One-time tips for new players. The HUD asks for a hint when its moment comes; each hint shows
    /// once, one at a time, and is remembered (as a comma list the HUD saves) so it never repeats.
    /// Pure C# so it's covered by EditMode tests.
    /// </summary>
    public class FirstRunHints
    {
        public const float ShowSeconds = 7f;
        public const float FadeSeconds = 0.4f;

        readonly HashSet<Hint> m_Seen = new HashSet<Hint>();
        readonly Queue<Hint> m_Queue = new Queue<Hint>();

        public FirstRunHints(string saved = null)
        {
            if (string.IsNullOrEmpty(saved))
            {
                return;
            }
            foreach (string part in saved.Split(','))
            {
                // Unknown names (from a newer or older build) are ignored, not fatal.
                if (System.Enum.TryParse(part.Trim(), out Hint hint) && System.Enum.IsDefined(typeof(Hint), hint))
                {
                    m_Seen.Add(hint);
                }
            }
        }

        public static string Text(Hint hint)
        {
            switch (hint)
            {
                case Hint.HearthPressure: return "Stand in the Hearth's light to refill pressure";
                case Hint.TrapsNeedLight: return "Traps stall in the dark — build where it's lit";
                case Hint.ClearNest: return "Clear the nest, then press E to raise a beacon";
                case Hint.DriveHearth: return "The Hearth rolls on to each beacon you relight — press E at the wagon to drive";
                default: return string.Empty;
            }
        }

        /// <summary>The hint on screen, or null.</summary>
        public Hint? Current { get; private set; }

        /// <summary>Seconds the current hint has been on screen.</summary>
        public float Age { get; private set; }

        /// <summary>0..1 opacity of the current hint (fades in and out).</summary>
        public float Alpha
        {
            get
            {
                if (Current == null) return 0f;
                float fadeIn = Age / FadeSeconds;
                float fadeOut = (ShowSeconds - Age) / FadeSeconds;
                float a = fadeIn < fadeOut ? fadeIn : fadeOut;
                return a < 0f ? 0f : a > 1f ? 1f : a;
            }
        }

        /// <summary>True when the seen set changed and should be saved (cleared by <see cref="Save"/>).</summary>
        public bool Dirty { get; private set; }

        public bool Seen(Hint hint) => m_Seen.Contains(hint);

        /// <summary>Asks for a hint now. Ignored if it was already shown or is waiting. Returns whether it was queued.</summary>
        public bool Request(Hint hint)
        {
            if (m_Seen.Contains(hint) || Current == hint || m_Queue.Contains(hint))
            {
                return false;
            }
            m_Queue.Enqueue(hint);
            if (Current == null)
            {
                ShowNext();
            }
            return true;
        }

        public void Tick(float deltaTime)
        {
            if (Current == null)
            {
                return;
            }
            Age += deltaTime;
            if (Age >= ShowSeconds)
            {
                Current = null;
                ShowNext();
            }
        }

        void ShowNext()
        {
            if (m_Queue.Count == 0)
            {
                return;
            }
            Current = m_Queue.Dequeue();
            Age = 0f;
            // Remembered as soon as it shows, so quitting mid-hint doesn't bring it back.
            m_Seen.Add(Current.Value);
            Dirty = true;
        }

        /// <summary>The seen hints as a comma list to store; clears <see cref="Dirty"/>.</summary>
        public string Save()
        {
            Dirty = false;
            var names = new List<string>();
            foreach (Hint h in m_Seen) names.Add(h.ToString());
            names.Sort(System.StringComparer.Ordinal);
            return string.Join(",", names);
        }
    }
}
