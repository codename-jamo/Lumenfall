using Lumenfall.Beacons;
using Lumenfall.Combat;
using Lumenfall.Lighting;
using Lumenfall.Net;
using Lumenfall.Player;
using Lumenfall.Run;
using Lumenfall.Traps;
using Unity.Netcode;
using Unity.Netcode.Transports.UTP;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.InputSystem;

namespace Lumenfall.UI
{
    /// <summary>
    /// Graybox HUD and connection menu drawn with IMGUI, so the prototype needs no UI assets.
    /// Host / Join, then: the objective and timer (top centre), teammates (top left), aether, Hearth
    /// and territory, your health, lantern pressure, the light level where you stand, the build prompt
    /// and first-run hints (<c>PrototypeHud.Onboarding.cs</c>). Replace with UI Toolkit in the slice.
    /// </summary>
    public partial class PrototypeHud : MonoBehaviour
    {
        [Tooltip("Camera shown before the local player spawns; disabled afterwards.")]
        public Camera menuCamera;

        public ushort port = 7777;

        string m_Address = "127.0.0.1";
        string m_JoinCode = "";
        string m_PlayerName;
        GUIStyle m_Big;
        GUIStyle m_Center;
        GUIStyle m_Number;
        Texture2D m_White;
        Texture2D m_Vignette;

        // Screen-edge tint for the light where you stand, eased so crossing an edge reads as a change.
        Color m_LightTint = Color.clear;

        // What the playtest timeline last saw, so it logs changes only.
        bool m_WasConnected;
        RunPhase? m_LastPhase;
        int m_LastNight;
        bool m_WasAlive = true;
        int m_LastTrapCount;

        // "Opened in your browser" note after Send feedback.
        float m_FeedbackNoteUntil;

        static readonly Color[] LevelColors =
        {
            new Color(0.45f, 0.75f, 0.8f),  // Dark: cold teal
            new Color(0.85f, 0.6f, 0.35f),  // Dim
            new Color(1f, 0.75f, 0.4f),     // Lit
            new Color(1f, 0.95f, 0.75f),    // Blazing
        };

        static readonly Color[] LevelVignettes =
        {
            new Color(0f, 0.04f, 0.05f, 0.75f),  // Dark: the smog closes in
            new Color(0f, 0.03f, 0.04f, 0.4f),   // Dim
            new Color(0f, 0f, 0f, 0f),           // Lit
            new Color(1f, 0.6f, 0.2f, 0.18f),    // Blazing: warm glow at the edges
        };

        void Start()
        {
            // Command line: "-host" starts hosting, "-join <ip>" joins, "-port <n>" changes the port
            // (so parallel test runs don't collide). Handy for co-op test builds.
            NetworkManager manager = NetworkManager.Singleton;
            if (manager == null) return;
            string[] args = System.Environment.GetCommandLineArgs();
            for (int i = 0; i + 1 < args.Length; i++)
            {
                if (args[i] == "-port" && ushort.TryParse(args[i + 1], out ushort p)) port = p;
            }
            for (int i = 0; i < args.Length; i++)
            {
                // "-hostonline" hosts through Relay and logs the join code; "-joincode <code>" joins one.
                if (args[i] == "-hostonline")
                {
                    OnlineConnector.HostOnline(manager);
                    return;
                }
                if (args[i] == "-joincode" && i + 1 < args.Length)
                {
                    OnlineConnector.JoinOnline(manager, args[i + 1]);
                    return;
                }
                if (args[i] == "-host")
                {
                    StartHost(manager);
                    return;
                }
                if (args[i] == "-join" && i + 1 < args.Length)
                {
                    m_Address = args[i + 1];
                    StartClient(manager);
                    return;
                }
            }
        }

        void StartHost(NetworkManager manager) => OnlineConnector.HostDirect(manager, port);

        void StartClient(NetworkManager manager) => OnlineConnector.JoinDirect(manager, m_Address, port);

