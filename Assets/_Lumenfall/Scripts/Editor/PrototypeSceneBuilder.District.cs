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
    // The Drowned Docks district layout: ground, canal, bridges, warehouse blocks, sockets, sites, spawns, lamps.
    public static partial class PrototypeSceneBuilder
    {
        // District layout (metres). The Hearth plaza sits at the centre; four streets run out from it,
        // crossed by a ring street where the four beacon sites stand; a canal cuts across the north side.
        const float Half = 70f;            // district is 140 x 140 m
        const float StreetHalf = 5f;       // the four main streets are 10 m wide
        const float PlazaHalf = 14f;
        const float RingIn = 35f, RingOut = 45f;
        const float SiteDistance = 40f;    // sites sit where the main streets cross the ring street
        const float CanalMin = 22f, CanalMax = 28f; // canal runs east-west across z 22..28
        const float BridgeHalf = 3f;       // 6 m bridges: the canal's chokepoints
        static readonly float[] BridgeXs = { -SiteDistance, 0f, SiteDistance };

        static readonly string[] SiteNames = { "Canal Quay", "Warehouse Row", "Fish Market", "Chandlery" };

        /// <summary>
        /// The Hearth cart's road: out of the plaza along the east street to Warehouse Row, clockwise round
        /// the ring street (Fish Market, Chandlery), over the west canal bridge, and on to Canal Quay.
        /// Lanes keep clear of the street-centre sockets and the beacon sites. Returns the stop zone per point.
        /// </summary>
        static Vector3[] HearthRoadPoints(out int[] stopZones)
        {
            const float Lane = 2.5f, Ring = 37f;
            float bridgeX = -SiteDistance;
            var road = new (Vector3 point, int zone)[]
            {
                (Vector3.zero, 0),                                   // the plaza
                (new Vector3(PlazaHalf, 0f, -Lane), 0),
                (new Vector3(SiteDistance - 7f, 0f, -Lane), 2),      // Warehouse Row
                (new Vector3(Ring, 0f, -7f), 0),
                (new Vector3(Ring, 0f, -Ring), 0),
                (new Vector3(5f, 0f, -Ring), 3),                     // Fish Market
                (new Vector3(-Ring, 0f, -Ring), 0),
                (new Vector3(-Ring, 0f, -5f), 4),                    // Chandlery
                (new Vector3(-Ring, 0f, CanalMin - 4f), 0),
                (new Vector3(bridgeX, 0f, CanalMin - 1f), 0),        // over the canal bridge
                (new Vector3(bridgeX, 0f, CanalMax + 1f), 0),
                (new Vector3(-Ring, 0f, CanalMax + 4f), 0),
                (new Vector3(-Ring, 0f, Ring), 0),
                (new Vector3(-5f, 0f, Ring), 1),                     // Canal Quay
            };
            var points = new Vector3[road.Length];
            stopZones = new int[road.Length];
            for (int i = 0; i < road.Length; i++)
            {
                points[i] = road[i].point;
                stopZones[i] = road[i].zone;
            }
            return points;
        }

        static int s_WorldLayer;
        static int s_BuildingIndex;

        /// <summary>
        /// The Drowned Docks slice: a 140 m district with the Hearth plaza, four main streets, a ring street,
        /// four Murk Nest sites to claim, a canal with three bridges, and warehouse blocks that block light.
        /// </summary>
        static void BuildDistrict()
        {
            var level = new GameObject("District");
            Transform t = level.transform;
            s_WorldLayer = EnsureLayer(LightField.OccluderLayer, 8);
            s_BuildingIndex = 0;

            // Ground, with the canal cut out of the north side.
            Box("Cobbles_South", t, -Half, Half, -Half, CanalMin, -4f, 0f, s_Cobble, world: false);
            Box("Cobbles_North", t, -Half, Half, CanalMax, Half, -4f, 0f, s_Cobble, world: false);
            Box("CanalBed", t, -Half, Half, CanalMin, CanalMax, -4f, -3f, s_Soot, world: false);
            Primitive(PrimitiveType.Cube, "CanalWater", t, new Vector3(0f, -0.7f, (CanalMin + CanalMax) / 2f),
                new Vector3(Half * 2f, 0.05f, CanalMax - CanalMin), s_Water);

            // Invisible rails keep everyone out of the water except at the bridges.
            float start = -Half;
            foreach (float bx in BridgeXs)
            {
                Blocker(t, start, bx - BridgeHalf);
                start = bx + BridgeHalf;
                Bridge(t, bx);
            }
            Blocker(t, start, Half);

            // Warehouse blocks between the streets (positive quadrant, mirrored into all four).
            var blocks = new[]
            {
                new Rect(PlazaHalf, StreetHalf, RingIn - PlazaHalf, RingIn - StreetHalf),   // inner, beside the plaza
                new Rect(StreetHalf, PlazaHalf, PlazaHalf - StreetHalf, RingIn - PlazaHalf), // inner, above the plaza
                new Rect(RingOut, StreetHalf, Half - RingOut, RingIn - StreetHalf),          // outer, along the ring
                new Rect(StreetHalf, RingOut, RingIn - StreetHalf, Half - RingOut),
                new Rect(RingOut, RingOut, Half - RingOut, Half - RingOut),                  // outer corner
            };
            for (int sx = -1; sx <= 1; sx += 2)
            {
                for (int sz = -1; sz <= 1; sz += 2)
                {
                    foreach (Rect r in blocks)
                    {
                        float x0 = sx > 0 ? r.xMin : -r.xMax, x1 = sx > 0 ? r.xMax : -r.xMin;
                        float z0 = sz > 0 ? r.yMin : -r.yMax, z1 = sz > 0 ? r.yMax : -r.yMin;
                        Block(t, x0, x1, z0, z1);
                    }
                }
            }

            // Perimeter walls keep everyone in the district.
            Box("Wall_N", t, -Half - 1f, Half + 1f, Half, Half + 1f, 0f, 10f, s_Brick, world: true);
            Box("Wall_S", t, -Half - 1f, Half + 1f, -Half - 1f, -Half, 0f, 10f, s_Brick, world: true);
            Box("Wall_E", t, Half, Half + 1f, -Half, Half, 0f, 10f, s_Brick, world: true);
            Box("Wall_W", t, -Half - 1f, -Half, -Half, Half, 0f, 10f, s_Brick, world: true);

            int socketId = 0;
            Vector3[] directions = { Vector3.forward, Vector3.right, Vector3.back, Vector3.left };
            for (int i = 0; i < directions.Length; i++)
            {
                Vector3 dir = directions[i];
                Vector3 side = Vector3.Cross(Vector3.up, dir);
                Quaternion outward = Quaternion.LookRotation(dir);
                int zone = i + 1;
                var street = new GameObject(SiteNames[i] + " Street").transform;
                street.SetParent(t, false);

                // Hearth zone: one socket in the Hearth's light, one at its dim edge.
                Socket(street, ref socketId, 0, dir * 10f, outward);
                Socket(street, ref socketId, 0, dir * 18f, outward);

                // A gas lamp and crate cover halfway out.
                GasLamp(street, dir * 31f + side * 4.2f);
                Primitive(PrimitiveType.Cube, "Crates_A", street, dir * 33f - side * 3.4f + Vector3.up * 0.9f, new Vector3(2.4f, 1.8f, 2.2f), s_Crate, keepCollider: true)
                    .transform.rotation = outward;

                // The zone's beacon site where the street meets the ring.
                var spot = new GameObject("BeaconSite_" + SiteNames[i]);
                spot.transform.SetParent(street, false);
                spot.transform.SetPositionAndRotation(dir * SiteDistance, outward);
                var siteSpot = spot.AddComponent<BeaconSiteSpot>();
                siteSpot.zone = zone;
                siteSpot.displayName = SiteNames[i];

                // Its sockets: two out toward the edge, one each way along the ring.
                Socket(street, ref socketId, zone, dir * 50f, outward);
                Socket(street, ref socketId, zone, dir * 58f, outward);
                Socket(street, ref socketId, zone, dir * SiteDistance + side * 10f, Quaternion.LookRotation(side));
                Socket(street, ref socketId, zone, dir * SiteDistance - side * 10f, Quaternion.LookRotation(-side));

                // The Murk pours in at the district edge.
                Spawn(street, dir * (Half - 6f), -dir);
            }

            // The ring street's corners are unlit: the Murk gathers there too.
            for (int sx = -1; sx <= 1; sx += 2)
            {
                for (int sz = -1; sz <= 1; sz += 2)
                {
                    Spawn(t, new Vector3(sx * SiteDistance, 0f, sz * SiteDistance), new Vector3(-sx, 0f, -sz));
                }
            }

            // Lamps at the north end of the two ring bridges.
            GasLamp(t, new Vector3(-SiteDistance + 4.2f, 0f, CanalMax + 2f));
            GasLamp(t, new Vector3(SiteDistance - 4.2f, 0f, CanalMax + 2f));

            var surface = level.AddComponent<NavMeshSurface>();
            surface.collectObjects = CollectObjects.Children;
            surface.useGeometry = NavMeshCollectGeometry.PhysicsColliders;
            level.AddComponent<NavMeshRuntimeBaker>();
        }

        /// <summary>A warehouse block, split by the canal and broken into buildings of varied height.</summary>
        static void Block(Transform parent, float x0, float x1, float z0, float z1)
        {
            if (z0 < CanalMax && z1 > CanalMin)
            {
                if (z0 < CanalMin) Block(parent, x0, x1, z0, CanalMin);
                if (z1 > CanalMax) Block(parent, x0, x1, CanalMax, z1);
                return;
            }

            // Break long blocks into buildings 10-16 m long so the skyline varies.
            bool alongX = x1 - x0 >= z1 - z0;
            float length = alongX ? x1 - x0 : z1 - z0;
            int pieces = Mathf.Max(1, Mathf.RoundToInt(length / 13f));
            for (int p = 0; p < pieces; p++)
            {
                float a = p / (float)pieces, b = (p + 1) / (float)pieces;
                float px0 = alongX ? Mathf.Lerp(x0, x1, a) : x0, px1 = alongX ? Mathf.Lerp(x0, x1, b) : x1;
                float pz0 = alongX ? z0 : Mathf.Lerp(z0, z1, a), pz1 = alongX ? z1 : Mathf.Lerp(z0, z1, b);

                int n = s_BuildingIndex++;
                float height = 6f + (n * 7 % 5) * 2f; // 6-14 m, deterministic
                Material mat = n % 3 == 0 ? s_BrickDark : s_Brick;
                Box($"Warehouse_{n}", parent, px0, px1, pz0, pz1, 0f, height, mat, world: true);

                if (n % 3 == 1)
                {
                    // A chimney stack.
                    float cx = Mathf.Lerp(px0, px1, 0.7f), cz = Mathf.Lerp(pz0, pz1, 0.3f);
                    Box($"Chimney_{n}", parent, cx - 0.8f, cx + 0.8f, cz - 0.8f, cz + 0.8f, height, height + 4f, s_BrickDark, world: true);
                }
            }
        }

        /// <summary>An axis-aligned box from min/max corners, optionally on the light-blocking World layer.</summary>
        static GameObject Box(string name, Transform parent, float x0, float x1, float z0, float z1, float y0, float y1, Material material, bool world)
        {
            GameObject go = Primitive(PrimitiveType.Cube, name, parent,
                new Vector3((x0 + x1) / 2f, (y0 + y1) / 2f, (z0 + z1) / 2f),
                new Vector3(x1 - x0, y1 - y0, z1 - z0), material, keepCollider: true);
            if (world) go.layer = s_WorldLayer;
            return go;
        }

        static void Blocker(Transform parent, float x0, float x1)
        {
            if (x1 - x0 < 0.01f) return;
            var go = new GameObject("CanalRail");
            go.transform.SetParent(parent, false);
            var box = go.AddComponent<BoxCollider>();
            box.center = new Vector3((x0 + x1) / 2f, 1.5f, (CanalMin + CanalMax) / 2f);
            box.size = new Vector3(x1 - x0, 3f, CanalMax - CanalMin);
        }

        static void Bridge(Transform parent, float x)
        {
            var bridge = new GameObject("Bridge").transform;
            bridge.SetParent(parent, false);
            Box("Deck", bridge, x - BridgeHalf, x + BridgeHalf, CanalMin - 0.5f, CanalMax + 0.5f, -0.3f, 0f, s_Crate, world: false);
            Box("Rail_L", bridge, x - BridgeHalf, x - BridgeHalf + 0.2f, CanalMin - 0.5f, CanalMax + 0.5f, 0f, 1f, s_Iron, world: false);
            Box("Rail_R", bridge, x + BridgeHalf - 0.2f, x + BridgeHalf, CanalMin - 0.5f, CanalMax + 0.5f, 0f, 1f, s_Iron, world: false);
        }

        static void Socket(Transform parent, ref int id, int zone, Vector3 position, Quaternion rotation)
        {
            var go = new GameObject($"Socket_{id}_Zone{zone}");
            go.transform.SetParent(parent, false);
            go.transform.SetPositionAndRotation(position, rotation);
            var socket = go.AddComponent<TrapSocket>();
            socket.id = id++;
            socket.zone = zone;
            socket.pad = Primitive(PrimitiveType.Cylinder, "Pad", go.transform, new Vector3(0f, 0.02f, 0f), new Vector3(1.6f, 0.01f, 1.6f), s_GlowAmber).GetComponent<Renderer>();
        }

        static void Spawn(Transform parent, Vector3 position, Vector3 facing)
        {
            var spawn = new GameObject("MurkSpawn");
            spawn.transform.SetParent(parent, false);
            spawn.transform.SetPositionAndRotation(position, Quaternion.LookRotation(facing));
            spawn.AddComponent<EnemySpawnPoint>();
        }

        /// <summary>Names a user layer in the Tag Manager if it isn't already, and returns its index.</summary>
        static int EnsureLayer(string name, int preferredIndex)
        {
            int existing = LayerMask.NameToLayer(name);
            if (existing >= 0) return existing;
            var tagManager = new SerializedObject(AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/TagManager.asset")[0]);
            SerializedProperty layers = tagManager.FindProperty("layers");
            for (int i = preferredIndex; i < 32; i++)
            {
                SerializedProperty slot = layers.GetArrayElementAtIndex(i);
                if (string.IsNullOrEmpty(slot.stringValue))
                {
                    slot.stringValue = name;
                    tagManager.ApplyModifiedPropertiesWithoutUndo();
                    return i;
                }
            }
            Debug.LogError($"No free layer for '{name}': light will pass through walls.");
            return 0;
        }

        static void GasLamp(Transform parent, Vector3 position)
        {
            var lamp = new GameObject("GasLamp").transform;
            lamp.SetParent(parent, false);
            lamp.position = new Vector3(position.x, 0f, position.z);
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
    }
}
