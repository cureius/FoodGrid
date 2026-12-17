#!/bin/sh
# Builds the agent into ./foodgrid-printer-agent (needs Xcode command line tools: xcode-select --install)
set -e
cd "$(dirname "$0")"
swiftc -O -o foodgrid-printer-agent main.swift -framework IOBluetooth
echo "built: $(pwd)/foodgrid-printer-agent"
