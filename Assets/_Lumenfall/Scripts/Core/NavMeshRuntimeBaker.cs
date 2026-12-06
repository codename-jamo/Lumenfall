using Unity.AI.Navigation;
using UnityEngine;

namespace Lumenfall
{
    /// <summary>
    /// Bakes the NavMeshSurface on load. The graybox map is small, so a runtime bake is quick and keeps
    /// the scene builder free of baked-asset bookkeeping. Swap for an editor-baked NavMesh in production.
    /// </summary>
    [DefaultExecutionOrder(-1000)]
    [RequireComponent(typeof(NavMeshSurface))]
    public class NavMeshRuntimeBaker : MonoBehaviour
    {
        void Awake()
        {
            GetComponent<NavMeshSurface>().BuildNavMesh();
        }
    }
}
