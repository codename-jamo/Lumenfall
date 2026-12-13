using System.Collections.Generic;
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
    // The Prototype scene: lighting, post-processing, networking, bootstrap, menu camera and HUD.
    public static partial class PrototypeSceneBuilder
    {
        static void BuildScene(GameObject playerPrefab, GameObject hearthPrefab, GameObject directorPrefab, GameObject sitePrefab, NetworkPrefabsList prefabList)
        {
            Scene scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            // Gaslamp night: almost no ambient light, thick sooty fog. Your light is the only warmth.
            RenderSettings.skybox = null;
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
            RenderSettings.ambientLight = new Color(0.03f, 0.05f, 0.06f);
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.ExponentialSquared;
            RenderSettings.fogDensity = 0.035f;
            RenderSettings.fogColor = FogColor;

            var post = new GameObject("PostProcessing").AddComponent<Volume>();
            post.isGlobal = true;
            post.sharedProfile = CreatePostFxProfile();

            var fx = new GameObject("FxAssets").AddComponent<FxAssets>();
            fx.additive = s_FxAdditive;
            fx.smoke = s_FxSmoke;

            var moon = new GameObject("Moonlight").AddComponent<UnityEngine.Light>();
            moon.type = LightType.Directional;
            moon.intensity = 0.12f;
            moon.color = new Color(0.55f, 0.65f, 0.85f);
            moon.shadows = LightShadows.None;
            moon.transform.rotation = Quaternion.Euler(50f, -30f, 0f);

            BuildDistrict();

            var spawns = new GameObject("PlayerSpawns").transform;
            for (int i = 0; i < 4; i++)
            {
                var p = new GameObject("PlayerSpawn" + i);
                p.transform.SetParent(spawns, false);
                p.transform.position = new Vector3(-3f + i * 2f, 0.1f, -6f);
                p.AddComponent<PlayerSpawnPoint>();
            }

            var hearthSpot = new GameObject("HearthSpot").transform;
            var road = new GameObject("HearthRoute").AddComponent<HearthRoute>();
            road.points = HearthRoadPoints(out road.stopZones);

            // Networking.
            var netGo = new GameObject("NetworkManager");
            var manager = netGo.AddComponent<NetworkManager>();
            var transport = netGo.AddComponent<UnityTransport>();
            if (manager.NetworkConfig == null)
            {
                manager.NetworkConfig = new NetworkConfig();
            }
            manager.NetworkConfig.NetworkTransport = transport;
            manager.NetworkConfig.PlayerPrefab = playerPrefab;
            manager.NetworkConfig.Prefabs.NetworkPrefabsLists.Clear();
            manager.NetworkConfig.Prefabs.NetworkPrefabsLists.Add(prefabList);

            var bootstrap = new GameObject("ServerBootstrap").AddComponent<ServerBootstrap>();
            bootstrap.hearthPrefab = hearthPrefab;
            bootstrap.hearthSpot = hearthSpot;
            bootstrap.runDirectorPrefab = directorPrefab;
            bootstrap.beaconSitePrefab = sitePrefab;

            // Menu camera + HUD.
            var menuCam = new GameObject("MenuCamera").AddComponent<Camera>();
            menuCam.clearFlags = CameraClearFlags.SolidColor;
            menuCam.backgroundColor = FogColor;
            menuCam.GetUniversalAdditionalCameraData().renderPostProcessing = true;
            menuCam.transform.position = new Vector3(0f, 28f, -30f);
            menuCam.transform.LookAt(Vector3.zero);
            menuCam.gameObject.AddComponent<AudioListener>();
            var hud = new GameObject("PrototypeHud").AddComponent<PrototypeHud>();
            hud.menuCamera = menuCam;
            hud.gameObject.AddComponent<WeaponHud>();
            new GameObject("UpgradeDraftHud").AddComponent<UpgradeDraftHud>();

            EditorSceneManager.SaveScene(scene, ScenePath);
            AddSceneToBuildSettings(ScenePath);
        }
    }
}