        void Update()
        {
            CombatFeedback.Tick(Time.deltaTime);
            TrackPlaytest();
            UpdateHints();

            Color targetTint = Color.clear;
            if (PlayerAvatar.Local != null)
            {
                LightLevel here = LightField.Query(PlayerAvatar.Local.transform.position + Vector3.up);
                targetTint = LevelVignettes[(int)here];
            }
            m_LightTint = Color.Lerp(m_LightTint, targetTint, 1f - Mathf.Exp(-Time.deltaTime * 5f));

            if (menuCamera != null)
            {
                bool showMenuCamera = PlayerAvatar.Local == null;
                if (menuCamera.gameObject.activeSelf != showMenuCamera)
                {
                    menuCamera.gameObject.SetActive(showMenuCamera);
                }
            }

            // Esc frees the mouse; clicking back into the game recaptures it.
            Keyboard k = Keyboard.current;
            Mouse m = Mouse.current;
            if (k != null && k.escapeKey.wasPressedThisFrame)
            {
                Cursor.lockState = CursorLockMode.None;
                Cursor.visible = true;
            }
            else if (m != null && m.leftButton.wasPressedThisFrame && PlayerAvatar.Local != null
                     && Cursor.lockState != CursorLockMode.Locked && !IsPointerOverMenu(m.position.ReadValue())
                     && !Upgrades.PlayerUpgrades.LocalDraftOpen) // that click picks a card; relocking would also fire
            {
                Cursor.lockState = CursorLockMode.Locked;
                Cursor.visible = false;
            }
        }

        static bool IsPointerOverMenu(Vector2 screenPosition)
        {
            // The join code, Copy, Disconnect and (with the mouse free) Send feedback buttons sit in the top-right corner.
            return screenPosition.x > Screen.width - 450 && screenPosition.y > Screen.height - 86;
        }

        void OnGUI()
        {
            EnsureStyles();
            NetworkManager manager = NetworkManager.Singleton;
            if (manager == null)
            {
                GUI.Label(new Rect(20, 20, 600, 30), "No NetworkManager in scene. Run Lumenfall > Build Prototype Scene.", m_Big);
                return;
            }

            DrawFeedbackNote();

            if (!manager.IsClient && !manager.IsServer)
            {
                DrawConnectMenu(manager);
                return;
            }

            if (manager.IsHost && OnlineConnector.JoinCode != null)
            {
                // The online join code, for the host to send to friends.
                // Second row, so it never runs into the objective block in the top centre.
                GUI.Label(new Rect(Screen.width - 440, 50, 200, 26), $"Join code: {OnlineConnector.JoinCode}", m_Big);
                if (GUI.Button(new Rect(Screen.width - 235, 46, 75, 30), "Copy"))
                {
                    GUIUtility.systemCopyBuffer = OnlineConnector.JoinCode;
                }
            }

            if (GUI.Button(new Rect(Screen.width - 150, 10, 140, 30), "Disconnect"))
            {
                manager.Shutdown();
                OnlineConnector.Clear();
                Cursor.lockState = CursorLockMode.None;
                Cursor.visible = true;
                return;
            }

            // Only while the mouse is free (Esc), so it can't be clicked by accident mid-fight.
            if (Cursor.lockState != CursorLockMode.Locked
                && GUI.Button(new Rect(Screen.width - 150, 46, 140, 30), "Send feedback"))
            {
                SendFeedback();
            }

            DrawVignettes();
            if (!Upgrades.PlayerUpgrades.LocalDraftOpen) DrawWorldMarkers(); // markers would cover the cards
            DrawDamageNumbers();
            DrawRunInfo();
            DrawPlayerInfo();
            DrawCartPrompt();
            DrawHint();
        }

        void DrawVignettes()
        {
            if (PlayerAvatar.Local == null)
            {
                return;
            }
            var screen = new Rect(0, 0, Screen.width, Screen.height);
            Color old = GUI.color;
            if (m_LightTint.a > 0.01f)
            {
                GUI.color = m_LightTint;
                GUI.DrawTexture(screen, m_Vignette);
            }
            if (CombatFeedback.HurtFlash > 0.01f)
            {
                GUI.color = new Color(0.7f, 0.05f, 0.02f, 0.85f * CombatFeedback.HurtFlash);
                GUI.DrawTexture(screen, m_Vignette);
            }
            GUI.color = old;
        }

