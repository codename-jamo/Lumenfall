using UnityEditor;
using UnityEngine;

namespace Lumenfall.EditorTools
{
    /// <summary>
    /// Turns on MCP for Unity's "start the local server when the editor loads" setting for this project,
    /// so Claude Code (configured in the repo's .mcp.json, http://127.0.0.1:8080/mcp) can drive the open
    /// editor without anyone clicking Start in Window > MCP for Unity. Runs once per machine; after that
    /// the setting is yours to change in that window.
    /// </summary>
    [InitializeOnLoad]
    static class McpAutoStart
    {
        // Must match MCPForUnity.Editor.Constants.EditorPrefKeys.AutoStartOnLoad (internal in the package).
        const string AutoStartKey = "MCPForUnity.AutoStartOnLoad";
        const string DoneKey = "Lumenfall.McpAutoStartApplied";

        static McpAutoStart()
        {
            if (Application.isBatchMode || EditorPrefs.GetBool(DoneKey, false))
            {
                return;
            }
            EditorPrefs.SetBool(DoneKey, true);
            if (EditorPrefs.GetBool(AutoStartKey, false))
            {
                return;
            }
            EditorPrefs.SetBool(AutoStartKey, true);
            Debug.Log("[Lumenfall] Enabled MCP for Unity auto-start so Claude Code can connect. Reloading scripts once to apply.");
            // The package reads the setting on domain load, so reload once to start the server now.
            EditorApplication.delayCall += EditorUtility.RequestScriptReload;
        }
    }
}
