#!/bin/sh
# Runs a command with the local JDK 21 when it's there (the Firestore emulator needs Java 21+).
if [ -d "$HOME/.local/jdk-21/Contents/Home" ]; then
  export JAVA_HOME="$HOME/.local/jdk-21/Contents/Home"
  export PATH="$JAVA_HOME/bin:$PATH"
fi
exec npx "$@"
