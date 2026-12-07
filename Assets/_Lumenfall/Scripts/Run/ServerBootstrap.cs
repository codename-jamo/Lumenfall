using Lumenfall.Beacons;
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

        [Tooltip("Spawned at every BeaconSiteSpot in the scene.")]
        public GameObject beaconSitePrefab;

        NetworkManager m_Manager;
        bool m_Spawned;

        void Start()
        {
            m_Manager = NetworkManager.Singleton;
            if (m_Manager == null)
            {
                return;
            }
            m_Manager.OnServerStarted += OnServerStarted;
            m_Manager.OnServerStopped += OnServerStopped;
            // Start order between scene objects isn't guaranteed: if something (the HUD's -host flag)
            // already started the server before this subscribed, spawn now instead of missing the event.
            if (m_Manager.IsServer)
            {
                OnServerStarted();
            }
        }

        void OnDestroy()
        {
            if (m_Manager != null)
            {
                m_Manager.OnServerStarted -= OnServerStarted;
                m_Manager.OnServerStopped -= OnServerStopped;
            }
        }

        void OnServerStopped(bool wasHost)
        {
            m_Spawned = false; // Host again after Disconnect spawns a fresh Hearth, sites and director.
        }

        void OnServerStarted()
        {
            if (m_Spawned)
            {
                return;
            }
            m_Spawned = true;
            Vector3 position = hearthSpot != null ? hearthSpot.position : Vector3.zero;
            Quaternion rotation = hearthSpot != null ? hearthSpot.rotation : Quaternion.identity;
            Spawn(hearthPrefab, position, rotation);

            foreach (BeaconSiteSpot spot in BeaconSiteSpot.All)
            {
                GameObject site = Instantiate(beaconSitePrefab, spot.transform.position, spot.transform.rotation);
                site.GetComponent<BeaconSite>().AssignZone(spot.zone);
                site.GetComponent<NetworkObject>().Spawn(true);
            }

            Spawn(runDirectorPrefab, Vector3.zero, Quaternion.identity);
        }

        static void Spawn(GameObject prefab, Vector3 position, Quaternion rotation)
        {
            Instantiate(prefab, position, rotation).GetComponent<NetworkObject>().Spawn(true);
        }

        void Awake()
        {
            if (hearthPrefab == null || runDirectorPrefab == null || beaconSitePrefab == null)
            {
                Debug.LogError("ServerBootstrap is missing a prefab reference. Re-run Lumenfall > Build Prototype Scene.");
            }
        }
    }
}
