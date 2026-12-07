using UnityEngine;

namespace Lumenfall
{
    /// <summary>
    /// Scene-held references to the materials graybox effects use. Holding them here (instead of
    /// Shader.Find at runtime) keeps the shaders and their variants in player builds.
    /// </summary>
    public class FxAssets : MonoBehaviour
    {
        public static FxAssets Instance { get; private set; }

        [Tooltip("Additive, HDR-bright: sparks, tracers, flashes, light rings.")]
        public Material additive;

        [Tooltip("Alpha-blended soft particles: soot and steam.")]
        public Material smoke;

        void OnEnable()
        {
            Instance = this;
        }

        void OnDisable()
        {
            if (Instance == this)
            {
                Instance = null;
            }
        }
    }
}
