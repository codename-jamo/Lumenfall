using System;
using System.Reflection;
using System.Threading.Tasks;
using Unity.Netcode;
using Unity.Netcode.Transports.UTP;
using Unity.Services.Authentication;
using Unity.Services.Core;
using Unity.Services.Relay;
using Unity.Services.Relay.Models;
using UnityEngine;

namespace Lumenfall.Net
{
    /// <summary>
    /// Starting a game: online through Unity Relay with a short join code (no IP addresses, port forwarding
    /// or firewall rules; works across the internet), or directly by IP on a LAN. Relay only carries the
    /// traffic; the host stays authoritative exactly as with a direct connection.
    /// Needs the project linked to a Unity Cloud project (ProjectSettings cloudProjectId) with Relay enabled.
    /// </summary>
    public static class OnlineConnector
    {
        /// <summary>Other players a host accepts (4-player co-op).</summary>
        public const int MaxClients = 3;

        /// <summary>The current online session's code, shown to the host to share. Null when not hosting online.</summary>
        public static string JoinCode { get; private set; }

        /// <summary>What's happening, for the menu ("Signing in…", errors). Null when idle.</summary>
        public static string Status { get; private set; }

        public static bool Busy { get; private set; }

        /// <summary>Hosts through Relay and publishes a join code.</summary>
        public static async void HostOnline(NetworkManager manager)
        {
            if (!Begin("Contacting Unity Relay…")) return;
            try
            {
                await SignIn();
                Allocation allocation = await RelayService.Instance.CreateAllocationAsync(MaxClients);
                string code = await RelayService.Instance.GetJoinCodeAsync(allocation.AllocationId);
                Transport(manager).SetRelayServerData(allocation.ToRelayServerData("dtls"));
                if (!manager.StartHost())
                {
                    throw new InvalidOperationException("Netcode refused to start the host");
                }
                JoinCode = code;
                Debug.Log($"[Relay] Hosting online. Join code: {code}");
                Status = null;
            }
            catch (Exception e)
            {
                Fail("Couldn't host online", e);
            }
            finally
            {
                Busy = false;
            }
        }

        /// <summary>Joins an online game by its code.</summary>
        public static async void JoinOnline(NetworkManager manager, string code)
        {
            code = (code ?? "").Trim().ToUpperInvariant();
            if (code.Length == 0)
            {
                Status = "Type the host's join code first.";
                return;
            }
            if (!Begin($"Joining {code}…")) return;
            try
            {
                await SignIn();
                JoinAllocation allocation = await RelayService.Instance.JoinAllocationAsync(code);
                Transport(manager).SetRelayServerData(allocation.ToRelayServerData("dtls"));
                if (!manager.StartClient())
                {
                    throw new InvalidOperationException("Netcode refused to start the client");
                }
                Debug.Log($"[Relay] Joining online game {code}");
                Status = null;
            }
            catch (Exception e)
            {
                Fail($"Couldn't join {code} (check the code, or ask the host to host again)", e);
            }
            finally
            {
                Busy = false;
            }
        }

        /// <summary>Hosts directly (LAN / IP). Clears any Relay setup left from an earlier online game.</summary>
        public static void HostDirect(NetworkManager manager, ushort port)
        {
            UnityTransport transport = UseDirect(manager);
            transport.SetConnectionData("127.0.0.1", port, "0.0.0.0");
            manager.StartHost();
        }

        /// <summary>Joins directly by IP address.</summary>
        public static void JoinDirect(NetworkManager manager, string address, ushort port)
        {
            UnityTransport transport = UseDirect(manager);
            transport.SetConnectionData(address.Trim(), port);
            manager.StartClient();
        }

        /// <summary>Call when the session ends so the menu stops showing an old code.</summary>
        public static void Clear()
        {
            JoinCode = null;
            Status = null;
        }

        static bool Begin(string status)
        {
            if (Busy) return false;
            Busy = true;
            Status = status;
            JoinCode = null;
            return true;
        }

        static void Fail(string what, Exception e)
        {
            Status = $"{what}: {Describe(e)}";
            Debug.LogWarning($"[Relay] {what}: {e}");
        }

        static string Describe(Exception e)
        {
            string message = e.InnerException != null ? e.InnerException.Message : e.Message;
            return message.Length > 160 ? message.Substring(0, 160) + "…" : message;
        }

        /// <summary>
        /// Anonymous sign-in to Unity Gaming Services. "-profile name" on the command line gives a separate
        /// identity, so several copies of the game on one PC (testing) count as different players.
        /// </summary>
        static async Task SignIn()
        {
            if (UnityServices.State != ServicesInitializationState.Initialized)
            {
                var options = new InitializationOptions();
                string profile = CommandLineValue("-profile");
                if (!string.IsNullOrEmpty(profile))
                {
                    options.SetProfile(profile);
                }
                Status = "Signing in…";
                await UnityServices.InitializeAsync(options);
            }
            if (!AuthenticationService.Instance.IsSignedIn)
            {
                await AuthenticationService.Instance.SignInAnonymouslyAsync();
            }
        }

        static UnityTransport Transport(NetworkManager manager) => manager.GetComponent<UnityTransport>();

        /// <summary>
        /// UnityTransport.SetConnectionData doesn't switch the protocol back from Relay, so a direct game
        /// after an online one would still try Relay. Reset it (the setter is private).
        /// </summary>
        static UnityTransport UseDirect(NetworkManager manager)
        {
            UnityTransport transport = Transport(manager);
            FieldInfo field = typeof(UnityTransport).GetField("m_ProtocolType", BindingFlags.Instance | BindingFlags.NonPublic);
            field?.SetValue(transport, UnityTransport.ProtocolType.UnityTransport);
            JoinCode = null;
            return transport;
        }

        public static string CommandLineValue(string flag)
        {
            string[] args = Environment.GetCommandLineArgs();
            for (int i = 0; i + 1 < args.Length; i++)
            {
                if (args[i] == flag) return args[i + 1];
            }
            return null;
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics()
        {
            JoinCode = null;
            Status = null;
            Busy = false;
        }
    }
}
