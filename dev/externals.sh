#!/usr/bin/env bash
# The external services of the local dev stack: graph-node, ipfs and postgres,
# defined in dev/docker-compose-subgraph.yml and run through dev/compose.sh.
#
#   dev/externals.sh up     wipe, start and stay in the foreground; whatever
#                           ends it (Ctrl-C, the pane closing, `pnpm stop`,
#                           compose exiting) brings the containers down again
#   dev/externals.sh down   stop and remove the containers and their volumes
#   dev/externals.sh project print the compose project's name
#
# `pnpm externals` runs `up` through the subgraph package's ldenv, which sets
# the ports of dev/ports.env (and localup's, from .localup/env) in the process
# environment, where compose reads them first; `--env-file dev/ports.env` gives
# the same defaults when it runs without ldenv (`down`, from `pnpm stop`).
#
# Why `up` cleans up after itself: graph-node polls the node (PORT_NODE)
# forever. A container left behind keeps polling whatever chain is there next,
# often another project's node, and keeps its ports taken. Killing the
# zellij session only kills the pane's processes, so the containers have to be
# brought down from inside the pane, on the way out.
#
# What reaches the pane: `zellij kill-session` and closing the pane hang up its
# terminal, so the pane gets SIGHUP and keeps running long enough to clean up,
# but its terminal is gone (writing to it fails), so after a hangup the cleanup
# runs with its output discarded. Ctrl-C is SIGINT and the cleanup output stays
# visible.
#
# `down` first asks a running `up` to stop and WAITS for its cleanup to finish,
# so `pnpm stop` returns only once the containers are gone and a `pnpm start`
# right after it cannot have its fresh containers torn down by the old pane's
# late cleanup. The running `up` is found through a pid file named after the
# compose project, since the containers are the project's, in a fixed per-user
# directory so that every shell finds it whatever its environment.
#
# The compose project is named after localup's session when there is one
# (DEV_SESSION from the environment, else from .localup/env, as dev/session.mjs
# reads it: one per checkout, so two checkouts never share containers or
# volumes), else after the package (`name` in package.json), not compose's
# default, the folder of the compose file: that is `dev` in every repo laid out
# like this one, and `down -v` would remove another repo's indexer.
# COMPOSE_PROJECT_NAME still overrides it.
#
# `down` succeeds when no container runtime is installed (nothing can be
# running then), so `pnpm stop` works on a machine without docker or podman.
set -uo pipefail

cd "$(dirname "$0")/.." || exit 1

package_name="$(node -p "require('./package.json').name" 2>/dev/null)" ||
	package_name="$(sed -n 's/^[[:space:]]*"name":[[:space:]]*"\([^"]*\)".*/\1/p' package.json | head -n 1)"
# Compose accepts lower-case letters, digits, dashes and underscores, starting
# with a letter or digit (so `@scope/pkg` becomes `scope-pkg`).
session="${DEV_SESSION:-}"
if [ -z "$session" ] && [ -f .localup/env ]; then
	session="$(sed -n 's/^DEV_SESSION=//p' .localup/env | head -n 1)"
fi
default_project="$(printf '%s' "${session:-$package_name}" | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9_-' '-' | sed 's/^[^a-z0-9]*//')"
default_project="${default_project:-externals}"
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-$default_project}"

piddir="/tmp/externals-$(id -u)"
[ -e "$piddir" ] || mkdir -m 700 "$piddir" 2>/dev/null
if [ -d "$piddir" ] && [ -O "$piddir" ] && [ ! -L "$piddir" ]; then
	pidfile="$piddir/${COMPOSE_PROJECT_NAME}.pid"
else
	# Not ours (or not creatable): run without the pid file rather than trust it.
	echo "externals: $piddir is not a private directory of ours, so a running 'up' cannot be found and waited for" >&2
	pidfile=""
fi

compose() {
	./dev/compose.sh --env-file dev/ports.env -f dev/docker-compose-subgraph.yml "$@"
}

# Ask a running `up` of this project to stop, and wait (bounded) for it to exit.
stop_running_up() {
	local pid
	[ -n "$pidfile" ] || return 0
	pid="$(cat "$pidfile" 2>/dev/null)" || return 0
	case "$pid" in '' | *[!0-9]*) return 0 ;; esac
	[ "$pid" != "$$" ] || return 0
	# A stale pid file can name an unrelated process: only signal ours.
	case "$(ps -p "$pid" -o command= 2>/dev/null)" in
	*externals.sh*) ;;
	*) return 0 ;;
	esac
	echo "externals: stopping the running externals (pid $pid)" >&2
	kill -TERM "$pid" 2>/dev/null
	for _ in $(seq 1 240); do
		kill -0 "$pid" 2>/dev/null || return 0
		sleep 0.5
	done
	echo "externals: pid $pid still running after 120s, bringing the containers down anyway" >&2
}

down() {
	stop_running_up
	compose down -v
	local rc=$?
	if [ "$rc" -eq 127 ]; then
		echo "externals: no container runtime, so nothing to bring down" >&2
		return 0
	fi
	return "$rc"
}

child=""

cleanup() {
	local rc=$?
	# Nothing may interrupt the cleanup: a `down` waiting on us sends TERM.
	trap '' HUP INT TERM
	trap - EXIT
	echo "externals: bringing the containers down" >&2
	# `down` first: removing the containers ends `compose up` by itself. Sending
	# it TERM first would have it stop the same containers concurrently, and the
	# two can trip over each other. (On Ctrl-C, Docker Compose v2 sees the SIGINT
	# itself and stops the containers while this runs; that overlap is harmless,
	# since `up` only stops them and `down` waits for that, then removes them.)
	compose down -v
	if [ -n "$child" ]; then
		kill -TERM "$child" 2>/dev/null
		wait "$child" 2>/dev/null
	fi
	if [ -n "$pidfile" ] && [ "$(cat "$pidfile" 2>/dev/null)" = "$$" ]; then
		rm -f "$pidfile"
	fi
	exit "$rc"
}

up() {
	# One `up` per project: the ports are fixed, so a second one replaces the first.
	stop_running_up
	# Wipe first: the dev chain restarts from genesis every time, and an indexer
	# that remembers the previous chain treats it as a reorg it cannot revert
	# (see dev/docker-compose-subgraph.yml).
	compose down -v || exit $?

	trap cleanup EXIT
	trap 'exec >/dev/null 2>&1; exit 129' HUP
	trap 'exit 130' INT
	trap 'exit 143' TERM
	if [ -n "$pidfile" ]; then
		echo "$$" >"$pidfile"
	fi

	# In the background so that `wait` returns as soon as a signal arrives, even
	# if compose itself ignores it.
	compose up &
	child=$!
	wait "$child"
	local rc=$?
	child=""
	exit "$rc"
}

case "${1:-}" in
up) up ;;
down) down ;;
project) printf '%s\n' "$COMPOSE_PROJECT_NAME" ;;
*)
	echo "usage: dev/externals.sh up|down|project" >&2
	exit 2
	;;
esac
