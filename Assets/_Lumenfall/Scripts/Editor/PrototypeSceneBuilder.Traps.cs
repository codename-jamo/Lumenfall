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
    // Trap prefabs (Gear Grinder, Steam Vent).
    public static partial class PrototypeSceneBuilder
    {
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
    }
}
