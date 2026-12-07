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
    // Default values for the data assets, applied only when an asset is first created.
    public static partial class PrototypeSceneBuilder
    {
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
    }
}
