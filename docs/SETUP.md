# Development setup

Lumenfall is built in **Unity 6 (URP)** with **Netcode for GameObjects** for online co-op. The Unity project lives at the root of this repo (`Assets/`, `Packages/`, `ProjectSettings/`).

## 1. Install the tools (once per computer)

1. **Git** and **Git LFS**: https://git-scm.com and https://git-lfs.com. Then run `git lfs install` once.
2. **Unity Hub**: https://unity.com/download. In Unity Hub, under *Installs*, add the latest **Unity 6 LTS** version (Hub marks it *LTS*). Add the *Windows Build Support* module if it isn't already included.
3. **uv** (Python runner for the Unity MCP): https://docs.astral.sh/uv/
4. **Claude desktop app**, which provides Claude Code and Remote Control: https://claude.ai/download

## 2. Create the Unity project inside this repo

Unity Hub only creates projects in a new, empty folder, so create the project first and then connect it to this repo.

1. Unity Hub → *New project* → template **Universal 3D** (URP) → name `Lumenfall` → pick a location such as `C:\Dev` → *Create project*.
2. When Unity opens, install the packages the code needs, **before** pulling the code (otherwise Unity shows compile errors until they're in). *Window → Package Manager → Unity Registry*, install any that aren't already there:
   - **Netcode for GameObjects** (`com.unity.netcode.gameobjects`, 2.x)
   - **AI Navigation** (`com.unity.ai.navigation`)
   - **Input System** (`com.unity.inputsystem`). If Unity asks to enable the new input backend and restart, say yes.
   - Optional, for testing co-op on one PC: **Multiplayer Play Mode** (`com.unity.multiplayer.playmode`).
3. Close Unity.
4. In a terminal, in the new project folder (e.g. `C:\Dev\Lumenfall`):

   ```bash
   git init -b main
   git remote add origin https://github.com/codename-jamo/lumenfall.git
   git pull origin main
   git add -A
   git commit -m "Create Unity 6 URP project"
   git push -u origin main
   ```

   The repo already contains `.gitignore` and `.gitattributes`, so `Library/` and other generated folders stay out of git, and art/audio go through LFS.

## 3. Install the Unity MCP (lets Claude drive the editor)

We use the free, MIT-licensed **MCP for Unity** (https://github.com/CoplayDev/unity-mcp).

1. Open the project in Unity.
2. *Window → Package Manager → + → Add package from git URL…* and paste:
   `https://github.com/CoplayDev/unity-mcp.git?path=/MCPForUnity#main`
3. *Window → MCP for Unity → Configure All Detected Clients*.
4. Full docs, if anything differs: https://coplaydev.github.io/unity-mcp/

Unity's official MCP server (part of the Unity AI package, needs a Unity subscription) is an alternative if we outgrow this one.

## 4. Connect your computer to Claude

1. In the Claude desktop app: *Settings → Claude Code → Remote Control*, and add the `Lumenfall` project folder.
2. Keep the desktop app and the Unity editor open while working with Claude; the MCP tools only exist while the editor is running.

## Project conventions

See `CLAUDE.md` for code layout and rules.
