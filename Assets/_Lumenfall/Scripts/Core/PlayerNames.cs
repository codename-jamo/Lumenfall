using System.Text;

namespace Lumenfall
{
    /// <summary>
    /// Rules for the name each player shows teammates: trimmed, no control characters, short enough
    /// for the HUD, and a numbered "Lamplighter" when left empty. Pure C# so it's covered by EditMode tests.
    /// </summary>
    public static class PlayerNames
    {
        public const int MaxLength = 16;

        /// <summary>Default name for a player who didn't pick one (client ids start at 0 for the host).</summary>
        public static string Fallback(ulong clientId) => $"Lamplighter {clientId + 1}";

        /// <summary>The name as typed, cleaned up; empty if nothing usable is left.</summary>
        public static string Clean(string raw)
        {
            if (string.IsNullOrEmpty(raw))
            {
                return string.Empty;
            }
            var sb = new StringBuilder(raw.Length);
            bool lastSpace = true; // drops leading spaces
            foreach (char c in raw)
            {
                if (char.IsControl(c) || char.IsSurrogate(c))
                {
                    continue;
                }
                bool space = char.IsWhiteSpace(c);
                if (space && lastSpace)
                {
                    continue;
                }
                sb.Append(space ? ' ' : c);
                lastSpace = space;
                if (sb.Length >= MaxLength)
                {
                    break;
                }
            }
            return sb.ToString().TrimEnd();
        }

        /// <summary>What to show for a player: their cleaned name, or the numbered fallback.</summary>
        public static string Display(string raw, ulong clientId)
        {
            string clean = Clean(raw);
            return clean.Length > 0 ? clean : Fallback(clientId);
        }
    }
}
