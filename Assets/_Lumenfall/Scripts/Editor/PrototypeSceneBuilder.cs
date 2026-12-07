using System.Collections.Generic;
using System.Linq;
using System.IO;
using Lumenfall.Beacons;
using Lumenfall.Combat;
using Lumenfall.Enemies;
using Lumenfall.Lighting;
using Lumenfall.Player;
using Lumenfall.Run;
using Lumenfall.Traps;
using Lumenfall.UI;
using Unity.AI.Navigation;
using Unity.Netcode;
using Unity.Netcode.Components;
using Unity.Netcode.Transports.UTP;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.AI;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;
using LightShape = Lumenfall.Lighting.LightShape;

namespace Lumenfall.EditorTools
{
    /// <summary>
    /// Lumenfall > Build Prototype Scene. Generates the whole graybox prototype from code: materials,
    /// data assets, network prefabs, and the Drowned Docks district scene.
    ///
    /// Split by system into partial files so separate features rarely touch the same file:
    /// .Data (asset defaults), .Player, .Enemies, .Traps, .Beacons, .Run (prefabs), .District (map layout),
    /// .Scene (scene setup), .Fx (effect materials, post-processing). This file holds the entry point and
    /// shared helpers. Add a new system's prefab in its own partial file and wire it up in BuildWithoutPrompt.
    ///
    /// Safe to re-run: prefabs and the scene are regenerated in place (asset GUIDs are kept, so network
    /// prefab hashes stay stable). Data assets are only given default values when first created, so
    /// balance tweaks made in the Inspector survive a rebuild.
    /// </summary>
    public static partial class PrototypeSceneBuilder
    {
        const string Root = "Assets/_Lumenfall";
        const string DataDir = Root + "/Data";
        const string PrefabDir = Root + "/Prefabs";
        const string MaterialDir = Root + "/Materials";
        const string SceneDir = Root + "/Scenes";
        const string ScenePath = SceneDir + "/Prototype.unity";
        const string NetworkPrefabsPath = "Assets/DefaultNetworkPrefabs.asset";
        const string FxDir = Root + "/Art/Fx";
        const string SettingsDir = Root + "/Settings";
        const string VolumePath = SettingsDir + "/PrototypePostFx.asset";

        // The smog: near-black with a sickly teal undertone (design doc: "two worlds on every screen").
        static readonly Color FogColor = new Color(0.018f, 0.04f, 0.045f);
        static readonly Color Amber = new Color(1f, 0.68f, 0.32f);

        // Materials, filled by CreateMaterials.
        static Material s_Cobble, s_Brick, s_Iron, s_Brass, s_Coat, s_Soot, s_GlowAmber, s_GlowTeal, s_GlowEmber, s_Crate;
        static Material s_FxAdditive, s_FxSmoke, s_Water, s_BrickDark;

        [MenuItem("Lumenfall/Build Prototype Scene")]
        public static void Build()
        {
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo())
            {
                return;
            }
            BuildWithoutPrompt();
        }

        /// <summary>Builds everything without asking about unsaved scenes (automation saves them first).</summary>
        public static void BuildWithoutPrompt()
        {
            EnsureFolder(DataDir + "/Enemies");
            EnsureFolder(DataDir + "/Traps");
            EnsureFolder(PrefabDir);
            EnsureFolder(MaterialDir);
            EnsureFolder(SceneDir);
            EnsureFolder(FxDir);
            EnsureFolder(SettingsDir);

            // Build prefab roots in a blank, unsaved scene. If they were created in the Prototype scene
            // (in Build Settings), Netcode would treat them as in-scene placed objects and bake a scene
            // object id into the prefab instead of the prefab's own id.
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            CreateMaterials();
            CreateFxMaterials();

            // Data assets first (prefabs reference them), then prefabs, then wire prefab refs back into data.
            EnemyDefinition wispDef = LoadOrCreate<EnemyDefinition>(DataDir + "/Enemies/Enemy_SootWisp.asset", DefaultWisp);
            EnemyDefinition huskDef = LoadOrCreate<EnemyDefinition>(DataDir + "/Enemies/Enemy_MurkHusk.asset", DefaultHusk);
            TrapDefinition grinderDef = LoadOrCreate<TrapDefinition>(DataDir + "/Traps/Trap_GearGrinder.asset", DefaultGrinder);
            TrapDefinition ventDef = LoadOrCreate<TrapDefinition>(DataDir + "/Traps/Trap_SteamVent.asset", DefaultVent);

            GameObject wisp = SavePrefab(BuildWisp(wispDef), "SootWisp");
            GameObject husk = SavePrefab(BuildHusk(huskDef), "MurkHusk");
            GameObject grinder = SavePrefab(BuildGrinder(grinderDef), "GearGrinder");
            GameObject vent = SavePrefab(BuildVent(ventDef), "SteamVent");
            GameObject hearth = SavePrefab(BuildHearth(), "HearthEngine");
            GameObject director = SavePrefab(BuildDirector(wispDef, huskDef), "RunDirector");
            GameObject site = SavePrefab(BuildSite(), "BeaconSite");
            GameObject player = SavePrefab(BuildPlayer(grinderDef, ventDef), "Lamplighter");

            wispDef.prefab = wisp;
            huskDef.prefab = husk;
            grinderDef.prefab = grinder;
            ventDef.prefab = vent;
            foreach (Object o in new Object[] { wispDef, huskDef, grinderDef, ventDef })
            {
                EditorUtility.SetDirty(o);
            }

            FixNetworkPrefabIds(player, wisp, husk, grinder, vent, hearth, director, site);
            NetworkPrefabsList prefabList = RegisterNetworkPrefabs(player, wisp, husk, grinder, vent, hearth, director, site);
            AssetDatabase.SaveAssets();

            BuildScene(player, hearth, director, site, prefabList);

            Debug.Log("Lumenfall prototype built. Open Assets/_Lumenfall/Scenes/Prototype.unity, press Play, click Host.");
        }


