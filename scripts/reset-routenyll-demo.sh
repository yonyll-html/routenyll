#!/usr/bin/env bash
set -Eeuo pipefail

# Routenyll demo reset
# DEVELOPMENT SKELETON — intentionally cannot reset anything.

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "Routenyll demo reset workflow"
echo "Project: $PROJECT_ROOT"
echo
echo "SAFETY: Reset execution is disabled during development."
echo "No containers, volumes, certificates, or ledger data were changed."

exit 1
