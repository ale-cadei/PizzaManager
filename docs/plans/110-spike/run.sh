#!/bin/bash
cd "$(dirname "$0")"; S=$PWD; mkdir -p out work; rm -f server.log port
export SPIKE_TOKEN=$(head -c 24 /dev/urandom | base64 | tr -dc A-Za-z0-9)
unset AISESS_SIGNAL_FILE CLAUDECODE CLAUDE_CODE_ENTRYPOINT CLAUDE_CODE_SESSION_ID
node server.js & SRV=$!; sleep 1; P=$(cat port); cd work
ask(){ echo "Call the wait_session tool of the pizza MCP server once with seconds=$1, then reply with only the text it returned, or with the exact error."; }
C(){ # nome secondi
  local cfg='{"mcpServers":{"pizza":{"type":"http","url":"http://127.0.0.1:'$P/$1'","headers":{"Authorization":"Bearer ${SPIKE_TOKEN}"}}}}'
  timeout 500 claude -p "$(ask $2)" --model haiku --no-session-persistence --allowedTools mcp__pizza__wait_session --mcp-config "$cfg" --output-format stream-json --verbose > $S/out/$1.txt 2>&1 </dev/null; echo "exit $?" >> $S/out/$1.txt; }
X(){ local n=$1 s=$2; shift 2
  timeout 500 codex exec --ephemeral --skip-git-repo-check -s read-only --json -c "mcp_servers.pizza.url=\"http://127.0.0.1:$P/$n\"" -c 'mcp_servers.pizza.bearer_token_env_var="SPIKE_TOKEN"' "$@" "$(ask $s)" > $S/out/$n.txt 2>&1 </dev/null; echo "exit $?" >> $S/out/$n.txt; }
C claude75 75 & A=$!; C claude330 330 & B=$!
X codex75 75 & D=$!
X codex330 330 -c mcp_servers.pizza.tool_timeout_sec=600 -c 'mcp_servers.pizza.default_tools_approval_mode="approve"' & E=$!
wait $A $B $D $E; kill $SRV
