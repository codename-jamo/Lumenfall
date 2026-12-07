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
    // Beacon prefabs: the Hearth Engine and the claimable beacon site.
    public static partial class PrototypeSceneBuilder
    {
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

        /// <summary>
        /// A zone's beacon site: starts as a Murk Nest, then a foundation, then a lit arc beacon (or a dark,
        /// fallen pylon). One collider and Health serve every stage; BeaconSite toggles the visuals.
        /// </summary>
        static GameObject BuildSite()
        {
            var root = new GameObject("BeaconSite");
            root.AddComponent<NetworkObject>();

            var collider = root.AddComponent<CapsuleCollider>();
            collider.radius = 1.3f;
            collider.height = 4f;
            collider.center = new Vector3(0f, 2f, 0f);

            // Spawned after the NavMesh bake, so it carves its own hole for enemies to path around.
            var obstacle = root.AddComponent<NavMeshObstacle>();
            obstacle.shape = NavMeshObstacleShape.Capsule;
            obstacle.radius = 1.3f;
            obstacle.height = 4f;
            obstacle.center = new Vector3(0f, 2f, 0f);
            obstacle.carving = true;

            root.AddComponent<Health>();
            var beacon = root.AddComponent<Beacon>();
            var site = root.AddComponent<BeaconSite>();

            var visual = new GameObject("Visual").transform;
            visual.SetParent(root.transform, false);

            // Murk Nest: fused soot and scrap around a glowing teal heart.
            var nest = new GameObject("Nest").transform;
            nest.SetParent(visual, false);
            for (int i = 0; i < 7; i++)
            {
                float a = i / 7f * Mathf.PI * 2f;
                var lump = Primitive(PrimitiveType.Sphere, "Lump" + i, nest, new Vector3(Mathf.Cos(a) * 0.9f, 0.6f + (i % 3) * 0.35f, Mathf.Sin(a) * 0.9f),
                    new Vector3(1.4f, 1.1f + (i % 2) * 0.5f, 1.3f), s_Soot);
                lump.transform.localRotation = Quaternion.Euler(i * 23f, i * 51f, 0f);
                var spike = Primitive(PrimitiveType.Cube, "Spike" + i, nest, new Vector3(Mathf.Cos(a) * 1.2f, 1.6f, Mathf.Sin(a) * 1.2f),
                    new Vector3(0.18f, 1.8f + (i % 3) * 0.5f, 0.18f), s_Iron);
                spike.transform.localRotation = Quaternion.Euler(Mathf.Sin(a) * 35f, 0f, -Mathf.Cos(a) * 35f);
            }
            Primitive(PrimitiveType.Sphere, "Heart", nest, new Vector3(0f, 1.6f, 0f), Vector3.one * 1.1f, s_GlowTeal);
            var nestGlow = new GameObject("HeartGlow").AddComponent<UnityEngine.Light>();
            nestGlow.transform.SetParent(nest, false);
            nestGlow.transform.localPosition = new Vector3(0f, 1.8f, 0f);
            nestGlow.type = LightType.Point;
            nestGlow.color = new Color(0.3f, 0.95f, 0.85f);
            nestGlow.range = 9f;
            nestGlow.intensity = 4f;
            nestGlow.shadows = LightShadows.None;

            // Foundation: where a beacon can be raised (cleared or fallen site).
            var foundation = new GameObject("Foundation").transform;
            foundation.SetParent(visual, false);
            Primitive(PrimitiveType.Cylinder, "Plinth", foundation, new Vector3(0f, 0.08f, 0f), new Vector3(2.6f, 0.08f, 2.6f), s_Iron);
            Primitive(PrimitiveType.Cylinder, "Mark", foundation, new Vector3(0f, 0.17f, 0f), new Vector3(0.7f, 0.01f, 0.7f), s_GlowAmber);
            for (int i = 0; i < 4; i++)
            {
                float a = (45f + 90f * i) * Mathf.Deg2Rad;
                Primitive(PrimitiveType.Cylinder, "Bolt" + i, foundation, new Vector3(Mathf.Cos(a) * 1f, 0.22f, Mathf.Sin(a) * 1f), new Vector3(0.18f, 0.08f, 0.18f), s_Brass);
            }

            // Pylon: the arc beacon's iron mast (stays, dark, if the beacon falls).
            var pylon = new GameObject("Pylon").transform;
            pylon.SetParent(visual, false);
            Primitive(PrimitiveType.Cylinder, "Base", pylon, new Vector3(0f, 0.15f, 0f), new Vector3(2.4f, 0.15f, 2.4f), s_Iron);
            Primitive(PrimitiveType.Cylinder, "Mast", pylon, new Vector3(0f, 2.1f, 0f), new Vector3(0.8f, 2f, 0.8f), s_Iron);
            Primitive(PrimitiveType.Cylinder, "BandLow", pylon, new Vector3(0f, 1.2f, 0f), new Vector3(0.95f, 0.08f, 0.95f), s_Brass);
            Primitive(PrimitiveType.Cylinder, "BandHigh", pylon, new Vector3(0f, 3.4f, 0f), new Vector3(0.95f, 0.08f, 0.95f), s_Brass);
            Primitive(PrimitiveType.Cylinder, "LampCage", pylon, new Vector3(0f, 4.15f, 0f), new Vector3(1.1f, 0.05f, 1.1f), s_Brass);

            // Lamp: lit only while the beacon stands.
            var lamp = new GameObject("Lamp").transform;
            lamp.SetParent(visual, false);
            Primitive(PrimitiveType.Sphere, "ArcLamp", lamp, new Vector3(0f, 4.6f, 0f), Vector3.one * 0.9f, s_GlowAmber);

            var lightGo = new GameObject("ArcLight");
            lightGo.transform.SetParent(root.transform, false);
            lightGo.transform.localPosition = new Vector3(0f, 4.6f, 0f);
            var unityLight = lightGo.AddComponent<UnityEngine.Light>();
            unityLight.type = LightType.Point;
            unityLight.range = 15f; // Fades out right at the Dim edge (14 m).
            unityLight.intensity = 12f;
            unityLight.color = Amber;
            unityLight.shadows = LightShadows.Soft;
            var source = lightGo.AddComponent<LightSource>();
            source.shape = LightShape.Point;
            source.bandRadii = new[] { 3f, 10f, 14f };
            source.bandLevels = new[] { LightLevel.Blazing, LightLevel.Lit, LightLevel.Dim };
            source.isBeacon = true;
            source.visual = unityLight;
            lightGo.AddComponent<LightBoundary>();

            beacon.isHearth = false;
            beacon.lightSource = source;
            site.nestVisual = nest.gameObject;
            site.foundationVisual = foundation.gameObject;
            site.pylonVisual = pylon.gameObject;
            site.lampVisual = lamp.gameObject;

            var feedback = root.AddComponent<HitFeedback>();
            feedback.visual = visual;
            feedback.flashColor = new Color(1f, 0.3f, 0.1f);
            feedback.numberColor = new Color(1f, 0.6f, 0.4f);
            feedback.numberHeight = 4.5f;
            feedback.flashThreshold = 6f;
            return root;
        }
    }
}
