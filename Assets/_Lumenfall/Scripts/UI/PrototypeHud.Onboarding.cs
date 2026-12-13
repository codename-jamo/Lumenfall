using System.Collections.Generic;
using Lumenfall.Beacons;
using Lumenfall.Player;
using Lumenfall.Run;
using UnityEngine;

namespace Lumenfall.UI
{
    /// <summary>
    /// Readability for first playtests: the objective block in the top centre (phase, what to do,
    /// timer), teammates' names and health in the top-left corner, and one-time first-run hints.
    /// </summary>
    public partial class PrototypeHud
    {
        const string HintsPrefKey = "lumenfall.hintsSeen";
        const float NestHintRange = 30f;
        const float PressureHintBelow = 0.6f;

        static readonly Color Amber = new Color(1f, 0.72f, 0.3f);
        static readonly Color Parchment = new Color(1f, 0.93f, 0.8f);

        FirstRunHints m_Hints;
        bool m_PersistHints;
        GUIStyle m_ObjTitle;
        GUIStyle m_ObjLine;
        GUIStyle m_ObjTimer;
        GUIStyle m_MateName;
        GUIStyle m_Small;
        GUIStyle m_SmallCenter;
        GUIStyle m_HintText;
        readonly List<PlayerAvatar> m_Mates = new List<PlayerAvatar>();

        // ---- Objective ----

        void DrawObjective(RunDirector run)
        {
            int outer = 0;
            foreach (BeaconSite site in BeaconSite.All) if (site.State == SiteState.Owned) outer++;
            ObjectiveText.Lines lines = ObjectiveText.For(run.Phase, run.Night, WaveMath.NightsPerRun,
                run.SecondsLeft, run.EnemiesLeft, outer);

            const float w = 560f;
            float x = (Screen.width - w) / 2f;
            float titleWidth = m_ObjTitle.CalcSize(new GUIContent(lines.title)).x;

            // Thin rules either side of the title, like the concept art.
            Color old = GUI.color;
            GUI.color = new Color(Parchment.r, Parchment.g, Parchment.b, 0.7f);
            float ruleY = 30f, ruleLength = 70f, ruleGap = titleWidth / 2f + 16f;
            GUI.DrawTexture(new Rect(Screen.width / 2f - ruleGap - ruleLength, ruleY, ruleLength, 1.5f), m_White);
            GUI.DrawTexture(new Rect(Screen.width / 2f + ruleGap, ruleY, ruleLength, 1.5f), m_White);
            GUI.color = old;

            ShadowLabel(new Rect(x, 12, w, 34), lines.title, m_ObjTitle, Parchment);
            ShadowLabel(new Rect(x, 44, w, 24), lines.objective, m_ObjLine, Amber);
            ShadowLabel(new Rect(x, 66, w, 28), lines.timer, m_ObjTimer, Parchment);

            HearthCart cart = HearthCart.Instance;
            if (cart != null)
            {
                string cartLine = ObjectiveText.CartLine(cart.Status, cart.CurrentStopName, cart.NextStopName, cart.RoadToNext,
                    cart.FuelFraction, cart.SupplyCut, cart.Throttle);
                bool trouble = cart.SupplyCut || cart.BoilerDry;
                ShadowLabel(new Rect((Screen.width - 900f) / 2f, 92, 900f, 24), cartLine, m_SmallCenter,
                    trouble ? new Color(1f, 0.45f, 0.35f) : new Color(0.9f, 0.85f, 0.75f));
            }
        }

