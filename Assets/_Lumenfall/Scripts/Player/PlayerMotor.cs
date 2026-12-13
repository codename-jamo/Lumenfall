using Lumenfall.Beacons;
using Unity.Netcode;
using UnityEngine;

namespace Lumenfall.Player
{
    /// <summary>
    /// Owner-side first-person movement and mouse look. Runs only on the owning client; the
    /// owner-authoritative NetworkTransform replicates the result.
    /// </summary>
    [RequireComponent(typeof(PlayerAvatar))]
    public class PlayerMotor : NetworkBehaviour
    {
        public float walkSpeed = 5.5f;
        public float sprintSpeed = 8.5f;
        public float acceleration = 60f;
        public float jumpHeight = 1.2f;
        public float gravity = -22f;
        public float maxPitch = 85f;

        PlayerAvatar m_Avatar;
        Vector3 m_Velocity;
        float m_Pitch;
        bool m_OnSeat;

        void Awake()
        {
            m_Avatar = GetComponent<PlayerAvatar>();
        }

        void Update()
        {
            if (!IsSpawned || !IsOwner)
            {
                return;
            }

            float dt = Time.deltaTime;
            CharacterController controller = m_Avatar.Controller;
            bool alive = m_Avatar.IsAlive;

            // Look.
            Vector2 look = alive ? PrototypeInput.Look : Vector2.zero;
            transform.Rotate(0f, look.x, 0f, Space.Self);
            m_Pitch = Mathf.Clamp(m_Pitch - look.y, -maxPitch, maxPitch);
            m_Avatar.cameraPivot.localRotation = Quaternion.Euler(m_Pitch, 0f, 0f);
            m_Avatar.SetPitch(m_Pitch);

            // On the Hearth cart's box seat the wagon carries you (see LateUpdate); you only look and shoot.
            HearthCart cart = HearthCart.Instance;
            bool driving = cart != null && cart.IsDriver(OwnerClientId);
            if (driving)
            {
                m_OnSeat = true;
                if (controller.enabled) controller.enabled = false; // also after a teleport re-enabled it
                m_Velocity = Vector3.zero;
                return;
            }
            if (m_OnSeat)
            {
                // Jump down beside the wagon.
                m_OnSeat = false;
                transform.position = cart != null ? cart.DismountPosition : transform.position;
                controller.enabled = true;
            }

            // Move.
            Vector2 input = alive ? PrototypeInput.Move : Vector2.zero;
            float speed = PrototypeInput.Sprint && input.y > 0f ? sprintSpeed : walkSpeed;
            Vector3 wish = (transform.right * input.x + transform.forward * input.y) * speed;
            Vector3 horizontal = Vector3.MoveTowards(new Vector3(m_Velocity.x, 0f, m_Velocity.z), wish, acceleration * dt);
            m_Velocity.x = horizontal.x;
            m_Velocity.z = horizontal.z;

            if (controller.isGrounded)
            {
                if (m_Velocity.y < 0f)
                {
                    m_Velocity.y = -2f;
                }
                if (alive && PrototypeInput.JumpPressed)
                {
                    m_Velocity.y = Mathf.Sqrt(2f * jumpHeight * -gravity);
                }
            }
            m_Velocity.y += gravity * dt;

            if (controller.enabled)
            {
                controller.Move(m_Velocity * dt);
            }
        }

        void LateUpdate()
        {
            // After the cart has moved this frame, so the driver sits still on the seat.
            if (m_OnSeat && IsOwner && HearthCart.Instance != null)
            {
                transform.position = HearthCart.Instance.SeatPosition;
            }
        }
    }
}
