using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Lumenfall.EditorTools
{
    /// <summary>
    /// Non-interactive entry points for tools/lf.py. Each runs the same way from a menu item (live editor,
    /// triggered over MCP) or from -executeMethod (headless), never shows a dialog, and writes
    /// Builds/automation/&lt;name&gt;.json when done so the caller can wait for long jobs without holding
    /// a connection open.
    /// </summary>
    public static class Automation
    {
        public const string ResultDir = "Builds/automation";
        public const string PlayerPath = "Builds/Windows/Lumenfall.exe";

        [MenuItem("Lumenfall/Automation/Build Prototype Scene (no prompts)")]
        public static void BuildScene()
        {
            Run("scene", () =>
            {
                SaveNamedDirtyScenes();
                PrototypeSceneBuilder.BuildWithoutPrompt();
                return "Prototype scene built";
            });
        }

        [MenuItem("Lumenfall/Automation/Build Windows Player")]
        public static void BuildWindowsPlayer()
        {
            Run("player", () =>
            {
                SaveNamedDirtyScenes();
                string[] scenes = EditorBuildSettings.scenes.Where(s => s.enabled).Select(s => s.path).ToArray();
                if (scenes.Length == 0)
                {
                    throw new InvalidOperationException("No scenes in Build Settings: build the prototype scene first.");
                }
                BuildReport report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
                {
                    scenes = scenes,
                    locationPathName = PlayerPath,
                    target = BuildTarget.StandaloneWindows64,
                    options = BuildOptions.CompressWithLz4HC, // smaller download for playtesters
                });
                if (report.summary.result != BuildResult.Succeeded)
                {
                    throw new InvalidOperationException($"Build {report.summary.result}: {report.summary.totalErrors} error(s)");
                }
                return $"Built {PlayerPath} in {report.summary.totalTime.TotalSeconds:0}s";
            });
        }

        /// <summary>Saves open scenes that have a file (generated scenes); untitled scratch scenes are left alone.</summary>
        static void SaveNamedDirtyScenes()
        {
            for (int i = 0; i < EditorSceneManager.sceneCount; i++)
            {
                var scene = EditorSceneManager.GetSceneAt(i);
                if (scene.isDirty && !string.IsNullOrEmpty(scene.path))
                {
                    EditorSceneManager.SaveScene(scene);
                }
            }
        }

        static void Run(string name, Func<string> job)
        {
            Directory.CreateDirectory(ResultDir);
            string path = Path.Combine(ResultDir, name + ".json");
            bool ok;
            string message;
            try
            {
                message = job();
                ok = true;
            }
            catch (Exception e)
            {
                ok = false;
                message = e.Message;
                Debug.LogException(e);
            }
            File.WriteAllText(path, JsonUtility.ToJson(new Result { ok = ok, message = message, time = DateTime.UtcNow.ToString("o") }));
            Debug.Log($"[Automation] {name}: {(ok ? "OK" : "FAILED")} - {message}");
            if (Application.isBatchMode)
            {
                EditorApplication.Exit(ok ? 0 : 1);
            }
        }

        [Serializable]
        class Result
        {
            public bool ok;
            public string message;
            public string time;
        }
    }
}