        /// <summary>Climb-up prompt next to the wagon, and the controls while driving.</summary>
        void DrawCartPrompt()
        {
            PlayerAvatar me = PlayerAvatar.Local;
            var builder = me != null ? me.GetComponent<PlayerBuilder>() : null;
            if (builder == null || Upgrades.PlayerUpgrades.LocalDraftOpen)
            {
                return;
            }
            float cy = Screen.height / 2f;
            if (builder.Driving)
            {
                ShadowLabel(new Rect(0, cy + 100, Screen.width, 30), "Driving the Hearth · W gallop · S rein in · RMB searchlight · Space jump down", m_Center, Amber);
            }
            else if (builder.CanMount)
            {
                ShadowLabel(new Rect(0, cy + 100, Screen.width, 30), "[E] Climb up and drive the Hearth", m_Center, Parchment);
            }
        }

        // ---- Teammates ----

        /// <summary>Every other player's name, health and distance, top left. Returns the y below the list.</summary>
        float DrawTeammates(float y)
        {
            PlayerAvatar me = PlayerAvatar.Local;
            m_Mates.Clear();
            foreach (PlayerAvatar p in PlayerAvatar.All) if (p != me) m_Mates.Add(p);
            if (m_Mates.Count == 0)
            {
                return y;
            }
            m_Mates.Sort((a, b) => a.OwnerClientId.CompareTo(b.OwnerClientId));

            Color old = GUI.color;
            foreach (PlayerAvatar mate in m_Mates)
            {
                bool alive = mate.IsAlive;
                // Lantern pip: amber when up, grey when down.
                GUI.color = alive ? Amber : new Color(0.5f, 0.5f, 0.5f);
                GUI.DrawTexture(new Rect(20, y + 6, 10, 10), m_White);
                GUI.color = old;

                ShadowLabel(new Rect(38, y - 2, 170, 24), mate.DisplayName, m_MateName, alive ? Parchment : new Color(0.7f, 0.7f, 0.7f));
                Bar(new Rect(38, y + 20, 150, 6), mate.Health.Fraction, alive ? Parchment : new Color(0.4f, 0.4f, 0.4f));

                string status = alive ? "" : "DOWN";
                if (me != null)
                {
                    float d = Vector3.Distance(me.transform.position, mate.transform.position);
                    status = alive ? $"{d:0}m" : $"DOWN · {d:0}m";
                }
                ShadowLabel(new Rect(196, y + 10, 110, 22), status, m_Small, alive ? new Color(0.85f, 0.85f, 0.8f) : new Color(1f, 0.4f, 0.3f));
                y += 34;
            }
            GUI.color = old;
            return y;
        }

        // ---- First-run hints ----

        void EnsureHints()
        {
            if (m_Hints != null)
            {
                return;
            }
            string[] args = System.Environment.GetCommandLineArgs();
            // Test runs (smoke tests, screenshots) start fresh and never mark hints as seen for real play.
            m_PersistHints = System.Array.IndexOf(args, "-smoketest") < 0;
            if (System.Array.IndexOf(args, "-resethints") >= 0)
            {
                PlayerPrefs.DeleteKey(HintsPrefKey);
            }
            m_Hints = new FirstRunHints(m_PersistHints ? PlayerPrefs.GetString(HintsPrefKey, string.Empty) : null);
        }

        /// <summary>Asks for each hint at its moment, advances the one on screen and saves what was shown.</summary>
        void UpdateHints()
        {
            EnsureHints();
            PlayerAvatar me = PlayerAvatar.Local;
            if (me == null || RunDirector.Instance == null || Upgrades.PlayerUpgrades.LocalDraftOpen)
            {
                return; // paused while the cards are up, so a hint isn't missed behind them
            }

            if (me.IsAlive)
            {
                var lantern = me.GetComponent<PlayerLantern>();
                if (lantern != null && lantern.PressureFraction < PressureHintBelow)
                {
                    RequestHint(Hint.HearthPressure);
                }

                var builder = me.GetComponent<PlayerBuilder>();
                if (builder != null && builder.TargetSocket != null && builder.TargetSocket.ZoneOwned)
                {
                    RequestHint(Hint.TrapsNeedLight);
                }

                HearthCart cart = HearthCart.Instance;
                var mountCheck = me.GetComponent<PlayerBuilder>();
                if (cart != null && (cart.Status == CartStatus.Rolling || (mountCheck != null && mountCheck.CanMount)))
                {
                    RequestHint(Hint.DriveHearth);
                }

                if (!m_Hints.Seen(Hint.ClearNest))
                {
                    foreach (BeaconSite site in BeaconSite.All)
                    {
                        if ((site.State == SiteState.Nest || site.State == SiteState.Open)
                            && Vector3.Distance(site.transform.position, me.transform.position) < NestHintRange)
                        {
                            RequestHint(Hint.ClearNest);
                            break;
                        }
                    }
                }
            }

            m_Hints.Tick(Time.deltaTime);
            if (m_Hints.Dirty)
            {
                string saved = m_Hints.Save();
                if (m_PersistHints)
                {
                    PlayerPrefs.SetString(HintsPrefKey, saved);
                    PlayerPrefs.Save();
                }
            }
        }

