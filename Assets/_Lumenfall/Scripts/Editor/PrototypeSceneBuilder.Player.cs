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
    // The Lamplighter player prefab: body, camera rig, lantern, Steam Repeater.
    public static partial class PrototypeSceneBuilder
    {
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
            // Low left of centre: further out it sits on the HUD bars, closer in its bloom swamps the view.
            lanternRoot.localPosition = new Vector3(-0.25f, -0.4f, 0.6f);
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
            // Both guns hang off one mount, so recoil kicks whichever is shown; PlayerWeapon shows only the active one.
            var gunMount = new GameObject("WeaponMount").transform;
            gunMount.SetParent(pivot, false);
            gunMount.localPosition = new Vector3(0.3f, -0.25f, 0.45f);
            var gun = Primitive(PrimitiveType.Cube, "SteamRepeater", gunMount, Vector3.zero, new Vector3(0.08f, 0.1f, 0.6f), s_Iron);
            Primitive(PrimitiveType.Cube, "BrassBand", gun.transform, new Vector3(0f, 0f, 0.25f), new Vector3(1.15f, 1.15f, 0.08f), s_Brass);
            var muzzle = new GameObject("Muzzle").transform;
            muzzle.SetParent(gun.transform, false);
            muzzle.localPosition = new Vector3(0f, 0f, 0.55f);
            GameObject scattergun = BuildScattergunModel(gunMount, out Transform scatterMuzzle);
            scattergun.SetActive(false);

            viewKick.gun = gunMount;

            avatar.cameraPivot = pivot;
            avatar.playerCamera = cam;
            avatar.audioListener = listener;
            avatar.viewKick = viewKick;
            avatar.hideForOwner = new[] { body.GetComponent<Renderer>() };
            lantern.glow = glow;
            lantern.beam = beam;
            weapon.weapons = LoadWeapons();
            weapon.models = new[] { gun, scattergun };
            weapon.muzzles = new[] { muzzle, scatterMuzzle };
            builder.trapOptions = new[] { grinder, vent };
            AddUpgrades(root);
            return root;
        }

        // Rivet Scattergun: short and squat next to the Repeater's long rifle. A boxy iron breech, a fat
        // stubby barrel with a flared brass mouth, and rings of brass rivets so it reads at a glance.
        static GameObject BuildScattergunModel(Transform mount, out Transform muzzle)
        {
            var root = new GameObject("RivetScattergun").transform;
            root.SetParent(mount, false);
            // Scaled down and pushed out a little so the wide barrel doesn't swallow the corner of the screen.
            root.localPosition = new Vector3(0.01f, 0f, 0.04f);
            root.localScale = Vector3.one * 0.7f;

            Primitive(PrimitiveType.Cube, "Breech", root, new Vector3(0f, 0f, -0.04f), new Vector3(0.15f, 0.13f, 0.22f), s_Iron);
            var grip = Primitive(PrimitiveType.Cube, "Grip", root, new Vector3(0f, -0.1f, -0.1f), new Vector3(0.07f, 0.14f, 0.08f), s_Crate);
            grip.transform.localRotation = Quaternion.Euler(-18f, 0f, 0f);
            // Cylinders are 2 units tall along Y; lay them along Z.
            var barrel = Primitive(PrimitiveType.Cylinder, "Barrel", root, new Vector3(0f, 0.01f, 0.17f), new Vector3(0.17f, 0.12f, 0.17f), s_Iron);
            barrel.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            var bell = Primitive(PrimitiveType.Cylinder, "BrassMouth", root, new Vector3(0f, 0.01f, 0.3f), new Vector3(0.21f, 0.02f, 0.21f), s_Brass);
            bell.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            var band = Primitive(PrimitiveType.Cylinder, "BrassBand", root, new Vector3(0f, 0.01f, 0.07f), new Vector3(0.185f, 0.012f, 0.185f), s_Brass);
            band.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            for (int ring = 0; ring < 2; ring++)
            {
                for (int i = 0; i < 6; i++)
                {
                    float a = (30f + 60f * i + ring * 30f) * Mathf.Deg2Rad;
                    var p = new Vector3(Mathf.Cos(a) * 0.088f, 0.01f + Mathf.Sin(a) * 0.088f, 0.13f + ring * 0.1f);
                    Primitive(PrimitiveType.Sphere, $"Rivet{ring}_{i}", root, p, Vector3.one * 0.026f, s_Brass);
                }
            }

            muzzle = new GameObject("Muzzle").transform;
            muzzle.SetParent(root, false);
            muzzle.localPosition = new Vector3(0f, 0.01f, 0.33f);
            return root.gameObject;
        }
    }
}
