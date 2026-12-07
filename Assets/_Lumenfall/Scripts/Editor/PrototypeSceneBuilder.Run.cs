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
    // The RunDirector prefab.
    public static partial class PrototypeSceneBuilder
    {
        static GameObject BuildDirector(EnemyDefinition wisp, EnemyDefinition husk)
        {
            var root = new GameObject("RunDirector");
            root.AddComponent<NetworkObject>();
            var director = root.AddComponent<RunDirector>();
            director.wisp = wisp;
            director.husk = husk;
            return root;
        }
    }
}