        void RequestHint(Hint hint)
        {
            if (m_Hints.Request(hint))
            {
                PlaytestLog.Add($"Hint: {FirstRunHints.Text(hint)}");
            }
        }

        void DrawHint()
        {
            if (m_Hints == null || m_Hints.Current == null || PlayerAvatar.Local == null || Upgrades.PlayerUpgrades.LocalDraftOpen)
            {
                return;
            }
            float alpha = m_Hints.Alpha;
            string text = FirstRunHints.Text(m_Hints.Current.Value);
            float w = Mathf.Min(Screen.width - 40f, m_HintText.CalcSize(new GUIContent(text)).x + 56f);
            var rect = new Rect((Screen.width - w) / 2f, Mathf.Max(108f, Screen.height * 0.2f), w, 40f);

            Color old = GUI.color;
            GUI.color = new Color(0.05f, 0.09f, 0.1f, 0.78f * alpha); // teal-black plate
            GUI.DrawTexture(rect, m_White);
            GUI.color = new Color(Amber.r, Amber.g, Amber.b, alpha);   // amber rules top and bottom
            GUI.DrawTexture(new Rect(rect.x, rect.y, rect.width, 2f), m_White);
            GUI.DrawTexture(new Rect(rect.x, rect.yMax - 2f, rect.width, 2f), m_White);
            GUI.color = old;
            ShadowLabel(rect, text, m_HintText, new Color(Parchment.r, Parchment.g, Parchment.b, alpha));
        }

        // ---- Helpers ----

        void ShadowLabel(Rect rect, string text, GUIStyle style, Color color)
        {
            Color old = GUI.color;
            GUI.color = new Color(0f, 0f, 0f, 0.75f * color.a);
            GUI.Label(new Rect(rect.x + 1.5f, rect.y + 1.5f, rect.width, rect.height), text, style);
            GUI.color = color;
            GUI.Label(rect, text, style);
            GUI.color = old;
        }

        void EnsureOnboardingStyles()
        {
            m_ObjTitle = new GUIStyle(GUI.skin.label) { fontSize = 26, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
            m_ObjLine = new GUIStyle(GUI.skin.label) { fontSize = 15, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
            m_ObjTimer = new GUIStyle(GUI.skin.label) { fontSize = 19, alignment = TextAnchor.MiddleCenter };
            m_MateName = new GUIStyle(GUI.skin.label) { fontSize = 16, fontStyle = FontStyle.Bold };
            m_Small = new GUIStyle(GUI.skin.label) { fontSize = 13 };
            m_SmallCenter = new GUIStyle(GUI.skin.label) { fontSize = 14, alignment = TextAnchor.MiddleCenter };
            m_HintText = new GUIStyle(GUI.skin.label) { fontSize = 18, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
            foreach (GUIStyle style in new[] { m_ObjTitle, m_ObjLine, m_ObjTimer, m_MateName, m_Small, m_SmallCenter, m_HintText })
            {
                style.normal.textColor = Color.white; // tinted by GUI.color
            }
        }
    }
}
