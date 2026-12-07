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
    // Murk enemy prefabs (Soot Wisp, Murk Husk).
    public static partial class PrototypeSceneBuilder
    {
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
    }
}
