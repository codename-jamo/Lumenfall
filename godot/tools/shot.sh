#!/bin/sh
# Usage: godot/tools/shot.sh <name> [user args...]   -> godot-shots/<name>.png (+ [Bench] line with --bench)
# Godot: $GODOT, else the winget install.
G="${GODOT:-$HOME/AppData/Local/Microsoft/WinGet/Packages/GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe/Godot_v4.8-stable_win64_console.exe}"
here="$(cd "$(dirname "$0")/.." && pwd)"
out="$here/../godot-shots"; mkdir -p "$out"
name="$1"; shift
"$G" --path "$here" -- --shot="$(cygpath -m "$out/$name.png" 2>/dev/null || echo "$out/$name.png")" "$@" 2>&1 | grep -E "Shot|Bench|ERROR|SCRIPT|error" 
