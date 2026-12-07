using System.Text;
using Lumenfall.Player;
using Lumenfall.Run;
using Lumenfall.Upgrades;
using UnityEngine;
using UnityEngine.InputSystem;

namespace Lumenfall.UI
{
    /// <summary>
    /// The Dawn upgrade draft, drawn with IMGUI like <see cref="PrototypeHud"/>: three cards (name,
    /// description, stacks owned), picked with 1/2/3 or by clicking once the mouse is freed (Esc). Also
    /// lists the upgrades you hold this run. Only sends the pick; the server decides.
    /// </summary>
    // Runs after PlayerBuilder: on the host a pick closes the draft within the same frame, and a later
    // PlayerBuilder would then see 1/2 as build keys and also build a trap on the socket in view.
    [DefaultExecutionOrder(100)]
    public class UpgradeDraftHud : MonoBehaviour
    {
        const float CardWidth = 250f, CardHeight = 150f, CardGap = 18f;

        GUIStyle m_Title, m_Body, m_Key, m_Header, m_Small;
        bool m_MouseFreeLastFrame;
        int m_Hover = -1;

        static readonly Color Amber = new Color(1f, 0.72f, 0.35f);

        void Update()
        {
            PlayerUpgrades me = PlayerUpgrades.Local;
            m_Hover = -1;
            if (me == null || !me.DraftOpen)
            {
                m_MouseFreeLastFrame = Cursor.lockState != CursorLockMode.Locked;
                return;
            }

            int key = PrototypeInput.DraftKeyPressed;
            if (key > 0)
            {
                me.RequestPick(key - 1);
            }

            Mouse mouse = Mouse.current;
            if (mouse != null && m_MouseFreeLastFrame)
            {
                // Mouse is bottom-up, IMGUI is top-down.
                Vector2 p = mouse.position.ReadValue();
                p.y = Screen.height - p.y;
                for (int i = 0; i < UpgradeMath.OffersPerDraft; i++)
                {
                    if (me.Offer.Get(i) >= 0 && CardRect(i).Contains(p)) m_Hover = i;
                }
                // Checked against last frame's cursor state: the main HUD relocks the cursor on this same click.
                if (m_Hover >= 0 && mouse.leftButton.wasPressedThisFrame)
                {
                    me.RequestPick(m_Hover);
                }
            }
            m_MouseFreeLastFrame = Cursor.lockState != CursorLockMode.Locked;
        }

        static Rect CardRect(int slot)
        {
            float total = UpgradeMath.OffersPerDraft * CardWidth + (UpgradeMath.OffersPerDraft - 1) * CardGap;
            float x = (Screen.width - total) / 2f + slot * (CardWidth + CardGap);
            float y = Screen.height * 0.22f + 34f;
            return new Rect(x, y, CardWidth, CardHeight);
        }

        void OnGUI()
        {
            PlayerUpgrades me = PlayerUpgrades.Local;
            RunDirector run = RunDirector.Instance;
            if (me == null || run == null)
            {
                return;
            }
            EnsureStyles();
            DrawOwned(me);

            if (me.DraftOpen)
            {
                DrawDraft(me, run);
            }
            else if (run.Phase == RunPhase.Dawn)
            {
                GUI.Label(new Rect(0, Screen.height * 0.22f, Screen.width, 28), "Upgrade chosen — waiting for the other lamplighters…", m_Header);
            }
        }

        void DrawDraft(PlayerUpgrades me, RunDirector run)
        {
            float top = Screen.height * 0.22f;
            GUI.Label(new Rect(0, top, Screen.width, 30),
                $"DAWN SCHEMATICS — pick one   [1] [2] [3] or Esc + click · auto-pick in {run.SecondsLeft:0}s", m_Header);

            Color old = GUI.color;
            for (int slot = 0; slot < UpgradeMath.OffersPerDraft; slot++)
            {
                int index = me.Offer.Get(slot);
                UpgradeDefinition def = me.Definition(index);
                if (def == null)
                {
                    continue;
                }
                Rect r = CardRect(slot);
                bool hover = slot == m_Hover;

                GUI.color = new Color(0.05f, 0.06f, 0.07f, 0.88f);
                GUI.DrawTexture(r, Texture2D.whiteTexture);
                GUI.color = hover ? Color.white : Amber;
                const float b = 2f;
                GUI.DrawTexture(new Rect(r.x, r.y, r.width, b), Texture2D.whiteTexture);
                GUI.DrawTexture(new Rect(r.x, r.yMax - b, r.width, b), Texture2D.whiteTexture);
                GUI.DrawTexture(new Rect(r.x, r.y, b, r.height), Texture2D.whiteTexture);
                GUI.DrawTexture(new Rect(r.xMax - b, r.y, b, r.height), Texture2D.whiteTexture);

                GUI.color = Amber;
                GUI.Label(new Rect(r.x + 10, r.y + 8, 40, 26), $"[{slot + 1}]", m_Key);
                GUI.color = Color.white;
                GUI.Label(new Rect(r.x + 48, r.y + 8, r.width - 56, 26), def.displayName, m_Title);
                GUI.Label(new Rect(r.x + 12, r.y + 42, r.width - 24, 70), def.description, m_Body);

                int stacks = me.StacksOf(index);
                string cap = def.maxStacks > 0 ? $"{stacks}/{def.maxStacks}" : stacks.ToString();
                GUI.color = new Color(0.75f, 0.8f, 0.8f);
                GUI.Label(new Rect(r.x + 12, r.yMax - 30, r.width - 24, 22), $"Owned: {cap}", m_Small);
            }
            GUI.color = old;
        }

        readonly StringBuilder m_Owned = new StringBuilder();

        void DrawOwned(PlayerUpgrades me)
        {
            if (me.pool == null || me.TotalStacks == 0)
            {
                return;
            }
            m_Owned.Clear();
            for (int i = 0; i < me.pool.Length; i++)
            {
                int n = me.StacksOf(i);
                if (n <= 0 || me.pool[i] == null) continue;
                if (m_Owned.Length > 0) m_Owned.Append(" · ");
                m_Owned.Append(me.pool[i].displayName);
                if (n > 1) m_Owned.Append(" x").Append(n);
            }
            GUI.Label(new Rect(Screen.width - 620, Screen.height - 56, 610, 24), "Upgrades: " + m_Owned, m_Small);
        }

        void EnsureStyles()
        {
            if (m_Title != null)
            {
                return;
            }
            m_Header = new GUIStyle(GUI.skin.label) { fontSize = 18, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
            m_Header.normal.textColor = Amber;
            m_Title = new GUIStyle(GUI.skin.label) { fontSize = 18, fontStyle = FontStyle.Bold };
            m_Key = new GUIStyle(GUI.skin.label) { fontSize = 18, fontStyle = FontStyle.Bold };
            m_Body = new GUIStyle(GUI.skin.label) { fontSize = 14, wordWrap = true };
            m_Small = new GUIStyle(GUI.skin.label) { fontSize = 13, alignment = TextAnchor.MiddleRight };
        }
    }
}