        void DrawDamageNumbers()
        {
            PlayerAvatar me = PlayerAvatar.Local;
            Camera cam = me != null ? me.playerCamera : null;
            if (cam == null)
            {
                return;
            }
            Color old = GUI.color;
            foreach (CombatFeedback.DamageNumber n in CombatFeedback.Numbers)
            {
                Vector3 sp = cam.WorldToScreenPoint(n.position);
                if (sp.z <= 0f)
                {
                    continue;
                }
                float t = n.age / CombatFeedback.NumberLifetime;
                float x = sp.x + n.drift.x * t;
                float y = Screen.height - sp.y - n.drift.y * t;
                float pop = 1f + 0.5f * Mathf.Clamp01(1f - t * 6f); // brief pop on appear
                m_Number.fontSize = Mathf.RoundToInt(Mathf.Lerp(14f, 26f, Mathf.Clamp01(n.amount / 40f)) * pop);
                string text = n.amount >= 10f ? n.amount.ToString("0") : n.amount.ToString("0.#");
                var rect = new Rect(x - 60, y - 20, 120, 40);
                float alpha = 1f - t * t;
                GUI.color = new Color(0f, 0f, 0f, 0.7f * alpha);
                GUI.Label(new Rect(rect.x + 2, rect.y + 2, rect.width, rect.height), text, m_Number);
                GUI.color = new Color(n.color.r, n.color.g, n.color.b, alpha);
                GUI.Label(rect, text, m_Number);
            }
            GUI.color = old;
        }

        void DrawCrosshair(float cx, float cy)
        {
            Color old = GUI.color;
            GUI.color = new Color(1f, 0.92f, 0.8f, 0.85f);
            const float gap = 5f, len = 7f, thick = 2f;
            GUI.DrawTexture(new Rect(cx - gap - len, cy - thick / 2, len, thick), m_White);
            GUI.DrawTexture(new Rect(cx + gap, cy - thick / 2, len, thick), m_White);
            GUI.DrawTexture(new Rect(cx - thick / 2, cy - gap - len, thick, len), m_White);
            GUI.DrawTexture(new Rect(cx - thick / 2, cy + gap, thick, len), m_White);

            float hit = CombatFeedback.HitMarker;
            if (hit > 0f)
            {
                // Diagonal ticks: white for a hit, red and bigger for a kill.
                bool kill = CombatFeedback.HitMarkerKill;
                GUI.color = kill ? new Color(1f, 0.25f, 0.15f, hit) : new Color(1f, 1f, 1f, hit);
                float size = kill ? 11f : 8f;
                float offset = 6f + (1f - hit) * 4f;
                Matrix4x4 matrix = GUI.matrix;
                for (int i = 0; i < 4; i++)
                {
                    GUI.matrix = matrix;
                    GUIUtility.RotateAroundPivot(45f + 90f * i, new Vector2(cx, cy));
                    GUI.DrawTexture(new Rect(cx + offset, cy - 1.5f, size, 3f), m_White);
                }
                GUI.matrix = matrix;
            }
            GUI.color = old;
        }

