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
    /// <summary>
    /// Lumenfall > Build Prototype Scene. Generates the whole graybox prototype from code: materials,
    /// data assets, network prefabs, and a small Drowned Docks district with the Hearth at its centre,
    /// four lanes, trap sockets, gas lamps and Murk spawn points.
    ///
    /// Safe to re-run: prefabs and the scene are regenerated in place (asset GUIDs are kept, so network
    /// prefab hashes stay stable). Data assets are only given default values when first created, so
    /// balance tweaks made in the Inspector survive a rebuild.
    /// </summary>
    public static class PrototypeSceneBuilder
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
        static Material s_FxAdditive, s_FxSmoke;

        [MenuItem("Lumenfall/Build Prototype Scene")]
        public static void Build()
        {
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo())
            {
                return;
            }

            EnsureFolder(DataDir + "/Enemies");
            EnsureFolder(DataDir + "/Traps");
            EnsureFolder(PrefabDir);
            EnsureFolder(MaterialDir);
            EnsureFolder(SceneDir);
            EnsureFolder(FxDir);
            EnsureFolder(SettingsDir);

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
            GameObject player = SavePrefab(BuildPlayer(grinderDef, ventDef), "Lamplighter");

            wispDef.prefab = wisp;
            huskDef.prefab = husk;
            grinderDef.prefab = grinder;
            ventDef.prefab = vent;
            foreach (Object o in new Object[] { wispDef, huskDef, grinderDef, ventDef })
            {
                EditorUtility.SetDirty(o);
            }

            NetworkPrefabsList prefabList = RegisterNetworkPrefabs(player, wisp, husk, grinder, vent, hearth, director);
            AssetDatabase.SaveAssets();

            BuildScene(player, hearth, director, prefabList);

            Debug.Log("Lumenfall prototype built. Open Assets/_Lumenfall/Scenes/Prototype.unity, press Play, click Host.");
        }

        // ------------------------------------------------------------------ data defaults

        static void DefaultWisp(EnemyDefinition d)
        {
            d.displayName = "Soot Wisp";
            d.maxHealth = 20f;
            d.moveSpeed = 4.2f;
            d.attackDamage = 5f;
            d.attackRange = 1.5f;
            d.attackInterval = 0.8f;
            d.aggroRadius = 6f;
            d.aetherReward = 4;
            d.lightBurnPerSecond = new[] { 0f, 0f, 1f, 3f }; // Attrition, not a kill: wisps must still reach the Hearth.
            d.damageTakenMultiplier = new[] { 1f, 1f, 1.25f, 1.5f };
            d.darkRegenPerSecond = 3f;
        }

        static void DefaultHusk(EnemyDefinition d)
        {
            d.displayName = "Murk Husk";
            d.maxHealth = 140f;
            d.moveSpeed = 2.6f;
            d.attackDamage = 18f;
            d.attackRange = 2.2f;
            d.attackInterval = 1.4f;
            d.aggroRadius = 8f;
            d.aetherReward = 15;
            d.lightBurnPerSecond = new[] { 0f, 0f, 0f, 0f };
            d.damageTakenMultiplier = new[] { 0.25f, 0.75f, 1.25f, 1.5f };
            d.darkRegenPerSecond = 0f;
        }

        static void DefaultGrinder(TrapDefinition d)
        {
            d.displayName = "Gear Grinder";
            d.aetherCost = 50;
            d.damage = 6f;
            d.interval = 0.4f;
            d.knockback = 0f;
            d.areaSize = new Vector3(2.6f, 1.5f, 2.6f);
            d.areaForwardOffset = 0f;
        }

        static void DefaultVent(TrapDefinition d)
        {
            d.displayName = "Steam Vent";
            d.aetherCost = 75;
            d.damage = 22f;
            d.interval = 2.5f;
            d.knockback = 10f;
            d.areaSize = new Vector3(3f, 2f, 4f);
            d.areaForwardOffset = 2f;
        }

        // ------------------------------------------------------------------ prefabs

        static GameObject BuildPlayer(TrapDefinition grinder, TrapDefinition vent)
        {
            var root = new GameObject("Lamplighter");
            var cc = root.AddComponent<CharacterController>();
            cc.height = 1.8f;
            cc.radius = 0.35f;
            cc.center = new Vector3(0f, 0.9f, 0f);

            root.AddComponent<NetworkObject>();
            var nt = root.AddComponent<NetworkTransform>();
            nt.AuthorityMode = NetworkTransform.AuthorityModes.Owner;
            nt.SyncRotAngleX = false;
            nt.SyncRotAngleZ = false;
            nt.SyncScaleX = nt.SyncScaleY = nt.SyncScaleZ = false;

            root.AddComponent<Health>();
            var avatar = root.AddComponent<PlayerAvatar>();
            root.AddComponent<PlayerMotor>();
            var lantern = root.AddComponent<PlayerLantern>();
            var weapon = root.AddComponent<PlayerWeapon>();
            var builder = root.AddComponent<PlayerBuilder>();

            GameObject body = Primitive(PrimitiveType.Capsule, "Body", root.transform, new Vector3(0f, 0.9f, 0f), new Vector3(0.7f, 0.9f, 0.7f), s_Coat);

            var pivot = new GameObject("CameraPivot").transform;
            pivot.SetParent(root.transform, false);
            pivot.localPosition = new Vector3(0f, 1.6f, 0f);

            // The camera sits on its own child so recoil and shake never change where you aim.
            var eyes = new GameObject("Eyes");
            eyes.transform.SetParent(pivot, false);
            var cam = eyes.AddComponent<Camera>();
            cam.nearClipPlane = 0.05f;
            cam.fieldOfView = 75f;
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = FogColor;
            cam.enabled = false; // The owner enables its own camera on spawn.
            cam.GetUniversalAdditionalCameraData().renderPostProcessing = true;
            var listener = eyes.AddComponent<AudioListener>();
            listener.enabled = false;
            var viewKick = eyes.AddComponent<ViewKick>();

            // Lantern: glow (point) and arc beam (cone), held low on the left.
            var lanternRoot = new GameObject("Lantern").transform;
            lanternRoot.SetParent(pivot, false);
            // Low and out to the left: closer in, its bloom swamps the HUD.
            lanternRoot.localPosition = new Vector3(-0.42f, -0.42f, 0.6f);
            // Open frame (base, cap, corner posts) so the flame inside is visible and blooms.
            Primitive(PrimitiveType.Cylinder, "LanternBase", lanternRoot, new Vector3(0f, -0.09f, 0f), new Vector3(0.15f, 0.015f, 0.15f), s_Iron);
            Primitive(PrimitiveType.Cylinder, "LanternCap", lanternRoot, new Vector3(0f, 0.09f, 0f), new Vector3(0.12f, 0.015f, 0.12f), s_Iron);
            for (int i = 0; i < 4; i++)
            {
                float a = (45f + 90f * i) * Mathf.Deg2Rad;
                Primitive(PrimitiveType.Cube, "LanternPost" + i, lanternRoot, new Vector3(Mathf.Cos(a) * 0.055f, 0f, Mathf.Sin(a) * 0.055f), new Vector3(0.012f, 0.18f, 0.012f), s_Iron);
            }
            Primitive(PrimitiveType.Sphere, "LanternFlame", lanternRoot, Vector3.zero, new Vector3(0.06f, 0.09f, 0.06f), s_GlowAmber);

            var glowGo = new GameObject("Glow");
            glowGo.transform.SetParent(lanternRoot, false);
            var glowLight = glowGo.AddComponent<UnityEngine.Light>();
            glowLight.type = LightType.Point;
            glowLight.range = 7.5f; // Fades out right at the Dim edge (7 m).
            glowLight.intensity = 2.5f;
            glowLight.color = Amber;
            glowLight.shadows = LightShadows.None;
            var glow = glowGo.AddComponent<LightSource>();
            glow.shape = LightShape.Point;
            glow.bandRadii = new[] { 3f, 7f };
            glow.bandLevels = new[] { LightLevel.Lit, LightLevel.Dim };
            glow.visual = glowLight;

            var beamGo = new GameObject("ArcBeam");
            beamGo.transform.SetParent(lanternRoot, false);
            var beamLight = beamGo.AddComponent<UnityEngine.Light>();
            beamLight.type = LightType.Spot;
            beamLight.range = 18f;
            beamLight.spotAngle = 36f;
            beamLight.intensity = 9f;
            beamLight.color = new Color(1f, 0.92f, 0.78f);
            beamLight.shadows = LightShadows.None;
            var beam = beamGo.AddComponent<LightSource>();
            beam.shape = LightShape.Cone;
            beam.coneRange = 16f;
            beam.coneHalfAngle = 18f;
            beam.coneLevel = LightLevel.Lit;
            beam.visual = beamLight;
            beam.Active = false;

            // Steam Repeater, held on the right.
            // Dark iron with a brass band: shiny brass this close to your own lantern blows out to a white-orange slab.
            var gun = Primitive(PrimitiveType.Cube, "SteamRepeater", pivot, new Vector3(0.3f, -0.25f, 0.45f), new Vector3(0.08f, 0.1f, 0.6f), s_Iron);
            Primitive(PrimitiveType.Cube, "BrassBand", gun.transform, new Vector3(0f, 0f, 0.25f), new Vector3(1.15f, 1.15f, 0.08f), s_Brass);
            var muzzle = new GameObject("Muzzle").transform;
            muzzle.SetParent(gun.transform, false);
            muzzle.localPosition = new Vector3(0f, 0f, 0.55f);

            viewKick.gun = gun.transform;

            avatar.cameraPivot = pivot;
            avatar.playerCamera = cam;
            avatar.audioListener = listener;
            avatar.viewKick = viewKick;
            avatar.hideForOwner = new[] { body.GetComponent<Renderer>() };
            lantern.glow = glow;
            lantern.beam = beam;
            weapon.muzzle = muzzle;
            builder.trapOptions = new[] { grinder, vent };
            return root;
        }

        static GameObject BuildEnemy(string name, EnemyDefinition def, float radius, float height)
        {
            var root = new GameObject(name);
            var agent = root.AddComponent<NavMeshAgent>();
            agent.radius = radius;
            agent.height = height;
            agent.angularSpeed = 720f;
            agent.acceleration = 20f;

            var capsule = root.AddComponent<CapsuleCollider>();
            capsule.radius = radius;
            capsule.height = height;
            capsule.center = new Vector3(0f, height * 0.5f, 0f);

            var body = root.AddComponent<Rigidbody>();
            body.isKinematic = true;

            root.AddComponent<NetworkObject>();
            var nt = root.AddComponent<NetworkTransform>();
            nt.SyncRotAngleX = false;
            nt.SyncRotAngleZ = false;
            nt.SyncScaleX = nt.SyncScaleY = nt.SyncScaleZ = false;

            root.AddComponent<Health>();
            root.AddComponent<Enemy>().definition = def;

            // Model lives under its own child so hit squash never scales colliders or the agent.
            var visual = new GameObject("Visual").transform;
            visual.SetParent(root.transform, false);
            var feedback = root.AddComponent<HitFeedback>();
            feedback.visual = visual;
            feedback.numberHeight = height + 0.3f;
            return root;
        }

        static GameObject BuildWisp(EnemyDefinition def)
        {
            GameObject root = BuildEnemy("SootWisp", def, 0.35f, 1.2f);
            Transform visual = root.transform.Find("Visual");
            Primitive(PrimitiveType.Sphere, "Body", visual, new Vector3(0f, 0.7f, 0f), Vector3.one * 0.8f, s_Soot);
            Primitive(PrimitiveType.Sphere, "Eye", visual, new Vector3(0f, 0.8f, 0.35f), Vector3.one * 0.18f, s_GlowTeal);
            return root;
        }

        static GameObject BuildHusk(EnemyDefinition def)
        {
            GameObject root = BuildEnemy("MurkHusk", def, 0.6f, 2.2f);
            Transform visual = root.transform.Find("Visual");
            Primitive(PrimitiveType.Capsule, "Body", visual, new Vector3(0f, 1.1f, 0f), new Vector3(1.2f, 1.1f, 1.2f), s_Soot);
            Primitive(PrimitiveType.Cube, "BoilerArmor", visual, new Vector3(0f, 1.3f, 0.2f), new Vector3(1f, 0.9f, 0.8f), s_Iron);
            Primitive(PrimitiveType.Sphere, "EmberCore", visual, new Vector3(0f, 1.3f, 0.62f), Vector3.one * 0.3f, s_GlowEmber);
            root.GetComponent<HitFeedback>().flashThreshold = 6f;
            return root;
        }

        static GameObject BuildGrinder(TrapDefinition def)
        {
            var root = new GameObject("GearGrinder");
            root.AddComponent<NetworkObject>();
            var trap = root.AddComponent<Trap>();
            trap.definition = def;

            Primitive(PrimitiveType.Cylinder, "Base", root.transform, new Vector3(0f, 0.03f, 0f), new Vector3(2.4f, 0.03f, 2.4f), s_Iron);
            var spinner = new GameObject("Spinner").transform;
            spinner.SetParent(root.transform, false);
            spinner.localPosition = new Vector3(0f, 0.15f, 0f);
            for (int i = 0; i < 3; i++)
            {
                var blade = Primitive(PrimitiveType.Cube, "Blade" + i, spinner, Vector3.zero, new Vector3(2.2f, 0.12f, 0.2f), s_Brass);
                blade.transform.localRotation = Quaternion.Euler(0f, i * 60f, 0f);
            }
            trap.spinner = spinner;
            trap.statusLight = Primitive(PrimitiveType.Sphere, "Status", root.transform, new Vector3(0f, 0.3f, 0f), Vector3.one * 0.25f, s_GlowAmber).GetComponent<Renderer>();
            return root;
        }

        static GameObject BuildVent(TrapDefinition def)
        {
            var root = new GameObject("SteamVent");
            root.AddComponent<NetworkObject>();
            var trap = root.AddComponent<Trap>();
            trap.definition = def;

            Primitive(PrimitiveType.Cube, "Boiler", root.transform, new Vector3(0f, 0.3f, 0f), new Vector3(1.4f, 0.6f, 1.4f), s_Iron);
            var nozzle = Primitive(PrimitiveType.Cylinder, "Nozzle", root.transform, new Vector3(0f, 0.45f, 0.8f), new Vector3(0.35f, 0.3f, 0.35f), s_Brass);
            nozzle.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            trap.statusLight = Primitive(PrimitiveType.Sphere, "Status", root.transform, new Vector3(0f, 0.7f, 0f), Vector3.one * 0.25f, s_GlowAmber).GetComponent<Renderer>();
            return root;
        }

        static GameObject BuildHearth()
        {
            var root = new GameObject("HearthEngine");
            root.AddComponent<NetworkObject>();

            var collider = root.AddComponent<CapsuleCollider>();
            collider.radius = 1.5f;
            collider.height = 4f;
            collider.center = new Vector3(0f, 2f, 0f);

            // Spawned after the NavMesh bake, so it carves its own hole for enemies to path around.
            var obstacle = root.AddComponent<NavMeshObstacle>();
            obstacle.shape = NavMeshObstacleShape.Capsule;
            obstacle.radius = 1.5f;
            obstacle.height = 4f;
            obstacle.center = new Vector3(0f, 2f, 0f);
            obstacle.carving = true;

            var health = root.AddComponent<Health>();
            var so = new SerializedObject(health);
            so.FindProperty("maxHealth").floatValue = 600f;
            so.ApplyModifiedPropertiesWithoutUndo();

            var visual = new GameObject("Visual").transform;
            visual.SetParent(root.transform, false);
            Primitive(PrimitiveType.Cylinder, "Boiler", visual, new Vector3(0f, 1.6f, 0f), new Vector3(2.6f, 1.6f, 2.6f), s_Iron);
            Primitive(PrimitiveType.Cylinder, "BrassBand", visual, new Vector3(0f, 2.4f, 0f), new Vector3(2.75f, 0.12f, 2.75f), s_Brass);
            Primitive(PrimitiveType.Sphere, "ArcLamp", visual, new Vector3(0f, 3.9f, 0f), Vector3.one * 1.1f, s_GlowAmber);

            // When the Murk claws at the Hearth, everyone sees it flash red and hears it.
            var feedback = root.AddComponent<HitFeedback>();
            feedback.visual = visual;
            feedback.flashColor = new Color(1f, 0.15f, 0.05f);
            feedback.numberColor = new Color(1f, 0.35f, 0.25f);
            feedback.numberHeight = 4.8f;
            feedback.hitSound = Sfx.Hurt;
            feedback.hitVolume = 0.7f;

            var lightGo = new GameObject("ArcLight");
            lightGo.transform.SetParent(root.transform, false);
            lightGo.transform.localPosition = new Vector3(0f, 3.9f, 0f);
            var unityLight = lightGo.AddComponent<UnityEngine.Light>();
            unityLight.type = LightType.Point;
            unityLight.range = 19f; // Fades out right at the Dim edge (18 m), so the dark starts where the rules say.
            unityLight.intensity = 16f;
            unityLight.color = Amber;
            unityLight.shadows = LightShadows.Soft;
            var source = lightGo.AddComponent<LightSource>();
            source.shape = LightShape.Point;
            source.bandRadii = new[] { 4.5f, 14f, 18f };
            source.bandLevels = new[] { LightLevel.Blazing, LightLevel.Lit, LightLevel.Dim };
            source.isBeacon = true;
            source.visual = unityLight;
            lightGo.AddComponent<LightBoundary>();

            var beacon = root.AddComponent<Beacon>();
            beacon.isHearth = true;
            beacon.lightSource = source;
            return root;
        }

        static GameObject BuildDirector(EnemyDefinition wisp, EnemyDefinition husk)
        {
            var root = new GameObject("RunDirector");
            root.AddComponent<NetworkObject>();
            var director = root.AddComponent<RunDirector>();
            director.wisp = wisp;
            director.husk = husk;
            return root;
        }

        // ------------------------------------------------------------------ scene

        static void BuildScene(GameObject playerPrefab, GameObject hearthPrefab, GameObject directorPrefab, NetworkPrefabsList prefabList)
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
                p.transform.position = new Vector3(-3f + i * 2f, 0.1f, -5f);
                p.AddComponent<PlayerSpawnPoint>();
            }

            var hearthSpot = new GameObject("HearthSpot").transform;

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

            EditorSceneManager.SaveScene(scene, ScenePath);
            AddSceneToBuildSettings(ScenePath);
        }

        /// <summary>A plus-shaped district: four 10 m lanes between warehouse blocks, meeting at the Hearth.</summary>
        static void BuildDistrict()
        {
            var level = new GameObject("District");
            Transform t = level.transform;

            Primitive(PrimitiveType.Cube, "Cobblestones", t, new Vector3(0f, -0.5f, 0f), new Vector3(84f, 1f, 84f), s_Cobble, keepCollider: true);

            // Warehouse blocks fill each quadrant, leaving lanes along the axes.
            for (int sx = -1; sx <= 1; sx += 2)
            {
                for (int sz = -1; sz <= 1; sz += 2)
                {
                    Primitive(PrimitiveType.Cube, $"Warehouse_{sx}_{sz}", t, new Vector3(sx * 22.5f, 4f, sz * 22.5f), new Vector3(35f, 8f, 35f), s_Brick, keepCollider: true);
                }
            }

            // Perimeter walls keep everyone in the district.
            Primitive(PrimitiveType.Cube, "Wall_N", t, new Vector3(0f, 3f, 41f), new Vector3(84f, 6f, 2f), s_Brick, keepCollider: true);
            Primitive(PrimitiveType.Cube, "Wall_S", t, new Vector3(0f, 3f, -41f), new Vector3(84f, 6f, 2f), s_Brick, keepCollider: true);
            Primitive(PrimitiveType.Cube, "Wall_E", t, new Vector3(41f, 3f, 0f), new Vector3(2f, 6f, 84f), s_Brick, keepCollider: true);
            Primitive(PrimitiveType.Cube, "Wall_W", t, new Vector3(-41f, 3f, 0f), new Vector3(2f, 6f, 84f), s_Brick, keepCollider: true);

            int socketId = 0;
            Vector3[] directions = { Vector3.forward, Vector3.right, Vector3.back, Vector3.left };
            string[] names = { "North", "East", "South", "West" };
            for (int i = 0; i < directions.Length; i++)
            {
                Vector3 dir = directions[i];
                Vector3 side = Vector3.Cross(Vector3.up, dir);
                Quaternion outward = Quaternion.LookRotation(dir);
                var lane = new GameObject(names[i] + "Lane").transform;
                lane.SetParent(t, false);

                // Crates narrow each lane into a chokepoint at ~21 m.
                Primitive(PrimitiveType.Cube, "Crates_A", lane, dir * 21f + side * 3.6f + Vector3.up * 0.9f, new Vector3(2.6f, 1.8f, 2.2f), s_Crate, keepCollider: true)
                    .transform.rotation = outward;
                Primitive(PrimitiveType.Cube, "Crates_B", lane, dir * 22.5f - side * 3.8f + Vector3.up * 0.7f, new Vector3(2.2f, 1.4f, 2.2f), s_Crate, keepCollider: true)
                    .transform.rotation = outward;

                // Sockets: one in the Hearth's light, one at its dim edge, one out in the dark.
                foreach (float distance in new[] { 9f, 17f, 26f })
                {
                    var socket = new GameObject($"Socket_{names[i]}_{distance:0}");
                    socket.transform.SetParent(lane, false);
                    socket.transform.SetPositionAndRotation(dir * distance, outward);
                    socket.AddComponent<TrapSocket>().id = socketId++;
                }

                // A gas lamp lights the far socket dimly: traps there run at half speed unless you bring light.
                GasLamp(lane, dir * 26f + side * 4.4f);

                var spawn = new GameObject("MurkSpawn_" + names[i]);
                spawn.transform.SetParent(lane, false);
                spawn.transform.SetPositionAndRotation(dir * 36f, Quaternion.LookRotation(-dir));
                spawn.AddComponent<EnemySpawnPoint>();
            }

            var surface = level.AddComponent<NavMeshSurface>();
            surface.collectObjects = CollectObjects.Children;
            surface.useGeometry = NavMeshCollectGeometry.PhysicsColliders;
            level.AddComponent<NavMeshRuntimeBaker>();
        }

        static void GasLamp(Transform parent, Vector3 position)
        {
            var lamp = new GameObject("GasLamp").transform;
            lamp.SetParent(parent, false);
            lamp.position = position;
            Primitive(PrimitiveType.Cylinder, "Post", lamp, new Vector3(0f, 1.6f, 0f), new Vector3(0.15f, 1.6f, 0.15f), s_Iron, keepCollider: true);
            Primitive(PrimitiveType.Sphere, "Mantle", lamp, new Vector3(0f, 3.3f, 0f), Vector3.one * 0.35f, s_GlowAmber);

            var lightGo = new GameObject("GasLight");
            lightGo.transform.SetParent(lamp, false);
            lightGo.transform.localPosition = new Vector3(0f, 3.3f, 0f);
            var unityLight = lightGo.AddComponent<UnityEngine.Light>();
            unityLight.type = LightType.Point;
            unityLight.range = 6.5f; // Fades out right at the Dim edge (6 m).
            unityLight.intensity = 4f;
            unityLight.color = new Color(1f, 0.6f, 0.25f);
            unityLight.shadows = LightShadows.None;
            var source = lightGo.AddComponent<LightSource>();
            source.shape = LightShape.Point;
            source.bandRadii = new[] { 2f, 6f };
            source.bandLevels = new[] { LightLevel.Lit, LightLevel.Dim };
            source.visual = unityLight;
            lightGo.AddComponent<LightBoundary>();
        }

        // ------------------------------------------------------------------ helpers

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

        // ------------------------------------------------------------------ effects and post-processing

        static void CreateFxMaterials()
        {
            Texture2D dot = SoftDotTexture(FxDir + "/SoftDot.png");
            // HDR base colours push additive effects over the bloom threshold.
            s_FxAdditive = FxMat("FxAdditive", dot, additive: true, new Color(4f, 4f, 4f, 1f));
            s_FxSmoke = FxMat("FxSmoke", dot, additive: false, Color.white);
        }

        static Texture2D SoftDotTexture(string path)
        {
            if (!File.Exists(path))
            {
                const int size = 64;
                var tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
                for (int y = 0; y < size; y++)
                {
                    for (int x = 0; x < size; x++)
                    {
                        float u = (x + 0.5f) / size * 2f - 1f;
                        float v = (y + 0.5f) / size * 2f - 1f;
                        float a = Mathf.Clamp01(1f - Mathf.Sqrt(u * u + v * v));
                        tex.SetPixel(x, y, new Color(1f, 1f, 1f, a * a));
                    }
                }
                File.WriteAllBytes(path, tex.EncodeToPNG());
                Object.DestroyImmediate(tex);
                AssetDatabase.ImportAsset(path);
                var importer = (TextureImporter)AssetImporter.GetAtPath(path);
                importer.alphaIsTransparency = true;
                importer.wrapMode = TextureWrapMode.Clamp;
                importer.mipmapEnabled = true;
                importer.SaveAndReimport();
            }
            return AssetDatabase.LoadAssetAtPath<Texture2D>(path);
        }

        /// <summary>URP Particles/Unlit, transparent: additive (sparks, tracers) or alpha-blended (soot, steam).</summary>
        static Material FxMat(string name, Texture2D texture, bool additive, Color baseColor)
        {
            string path = $"{MaterialDir}/{name}.mat";
            var mat = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (mat == null)
            {
                Shader shader = Shader.Find("Universal Render Pipeline/Particles/Unlit");
                mat = new Material(shader);
                AssetDatabase.CreateAsset(mat, path);
            }
            mat.SetTexture("_BaseMap", texture);
            mat.SetColor("_BaseColor", baseColor);
            mat.SetFloat("_Surface", 1f);                // Transparent
            mat.SetFloat("_Blend", additive ? 2f : 0f);  // Additive : Alpha
            mat.SetFloat("_SrcBlend", (float)BlendMode.SrcAlpha);
            mat.SetFloat("_DstBlend", (float)(additive ? BlendMode.One : BlendMode.OneMinusSrcAlpha));
            mat.SetFloat("_SrcBlendAlpha", (float)BlendMode.One);
            mat.SetFloat("_DstBlendAlpha", (float)(additive ? BlendMode.One : BlendMode.OneMinusSrcAlpha));
            mat.SetFloat("_ZWrite", 0f);
            mat.SetFloat("_Cull", 0f);
            mat.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            mat.SetOverrideTag("RenderType", "Transparent");
            mat.renderQueue = (int)RenderQueue.Transparent;
            EditorUtility.SetDirty(mat);
            return mat;
        }

        /// <summary>
        /// The gaslamp grade: ACES, strong bloom on lamps and sparks, teal shadows against amber highlights,
        /// and a vignette. Recreated on every build so changes here always apply.
        /// </summary>
        static VolumeProfile CreatePostFxProfile()
        {
            AssetDatabase.DeleteAsset(VolumePath);
            var profile = ScriptableObject.CreateInstance<VolumeProfile>();
            AssetDatabase.CreateAsset(profile, VolumePath);

            var tonemap = AddOverride<Tonemapping>(profile);
            tonemap.mode.value = TonemappingMode.ACES;

            var bloom = AddOverride<Bloom>(profile);
            bloom.threshold.value = 0.9f;
            bloom.intensity.value = 1.3f;
            bloom.scatter.value = 0.7f;
            bloom.tint.value = new Color(1f, 0.85f, 0.7f);

            var color = AddOverride<ColorAdjustments>(profile);
            color.postExposure.value = 0.35f;
            color.contrast.value = 18f;
            color.saturation.value = 10f;

            var split = AddOverride<SplitToning>(profile);
            split.shadows.value = new Color(0.36f, 0.56f, 0.6f);
            split.highlights.value = new Color(0.66f, 0.52f, 0.36f);
            split.balance.value = -15f;

            var vignette = AddOverride<Vignette>(profile);
            vignette.intensity.value = 0.32f;
            vignette.smoothness.value = 0.45f;
            vignette.color.value = Color.black;

            EditorUtility.SetDirty(profile);
            AssetDatabase.SaveAssets();
            return profile;
        }

        static T AddOverride<T>(VolumeProfile profile) where T : VolumeComponent
        {
            T component = profile.Add<T>(overrides: true);
            component.name = typeof(T).Name;
            component.hideFlags = HideFlags.HideInInspector | HideFlags.HideInHierarchy;
            AssetDatabase.AddObjectToAsset(component, profile);
            return component;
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
