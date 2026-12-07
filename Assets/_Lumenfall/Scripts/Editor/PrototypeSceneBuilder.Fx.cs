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
    // Effect materials and the post-processing profile.
    public static partial class PrototypeSceneBuilder
    {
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
    }
}
