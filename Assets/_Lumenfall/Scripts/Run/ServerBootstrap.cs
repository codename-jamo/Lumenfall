using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Run
{
    /// <summary>
    /// Scene object that spawns the run's networked singletons (the Hearth Engine and the RunDirector)
    /// when the host starts. Spawning from prefabs avoids in-scene NetworkObject bookkeeping in the prototype.
    /// </summary>
    public class ServerBootstrap : MonoBehaviour
    {
        public GameObject hearthPrefab;
        public Transform hearthSpot;
        public GameObject runDirectorPrefab;

        NetworkManager m_Manager;

        void Start()
        {
            m_Manager = NetworkManager.Singleton;
            if (m_Manager != null)
            {
                m_Manager.OnServerStarted += OnServerStarted;
            }
        }

        void OnDestroy()
        {
            if (m_Manager != null)
            {
                m_Manager.OnServerStarted -= OnServerStarted;
            }
        }

        void OnServerStarted()
        {
            Vector3 position = hearthSpot != null ? hearthSpot.position : Vector3.zero;
            Quaternion rotation = hearthSpot != null ? hearthSpot.rotation : Quaternion.identity;
            Spawn(hearthPrefab, position, rotation);
            Spawn(runDirectorPrefab, Vector3.zero, Quaternion.identity);
        }

        static void Spawn(GameObject prefab, Vector3 position, Quaternion rotation)
        {
            if (prefab == null)
            {
                Debug.LogError("ServerBootstrap is missing a prefab reference. Re-run Lumenfall > Build Prototype Scene.");
                return;
            }
            Instantiate(prefab, position, rotation).GetComponent<NetworkObject>().Spawn(true);
        }
    }
}
