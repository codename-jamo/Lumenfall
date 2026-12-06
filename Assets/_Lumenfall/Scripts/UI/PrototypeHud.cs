using Lumenfall.Beacons;
using Lumenfall.Lighting;
using Lumenfall.Player;
using Lumenfall.Run;
using Lumenfall.Traps;
using Unity.Netcode;
using Unity.Netcode.Transports.UTP;
using UnityEngine;
using UnityEngine.InputSystem;

namespace Lumenfall.UI
{
    /// <summary>
    /// Graybox HUD and connection menu drawn with IMGUI, so the prototype needs no UI assets.
    /// Host / Join, then: phase and timer, aether, Hearth health, your health, lantern pressure,
    /// the light level where you stand, and the build prompt. Replace with UI Toolkit in the slice.
    /// </summary>
    public class PrototypeHud : MonoBehaviour
    {
        [Tooltip("Camera shown before the local player spawns; disabled afterwards.")]
        public Camera menuCamera;

        public ushort port = 7777;

        string m_Address = "127.0.0.1";
        GUIStyle m_Big;
        GUIStyle m_Center;
        Texture2D m_White;

        void Update()
        {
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
                     && Cursor.lockState != CursorLockMode.Locked && !IsPointerOverMenu(m.position.ReadValue()))
            {
                Cursor.lockState = CursorLockMode.Locked;
                Cursor.visible = false;
            }
        }

        static bool IsPointerOverMenu(Vector2 screenPosition)
        {
            // The disconnect button sits in the top-right corner.
            return screenPosition.x > Screen.width - 160 && screenPosition.y > Screen.height - 50;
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

            if (!manager.IsClient && !manager.IsServer)
            {
                DrawConnectMenu(manager);
                return;
            }

            if (GUI.Button(new Rect(Screen.width - 150, 10, 140, 30), "Disconnect"))
            {
                manager.Shutdown();
                Cursor.lockState = CursorLockMode.None;
                Cursor.visible = true;
                return;
            }

            DrawRunInfo();
            DrawPlayerInfo();
        }

        void DrawConnectMenu(NetworkManager manager)
        {
            Cursor.lockState = CursorLockMode.None;
            Cursor.visible = true;

            float w = 340, h = 230;
            GUILayout.BeginArea(new Rect((Screen.width - w) / 2, (Screen.height - h) / 2, w, h), GUI.skin.box);
            GUILayout.Label("LUMENFALL — graybox prototype", m_Big);
            GUILayout.Space(8);

            var transport = manager.GetComponent<UnityTransport>();
            if (GUILayout.Button("Host (you + friends join you)", GUILayout.Height(36)))
            {
                transport.SetConnectionData("127.0.0.1", port, "0.0.0.0");
                manager.StartHost();
            }

            GUILayout.Space(8);
            GUILayout.Label("Join a host at IP address:");
            m_Address = GUILayout.TextField(m_Address);
            if (GUILayout.Button("Join", GUILayout.Height(36)))
            {
                transport.SetConnectionData(m_Address.Trim(), port);
                manager.StartClient();
            }
            GUILayout.Space(6);
            GUILayout.Label($"Port {port}. LAN or port-forwarded only until Steam relay is added.");
            GUILayout.EndArea();
        }

        void DrawRunInfo()
        {
            RunDirector run = RunDirector.Instance;
            if (run == null)
            {
                GUI.Label(new Rect(20, 20, 400, 30), "Connecting…", m_Big);
                return;
            }

            string phase;
            switch (run.Phase)
            {
                case RunPhase.Dusk:
                    phase = $"DUSK {run.Night}/{WaveMath.NightsPerRun} — build traps · night falls in {run.SecondsLeft:0}s";
                    break;
                case RunPhase.Night:
                    phase = $"NIGHT {run.Night}/{WaveMath.NightsPerRun} — hold the Hearth · {run.EnemiesLeft} Murk left";
                    break;
                case RunPhase.Dawn:
                    phase = $"DAWN — +{WaveMath.DawnAetherBonus} aether, Hearth repaired · dusk in {run.SecondsLeft:0}s";
                    break;
                case RunPhase.Victory:
                    phase = $"THE DISTRICT IS LIT — victory! New run in {run.SecondsLeft:0}s";
                    break;
                default:
                    phase = $"THE HEARTH HAS FALLEN — new run in {run.SecondsLeft:0}s";
                    break;
            }
            GUI.Label(new Rect(20, 16, Screen.width - 200, 30), phase, m_Big);
            GUI.Label(new Rect(20, 44, 300, 24), $"Aether: {run.Aether}");

            Beacon hearth = Beacon.Hearth;
            if (hearth != null)
            {
                GUI.Label(new Rect(20, 68, 120, 24), "Hearth Engine");
                Bar(new Rect(130, 72, 220, 14), hearth.Health.Fraction, new Color(1f, 0.65f, 0.2f));
            }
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
            GUI.Label(new Rect(cx - 10, cy - 12, 20, 24), "+", m_Center);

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
            GUI.Label(new Rect(20, y + 48, 400, 24), $"Light here: {here}");

            if (!me.IsAlive)
            {
                GUI.Label(new Rect(0, cy + 40, Screen.width, 30), "You are down — respawning at the Hearth…", m_Center);
            }

            var builder = me.GetComponent<PlayerBuilder>();
            TrapSocket socket = builder != null ? builder.TargetSocket : null;
            if (socket != null && builder.trapOptions != null)
            {
                string prompt = "Socket:";
                for (int i = 0; i < builder.trapOptions.Length; i++)
                {
                    TrapDefinition t = builder.trapOptions[i];
                    if (t != null) prompt += $"   [{i + 1}] {t.displayName} ({t.aetherCost})";
                }
                GUI.Label(new Rect(0, cy + 70, Screen.width, 30), prompt, m_Center);
            }

            GUI.Label(new Rect(Screen.width - 420, Screen.height - 30, 410, 24),
                "WASD move · Shift sprint · LMB fire · RMB beam · F vent · Esc mouse");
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
            m_White = Texture2D.whiteTexture;
        }
    }
}
