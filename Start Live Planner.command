#!/bin/zsh
cd "${0:A:h}"
if ! command -v node >/dev/null 2>&1; then
  echo 'Node.js is needed. Install the LTS version from https://nodejs.org/ and try again.'
  read 'reply?Press Enter to close.'
  exit 1
fi
node bridge.mjs