        void DrawConnectMenu(NetworkManager manager)
        {
            Cursor.lockState = CursorLockMode.None;
            Cursor.visible = true;

            float w = 380, h = 500;
            GUILayout.BeginArea(new Rect((Screen.width - w) / 2, (Screen.height - h) / 2, w, h), GUI.skin.box);
            GUILayout.Label("LUMENFALL — graybox prototype", m_Big);
            GUILayout.Space(8);

            // Shown to teammates on their HUD; saved for next time.
            if (m_PlayerName == null) m_PlayerName = PlayerAvatar.LocalNameSetting;
            GUILayout.BeginHorizontal();
            GUILayout.Label("Your name:", GUILayout.Width(80));
            string typed = GUILayout.TextField(m_PlayerName, PlayerNames.MaxLength, GUILayout.Height(26));
            if (typed != m_PlayerName)
            {
                m_PlayerName = typed;
                PlayerAvatar.LocalNameSetting = typed;
            }
            GUILayout.EndHorizontal();
            GUILayout.Space(8);

            GUI.enabled = !OnlineConnector.Busy;
            GUILayout.Label("PLAY ONLINE (anywhere, no setup)", m_Big);
            if (GUILayout.Button("Host online — get a join code", GUILayout.Height(36)))
            {
                OnlineConnector.HostOnline(manager);
            }
            GUILayout.Label("Join a friend's game with their code:");
            GUILayout.BeginHorizontal();
            m_JoinCode = GUILayout.TextField(m_JoinCode.ToUpperInvariant(), 12, GUILayout.Height(30));
            if (GUILayout.Button("Join", GUILayout.Width(80), GUILayout.Height(30)))
            {
                OnlineConnector.JoinOnline(manager, m_JoinCode);
            }
            GUILayout.EndHorizontal();
            if (OnlineConnector.Status != null)
            {
                GUILayout.Label(OnlineConnector.Status);
            }

            GUILayout.Space(14);
            GUILayout.Label("SAME NETWORK (LAN, by IP)", m_Big);
            if (GUILayout.Button("Host on this network", GUILayout.Height(30)))
            {
                StartHost(manager);
            }
            GUILayout.BeginHorizontal();
            m_Address = GUILayout.TextField(m_Address, GUILayout.Height(30));
            if (GUILayout.Button("Join IP", GUILayout.Width(80), GUILayout.Height(30)))
            {
                StartClient(manager);
            }
            GUILayout.EndHorizontal();
            GUILayout.Label($"Port {port} (UDP). Allow Lumenfall through Windows Firewall when asked.");
            GUI.enabled = true;
            GUILayout.Space(10);
            if (GUILayout.Button("Send feedback (opens GitHub in your browser)", GUILayout.Height(28)))
            {
                SendFeedback();
            }
            GUILayout.EndArea();
        }

        void DrawRunInfo()
        {
            RunDirector run = RunDirector.Instance;
            if (run == null)
            {
                GUI.Label(new Rect(20, 16, 400, 30), "Connecting…", m_Big);
                return;
            }

            DrawObjective(run);
            float y = DrawTeammates(16f) + 6f;
            GUI.Label(new Rect(20, y, 300, 24), $"Aether: {run.Aether}");
            y += 24;

            Beacon hearth = Beacon.Hearth;
            if (hearth != null)
            {
                GUI.Label(new Rect(20, y, 120, 24), "Hearth Engine");
                Bar(new Rect(150, y + 4, 200, 14), hearth.Health.Fraction, new Color(1f, 0.65f, 0.2f));
                y += 22;
            }

            // Territory: every zone and who holds it.
            foreach (BeaconSite site in BeaconSite.All)
            {
                Color old = GUI.color;
                switch (site.State)
                {
                    case SiteState.Owned:
                        GUI.Label(new Rect(20, y, 130, 24), site.DisplayName);
                        Bar(new Rect(150, y + 4, 200, 14), site.Health.Fraction, new Color(1f, 0.75f, 0.35f));
                        break;
                    case SiteState.Fallen:
                        GUI.color = new Color(1f, 0.45f, 0.35f);
                        GUI.Label(new Rect(20, y, 400, 24), $"{site.DisplayName} — DARK (reclaim {site.ClaimCost})");
                        break;
                    case SiteState.Open:
                        GUI.color = new Color(1f, 0.85f, 0.55f);
                        GUI.Label(new Rect(20, y, 400, 24), $"{site.DisplayName} — cleared, raise a beacon ({site.ClaimCost})");
                        break;
                    default:
                        GUI.color = new Color(0.5f, 0.8f, 0.8f);
                        GUI.Label(new Rect(20, y, 400, 24), $"{site.DisplayName} — Murk Nest");
                        break;
                }
                GUI.color = old;
                y += 20;
            }
        }