        /// <summary>
        /// Gives every network prefab its proper Netcode id, computed from the prefab asset itself, and
        /// clears any in-scene-placed state. Netcode tells clients which prefab to spawn by this id, so
        /// a zero or duplicate id makes clients spawn the wrong thing; the build fails loudly instead.
        /// </summary>
        static void FixNetworkPrefabIds(params GameObject[] prefabs)
        {
            // NetworkObject.OnValidate (internal) computes GlobalObjectIdHash from the object's GlobalObjectId;
            // on a prefab asset that is the asset's own id, so it's stable across rebuilds and machines.
            const System.Reflection.BindingFlags Any = System.Reflection.BindingFlags.Instance
                | System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Public;
            var validate = typeof(NetworkObject).GetMethod("OnValidate", Any);
            var hashField = typeof(NetworkObject).GetField("GlobalObjectIdHash", Any);
            var seen = new Dictionary<uint, string>();
            foreach (GameObject prefab in prefabs)
            {
                var networkObject = prefab.GetComponent<NetworkObject>();
                validate?.Invoke(networkObject, null);
                uint hash = hashField != null ? (uint)hashField.GetValue(networkObject) : 0;
                if (hash == 0)
                {
                    throw new System.InvalidOperationException($"Network prefab {prefab.name} has no GlobalObjectIdHash");
                }
                if (seen.TryGetValue(hash, out string other))
                {
                    throw new System.InvalidOperationException($"Network prefabs {other} and {prefab.name} share GlobalObjectIdHash {hash}");
                }
                seen[hash] = prefab.name;

                // Write through SerializedObject and save the prefab explicitly: in batch mode a field set
                // by OnValidate plus SetDirty/SaveAssets never reaches the file.
                var so = new SerializedObject(networkObject);
                so.FindProperty("GlobalObjectIdHash").uintValue = hash;
                so.FindProperty("m_InScenePlaced").boolValue = false;
                so.FindProperty("InScenePlacedSourceGlobalObjectIdHash").uintValue = 0;
                so.FindProperty("SceneMigrationSynchronization").boolValue = true;
                so.ApplyModifiedPropertiesWithoutUndo();
                PrefabUtility.SavePrefabAsset(prefab);

                // Trust but verify: the id clients will use is the one in the file. Headless (batch mode)
                // Unity saves this field as 0 regardless, so write it into the prefab's YAML directly; the
                // value is deterministic (derived from the prefab's asset GUID), identical to the editor's.
                string path = AssetDatabase.GetAssetPath(prefab);
                var idLine = new System.Text.RegularExpressions.Regex(@"^(\s*)GlobalObjectIdHash: \d+\s*$",
                    System.Text.RegularExpressions.RegexOptions.Multiline);
                string text = System.IO.File.ReadAllText(path);
                if (!text.Contains($"GlobalObjectIdHash: {hash}\n") && idLine.IsMatch(text))
                {
                    System.IO.File.WriteAllText(path, idLine.Replace(text, m => $"{m.Groups[1].Value}GlobalObjectIdHash: {hash}\n", 1));
                    AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate);
                }
                if (!System.IO.File.ReadAllText(path).Contains($"GlobalObjectIdHash: {hash}"))
                {
                    throw new System.InvalidOperationException($"{path} was saved without its Netcode id {hash}");
                }
            }
            Debug.Log("[Builder] Network prefab ids: " + string.Join(", ", seen.Select(kv => $"{kv.Value}={kv.Key}")));
        }

        static NetworkPrefabsList RegisterNetworkPrefabs(params GameObject[] prefabs)
        {
            // Reuse Netcode's default list (it may also auto-add prefabs) so nothing is registered twice.
            var list = AssetDatabase.LoadAssetAtPath<NetworkPrefabsList>(NetworkPrefabsPath);
            if (list == null)
            {
                list = ScriptableObject.CreateInstance<NetworkPrefabsList>();
                AssetDatabase.CreateAsset(list, NetworkPrefabsPath);
            }
            foreach (GameObject prefab in prefabs)
            {
                if (!list.Contains(prefab))
                {
                    list.Add(new NetworkPrefab { Prefab = prefab });
                }
            }
            EditorUtility.SetDirty(list);
            return list;
        }

        static GameObject Primitive(PrimitiveType type, string name, Transform parent, Vector3 localPosition, Vector3 localScale, Material material, bool keepCollider = false)
        {
            GameObject go = GameObject.CreatePrimitive(type);
            go.name = name;
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPosition;
            go.transform.localScale = localScale;
            go.GetComponent<Renderer>().sharedMaterial = material;
            if (!keepCollider)
            {
                Object.DestroyImmediate(go.GetComponent<Collider>());
            }
            return go;
        }

        static GameObject SavePrefab(GameObject instance, string name)
        {
            string path = $"{PrefabDir}/{name}.prefab";
            GameObject prefab = PrefabUtility.SaveAsPrefabAsset(instance, path);
            Object.DestroyImmediate(instance);
            return prefab;
        }

        static T LoadOrCreate<T>(string path, System.Action<T> setDefaults) where T : ScriptableObject
        {
            var asset = AssetDatabase.LoadAssetAtPath<T>(path);
            if (asset != null)
            {
                return asset;
            }
            asset = ScriptableObject.CreateInstance<T>();
            setDefaults(asset);
            AssetDatabase.CreateAsset(asset, path);
            return asset;
        }

        static void CreateMaterials()
        {
            s_Cobble = Mat("Cobblestone", new Color(0.16f, 0.15f, 0.14f), smoothness: 0.35f);
            s_Brick = Mat("SootBrick", new Color(0.22f, 0.13f, 0.1f));
            // Black emission is enabled on anything that can be hit, so HitFeedback's flash override shows.
            s_Iron = Mat("WroughtIron", new Color(0.12f, 0.12f, 0.13f), metallic: 0.8f, smoothness: 0.45f, emission: Color.black);
            s_Brass = Mat("Brass", new Color(0.78f, 0.58f, 0.25f), metallic: 0.9f, smoothness: 0.6f, emission: Color.black);
            s_Coat = Mat("LamplighterCoat", new Color(0.18f, 0.2f, 0.24f), emission: Color.black);
            s_Soot = Mat("Soot", new Color(0.03f, 0.03f, 0.035f), smoothness: 0.1f, emission: Color.black);
            s_Crate = Mat("Crate", new Color(0.3f, 0.22f, 0.14f));
            s_BrickDark = Mat("SootBrickDark", new Color(0.14f, 0.09f, 0.075f));
            s_Water = Mat("CanalWater", new Color(0.015f, 0.05f, 0.055f), metallic: 0.2f, smoothness: 0.95f);
            s_GlowAmber = Mat("GlowAmber", Amber, emission: Amber * 4f);
            s_GlowTeal = Mat("GlowTeal", new Color(0.3f, 0.9f, 0.8f), emission: new Color(0.3f, 0.9f, 0.8f) * 3f);
            s_GlowEmber = Mat("GlowEmber", new Color(1f, 0.35f, 0.1f), emission: new Color(1f, 0.35f, 0.1f) * 3f);
        }

        static Material Mat(string name, Color color, float metallic = 0f, float smoothness = 0.2f, Color? emission = null)
        {
            string path = $"{MaterialDir}/{name}.mat";
            var mat = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (mat == null)
            {
                Shader shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
                mat = new Material(shader);
                AssetDatabase.CreateAsset(mat, path);
            }
            mat.SetColor("_BaseColor", color);
            mat.SetColor("_Color", color);
            mat.SetFloat("_Metallic", metallic);
            mat.SetFloat("_Smoothness", smoothness);
            if (emission.HasValue)
            {
                mat.EnableKeyword("_EMISSION");
                mat.SetColor("_EmissionColor", emission.Value);
                mat.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeEmissive;
            }
            EditorUtility.SetDirty(mat);
            return mat;
        }


        static void EnsureFolder(string path)
        {
            if (AssetDatabase.IsValidFolder(path))
            {
                return;
            }
            string parent = Path.GetDirectoryName(path).Replace('\\', '/');
            EnsureFolder(parent);
            AssetDatabase.CreateFolder(parent, Path.GetFileName(path));
        }

        static void AddSceneToBuildSettings(string path)
        {
            var scenes = new List<EditorBuildSettingsScene>(EditorBuildSettings.scenes);
            scenes.RemoveAll(s => s.path == path);
            scenes.Insert(0, new EditorBuildSettingsScene(path, true));
            EditorBuildSettings.scenes = scenes.ToArray();
        }
    }
}
