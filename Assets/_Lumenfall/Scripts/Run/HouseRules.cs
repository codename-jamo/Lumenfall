using System;

namespace Lumenfall.Run
{
    /// <summary>A household on the route. Replicated as a byte per house.</summary>
    public enum HouseState : byte
    {
        /// <summary>Windows dark, can still be saved.</summary>
        Dark = 0,
        /// <summary>Saved: windows glow for the rest of the run.</summary>
        Saved = 1,
        /// <summary>The Tide reached it while dark: swallowed.</summary>
        Lost = 2,
    }

    /// <summary>
    /// Pure rules for houses (docs/LAMPLIGHTERS.md, "Houses" and "Dawn"): saving rewards, lamp charges, the Tide
    /// swallowing dark houses, and how many cards the dawn draft offers. No Unity types.
    /// </summary>
    public static class HouseRules
    {
        public const int StartingLampCharges = 2;
        public const int MaxLampCharges = 4;

        /// <summary>Oil a lamplighter gets back for saving a house.</summary>
        public const float SaveOilRefill = 50f;

        public const int BaseDraftChoices = 3;

        /// <summary>Share of the night's houses to save for a 4th dawn card.</summary>
        public const float FourthChoiceShare = 0.6f;

        public static bool CanSave(HouseState state)
        {
            return state == HouseState.Dark;
        }

        /// <summary>State after the server's tide check: a dark house the Tide reached is lost; saved and lost houses never change.</summary>
        public static HouseState AfterTide(HouseState state, bool tideReached)
        {
            return state == HouseState.Dark && tideReached ? HouseState.Lost : state;
        }

        /// <summary>Lamp charges after saving a house: +1, capped.</summary>
        public static int LampChargesAfterSave(int charges)
        {
            return Math.Min(MaxLampCharges, Math.Max(0, charges) + 1);
        }

        /// <summary>
        /// Dawn draft size: 3 cards, a 4th when at least 60% of the night's houses were saved.
        /// A night with no houses gives the base 3.
        /// </summary>
        public static int DraftChoices(int saved, int total)
        {
            if (total <= 0)
            {
                return BaseDraftChoices;
            }
            int clampedSaved = Math.Min(Math.Max(0, saved), total);
            // Integer compare avoids float rounding at the threshold (3 of 5 = 60% must count).
            bool fourth = clampedSaved * 10 >= (int)Math.Round(FourthChoiceShare * 10f) * total;
            return BaseDraftChoices + (fourth ? 1 : 0);
        }

        /// <summary>Saving every house on the night's street guarantees one rare card in the draft.</summary>
        public static bool GuaranteedRare(int saved, int total)
        {
            return total > 0 && saved >= total;
        }
    }
}