        /// <summary>Labels over each beacon site and the Hearth, pinned to the screen edge when off-screen.</summary>
        void DrawWorldMarkers()
        {
            PlayerAvatar me = PlayerAvatar.Local;
            Camera cam = me != null ? me.playerCamera : null;
            if (cam == null)
            {
                return;
            }

            Beacon hearth = Beacon.Hearth;
            if (hearth != null)
            {
                Marker(cam, me, hearth.transform.position + Vector3.up * 5.5f, "Hearth", new Color(1f, 0.75f, 0.4f), hearth.Health.Fraction);
            }
            foreach (BeaconSite site in BeaconSite.All)
            {
                Vector3 top = site.transform.position + Vector3.up * 5.5f;
                switch (site.State)
                {
                    case SiteState.Nest:
                        Marker(cam, me, top, $"Murk Nest · {site.DisplayName}", new Color(0.4f, 0.95f, 0.85f),
                            site.Health.Fraction < 0.999f ? site.Health.Fraction : -1f);
                        break;
                    case SiteState.Open:
                        Marker(cam, me, top, $"Raise beacon · {site.ClaimCost}", new Color(1f, 0.9f, 0.6f), -1f);
                        break;
                    case SiteState.Owned:
                        Marker(cam, me, top, site.DisplayName, new Color(1f, 0.75f, 0.4f), site.Health.Fraction);
                        break;
                    default:
                        Marker(cam, me, top, $"{site.DisplayName} · DARK", new Color(1f, 0.4f, 0.3f), -1f);
                        break;
                }
            }
        }

        void Marker(Camera cam, PlayerAvatar me, Vector3 world, string label, Color color, float fraction)
        {
            Vector3 sp = cam.WorldToScreenPoint(world);
            bool behind = sp.z < 0f;
            if (behind)
            {
                sp = -sp; // mirror so the arrow points the right way
            }
            float x = sp.x, y = Screen.height - sp.y;
            const float margin = 40f;
            bool offScreen = behind || x < margin || x > Screen.width - margin || y < margin + 60 || y > Screen.height - margin - 120;
            if (offScreen)
            {
                // Pin to the screen edge in the target's direction.
                Vector2 c = new Vector2(Screen.width / 2f, Screen.height / 2f);
                Vector2 d = new Vector2(x, y) - c;
                if (d.sqrMagnitude < 1f) d = Vector2.down;
                float sx = (Screen.width / 2f - margin) / Mathf.Abs(d.x == 0f ? 0.0001f : d.x);
                float sy = (Screen.height / 2f - margin - 90f) / Mathf.Abs(d.y == 0f ? 0.0001f : d.y);
                Vector2 p = c + d * Mathf.Min(sx, sy);
                x = p.x;
                y = p.y;
            }

            float distance = Vector3.Distance(me.transform.position, world);
            Color old = GUI.color;
            if (offScreen)
            {
                // Just a pip at the edge pointing the way; labels there pile up into an unreadable stack.
                GUI.color = new Color(color.r, color.g, color.b, 0.75f);
                GUI.DrawTexture(new Rect(x - 6, y - 6, 12, 12), m_White);
                GUI.color = old;
                return;
            }
            GUI.color = new Color(color.r, color.g, color.b, 0.95f);
            GUI.DrawTexture(new Rect(x - 4, y - 4, 8, 8), m_White);
            float labelX = Mathf.Clamp(x - 110, 4f, Screen.width - 224f); // keep edge-pinned labels readable
            GUI.Label(new Rect(labelX, y - 30, 220, 22), $"{label}  {distance:0}m", m_Center);
            if (fraction >= 0f)
            {
                GUI.color = old;
                Bar(new Rect(x - 30, y + 8, 60, 5), fraction, color);
            }
            GUI.color = old;
        }

