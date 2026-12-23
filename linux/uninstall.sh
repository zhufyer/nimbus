#!/usr/bin/env bash
rm -f "$HOME/.local/bin/nimbus" "$HOME/.local/share/applications/nimbus.desktop" "$HOME/.local/share/icons/hicolor/256x256/apps/nimbus.png" "$HOME/.config/autostart/nimbus.desktop"
echo "Nimbus removed. Your profiles are in ~/.config/Nimbus (delete it to remove them too)."
