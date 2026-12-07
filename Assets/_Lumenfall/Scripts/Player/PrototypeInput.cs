using UnityEngine;
using UnityEngine.InputSystem;

namespace Lumenfall.Player
{
    /// <summary>
    /// Prototype input read straight from devices (Input System package). Replace with an
    /// InputActionAsset and rebinding once controls settle.
    /// Gameplay input only counts while the cursor is locked (Esc unlocks it, click relocks).
    /// </summary>
    public static class PrototypeInput
    {
        public const float MouseSensitivity = 0.08f;

        public static bool GameplayEnabled => Cursor.lockState == CursorLockMode.Locked;

        public static Vector2 Move
        {
            get
            {
                Keyboard k = Keyboard.current;
                if (k == null || !GameplayEnabled)
                {
                    return Vector2.zero;
                }
                float x = (k.dKey.isPressed ? 1f : 0f) - (k.aKey.isPressed ? 1f : 0f);
                float y = (k.wKey.isPressed ? 1f : 0f) - (k.sKey.isPressed ? 1f : 0f);
                return Vector2.ClampMagnitude(new Vector2(x, y), 1f);
            }
        }

        public static Vector2 Look
        {
            get
            {
                Mouse m = Mouse.current;
                return m == null || !GameplayEnabled ? Vector2.zero : m.delta.ReadValue() * MouseSensitivity;
            }
        }

        public static bool Sprint => Key(k => k.leftShiftKey.isPressed);
        public static bool JumpPressed => Key(k => k.spaceKey.wasPressedThisFrame);
        public static bool Build1Pressed => Key(k => k.digit1Key.wasPressedThisFrame);
        public static bool Build2Pressed => Key(k => k.digit2Key.wasPressedThisFrame);
        public static bool VentPressed => Key(k => k.fKey.wasPressedThisFrame);
        public static bool InteractPressed => Key(k => k.eKey.wasPressedThisFrame);

        public static bool Fire => GameplayEnabled && Mouse.current != null && Mouse.current.leftButton.isPressed;
        public static bool Beam => GameplayEnabled && Mouse.current != null && Mouse.current.rightButton.isPressed;

        static bool Key(System.Func<Keyboard, bool> read)
        {
            Keyboard k = Keyboard.current;
            return k != null && GameplayEnabled && read(k);
        }

        /// <summary>Q: swap to the other weapon.</summary>
        public static bool SwapWeaponPressed => Key(k => k.qKey.wasPressedThisFrame);

        /// <summary>Mouse wheel this frame: +1 up, -1 down, 0 none.</summary>
        public static int WeaponScroll
        {
            get
            {
                Mouse m = Mouse.current;
                float y = m == null || !GameplayEnabled ? 0f : m.scroll.ReadValue().y;
                return y > 0.01f ? 1 : y < -0.01f ? -1 : 0;
            }
        }

        /// <summary>
        /// Card 1, 2 or 3 pressed this frame (0 if none) for the Dawn upgrade draft. Works with the mouse
        /// freed too, so you can pick by key or Esc and click.
        /// </summary>
        public static int DraftKeyPressed
        {
            get
            {
                Keyboard k = Keyboard.current;
                if (k == null) return 0;
                if (k.digit1Key.wasPressedThisFrame || k.numpad1Key.wasPressedThisFrame) return 1;
                if (k.digit2Key.wasPressedThisFrame || k.numpad2Key.wasPressedThisFrame) return 2;
                if (k.digit3Key.wasPressedThisFrame || k.numpad3Key.wasPressedThisFrame) return 3;
                return 0;
            }
        }
    }
}