        void DrawPlayerInfo()
        {
            PlayerAvatar me = PlayerAvatar.Local;
            if (me == null)
            {
                return;
            }

            // Crosshair.
            float cx = Screen.width / 2f, cy = Screen.height / 2f;
            DrawCrosshair(cx, cy);

            float y = Screen.height - 110;
            GUI.Label(new Rect(20, y, 80, 24), "Health");
            Bar(new Rect(100, y + 4, 220, 14), me.Health.Fraction, new Color(0.8f, 0.2f, 0.2f));

            var lantern = me.GetComponent<PlayerLantern>();
            if (lantern != null)
            {
                GUI.Label(new Rect(20, y + 24, 80, 24), "Pressure");
                Bar(new Rect(100, y + 28, 220, 14), lantern.PressureFraction, new Color(1f, 0.85f, 0.45f));
            }

            LightLevel here = LightField.Query(me.transform.position + Vector3.up);
            Color oldColor = GUI.color;
            GUI.color = LevelColors[(int)here];
            GUI.Label(new Rect(20, y + 46, 400, 28), $"Light here: {here.ToString().ToUpperInvariant()}", m_Big);
            GUI.color = oldColor;

            if (!me.IsAlive)
            {
                GUI.Label(new Rect(0, cy + 40, Screen.width, 30), "You are down — respawning at the Hearth…", m_Center);
            }

            var builder = me.GetComponent<PlayerBuilder>();
            TrapSocket socket = builder != null ? builder.TargetSocket : null;
            BeaconSite claimable = builder != null ? builder.TargetSite : null;
            if (claimable != null)
            {
                RunDirector run = RunDirector.Instance;
                bool afford = run != null && run.Aether >= claimable.ClaimCost;
                string verb = claimable.State == SiteState.Fallen ? "Relight" : "Raise";
                GUI.Label(new Rect(0, cy + 100, Screen.width, 30), afford
                    ? $"[E] {verb} the {claimable.DisplayName} beacon — {claimable.ClaimCost} aether"
                    : $"{verb} the {claimable.DisplayName} beacon — need {claimable.ClaimCost} aether", m_Center);
            }

            if (socket != null && !socket.ZoneOwned)
            {
                GUI.Label(new Rect(0, cy + 70, Screen.width, 30),
                    $"This zone is dark — raise the {BeaconSiteSpot.NameOf(socket.zone)} beacon to build here", m_Center);
            }
            else if (socket != null && builder.trapOptions != null && !Upgrades.PlayerUpgrades.LocalDraftOpen)
            {
                string prompt = "Socket:";
                for (int i = 0; i < builder.trapOptions.Length; i++)
                {
                    TrapDefinition t = builder.trapOptions[i];
                    if (t != null) prompt += $"   [{i + 1}] {t.displayName} ({t.aetherCost})";
                }
                GUI.Label(new Rect(0, cy + 70, Screen.width, 30), prompt, m_Center);
            }

            GUI.Label(new Rect(Screen.width - 720, Screen.height - 30, 710, 24),
                "WASD move · Shift sprint · LMB fire · RMB beam · F vent · E raise beacon / drive the Hearth · Esc mouse / feedback");
        }

        // ---- Feedback ----

        /// <summary>
        /// Opens the repo's GitHub "new issue" page in the browser, filled in with this session's
        /// playtest stats. The tester writes their thoughts and clicks Submit.
        /// </summary>
        void SendFeedback()
        {
            PlaytestLog.Add("Opened Send feedback");
            Application.OpenURL(FeedbackLink.Build(PlaytestLog.Report(CurrentGameLines())));
            m_FeedbackNoteUntil = Time.unscaledTime + 8f;
        }

        void DrawFeedbackNote()
        {
            if (Time.unscaledTime > m_FeedbackNoteUntil)
            {
                return;
            }
            var rect = new Rect(Screen.width / 2f - 320, Screen.height - 150, 640, 52);
            GUI.Box(rect, GUIContent.none);
            GUI.Label(rect, "Feedback opened in your web browser (Alt+Tab if it's hidden).\n"
                + "Write what you think and click Submit. Needs a free GitHub account.", m_Center);
        }

        /// <summary>Lines about the game right now, for the report.</summary>
        static List<string> CurrentGameLines()
        {
            var lines = new List<string>();
            NetworkManager manager = NetworkManager.Singleton;
            if (manager == null || (!manager.IsClient && !manager.IsServer))
            {
                lines.Add("Now: in the main menu");
                return lines;
            }

            string role = manager.IsHost ? "hosting" : manager.IsServer ? "server" : "joined a host";
            lines.Add($"Now: {role}, {PlayerAvatar.All.Count} player(s), {Trap.All.Count} traps built");

            RunDirector run = RunDirector.Instance;
            Beacon hearth = Beacon.Hearth;
            if (run != null)
            {
                string hearthText = hearth != null ? $"{hearth.Health.Fraction * 100f:0}%" : "?";
                lines.Add($"Run: night {run.Night}/{WaveMath.NightsPerRun}, {run.Phase}, aether {run.Aether}, Hearth {hearthText}");
                int lit = 0;
                foreach (Beacon b in Beacon.All) if (b.IsAlive) lit++;
                lines.Add($"Territory: {lit} of {Beacon.All.Count} beacons lit");
            }

            PlayerAvatar me = PlayerAvatar.Local;
            if (me != null)
            {
                LightLevel here = LightField.Query(me.transform.position + Vector3.up);
                var lantern = me.GetComponent<PlayerLantern>();
                string pressure = lantern != null ? $", pressure {lantern.PressureFraction * 100f:0}%" : "";
                lines.Add($"Me: health {me.Health.Fraction * 100f:0}%{pressure}, light here {here}{(me.IsAlive ? "" : ", down")}");
            }
            return lines;
        }

