using Lumenfall.Player;
using UnityEngine;

namespace Lumenfall.UI
{
    /// <summary>
    /// Graybox weapon readout (IMGUI), bottom right above the controls hint: the active weapon's name
    /// bright, the others dimmed, with the swap keys. Reads the local player's <see cref="PlayerWeapon"/>.
    /// </summary>
    public class WeaponHud : MonoBehaviour
    {
        GUIStyle m_Active;
        GUIStyle m_Other;

        void OnGUI()
        {
            PlayerAvatar me = PlayerAvatar.Local;
            PlayerWeapon weapon = me != null ? me.GetComponent<PlayerWeapon>() : null;
            if (weapon == null || weapon.Count == 0)
            {
                return;
            }
            EnsureStyles();

            const float width = 300f;
            const float line = 26f;
            float x = Screen.width - width - 14f;
            float y = Screen.height - 66f - line * weapon.Count - 18f; // clear of the "Upgrades:" line below
            int current = weapon.CurrentIndex;
            for (int i = 0; i < weapon.Count; i++)
            {
                WeaponDefinition def = weapon.Get(i);
                if (def == null) continue;
                bool active = i == current;
                GUI.Label(new Rect(x, y + i * line, width, line), (active ? "» " : "") + def.displayName, active ? m_Active : m_Other);
            }
            GUI.Label(new Rect(x, y + weapon.Count * line, width, 20f), "Q / wheel to swap", m_Other);
        }

        void EnsureStyles()
        {
            if (m_Active != null)
            {
                return;
            }
            m_Active = new GUIStyle(GUI.skin.label) { fontSize = 18, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleRight };
            m_Active.normal.textColor = new Color(1f, 0.82f, 0.5f);
            m_Other = new GUIStyle(GUI.skin.label) { fontSize = 14, alignment = TextAnchor.MiddleRight };
            m_Other.normal.textColor = new Color(0.75f, 0.75f, 0.75f, 0.45f);
        }
    }
}