        /// <summary>Feeds the playtest timeline: connecting, run phases, going down, traps built, frame rate.</summary>
        void TrackPlaytest()
        {
            NetworkManager manager = NetworkManager.Singleton;
            bool connected = manager != null && (manager.IsClient || manager.IsServer);
            if (connected != m_WasConnected)
            {
                m_WasConnected = connected;
                PlaytestLog.Add(!connected ? "Left the game" : manager.IsHost ? "Hosted a game" : "Joined a game");
                m_LastPhase = null;
                m_WasAlive = true;
                m_LastTrapCount = 0;
            }
            if (!connected)
            {
                return;
            }

            PlaytestLog.RecordFrame(Time.unscaledDeltaTime);

            RunDirector run = RunDirector.Instance;
            if (run != null && (m_LastPhase != run.Phase || m_LastNight != run.Night))
            {
                bool firstLook = m_LastPhase == null;
                m_LastPhase = run.Phase;
                m_LastNight = run.Night;
                Beacon hearth = Beacon.Hearth;
                string hearthText = hearth != null ? $"{hearth.Health.Fraction * 100f:0}%" : "?";
                PlaytestLog.Add($"Night {run.Night}: {run.Phase} · Hearth {hearthText} · aether {run.Aether} · {PlayerAvatar.All.Count} player(s)");
                if (!firstLook && (run.Phase == RunPhase.Victory || run.Phase == RunPhase.Defeat))
                {
                    PlaytestLog.RecordRunEnd(run.Phase == RunPhase.Victory);
                }
            }

            PlayerAvatar me = PlayerAvatar.Local;
            if (me != null && me.IsAlive != m_WasAlive)
            {
                m_WasAlive = me.IsAlive;
                if (!m_WasAlive)
                {
                    PlaytestLog.RecordDown();
                    LightLevel here = LightField.Query(me.transform.position + Vector3.up);
                    PlaytestLog.Add($"I went down (light here: {here})");
                }
            }

            if (Trap.All.Count > m_LastTrapCount)
            {
                PlaytestLog.Add($"Trap built ({Trap.All.Count} up)");
            }
            m_LastTrapCount = Trap.All.Count;
        }

        void Bar(Rect rect, float fraction, Color color)
        {
            Color old = GUI.color;
            GUI.color = new Color(0f, 0f, 0f, 0.6f);
            GUI.DrawTexture(rect, m_White);
            GUI.color = color;
            GUI.DrawTexture(new Rect(rect.x, rect.y, rect.width * Mathf.Clamp01(fraction), rect.height), m_White);
            GUI.color = old;
        }

        void EnsureStyles()
        {
            if (m_Big != null)
            {
                return;
            }
            m_Big = new GUIStyle(GUI.skin.label) { fontSize = 18, fontStyle = FontStyle.Bold };
            m_Center = new GUIStyle(GUI.skin.label) { fontSize = 16, alignment = TextAnchor.MiddleCenter };
            m_Number = new GUIStyle(GUI.skin.label) { fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
            EnsureOnboardingStyles();
            m_White = Texture2D.whiteTexture;
            m_Vignette = MakeVignette(128);
        }

        /// <summary>White texture, transparent in the middle and opaque at the edges; tinted when drawn.</summary>
        static Texture2D MakeVignette(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            var pixels = new Color32[size * size];
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float u = x / (size - 1f) * 2f - 1f;
                    float v = y / (size - 1f) * 2f - 1f;
                    float d = Mathf.Sqrt(u * u + v * v) / 1.414f;
                    float a = Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0.35f, 1f, d));
                    pixels[y * size + x] = new Color(1f, 1f, 1f, a);
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply();
            return tex;
        }
    }
}
